package app.portalhome.voice

import android.annotation.SuppressLint
import android.app.ActivityManager
import android.content.Context
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.util.Base64
import android.util.Log
import app.portalhome.Events
import com.getcapacitor.JSObject
import com.k2fsa.sherpa.onnx.EndpointConfig
import com.k2fsa.sherpa.onnx.EndpointRule
import com.k2fsa.sherpa.onnx.FeatureConfig
import com.k2fsa.sherpa.onnx.KeywordSpotter
import com.k2fsa.sherpa.onnx.KeywordSpotterConfig
import com.k2fsa.sherpa.onnx.OfflineModelConfig
import com.k2fsa.sherpa.onnx.OfflineRecognizer
import com.k2fsa.sherpa.onnx.OfflineRecognizerConfig
import com.k2fsa.sherpa.onnx.OfflineTransducerModelConfig
import com.k2fsa.sherpa.onnx.OnlineModelConfig
import com.k2fsa.sherpa.onnx.OnlineRecognizer
import com.k2fsa.sherpa.onnx.OnlineRecognizerConfig
import com.k2fsa.sherpa.onnx.OnlineStream
import com.k2fsa.sherpa.onnx.OnlineTransducerModelConfig
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.sqrt

/**
 * One microphone thread, one AudioRecord (never two at once: pause() releases it for WebRTC).
 *
 * WAKE      kws mode: sherpa KeywordSpotter on the phrase (English).
 *           asr mode: streaming ASR runs continuously, text fuzzy-matched against the phrase (French).
 * LISTENING streaming ASR with endpoint rules (max [VoiceConfig.maxUtteranceSec] s) → finalTranscript.
 *           No ASR model yet → energy VAD + WAV returned as base64 (JS decides about cloud STT).
 * Nothing here touches the network.
 */
class VoiceEngine(private val ctx: Context, private val models: ModelManager) {
    enum class Mode { WAKE, LISTENING }

    @Volatile var cfg: VoiceConfig = VoiceConfig.load(ctx)
        private set
    @Volatile private var running = false
    @Volatile private var paused = false
    @Volatile var muted = false // while our own TTS plays
    @Volatile private var reloadRequested = true
    @Volatile private var listenRequest: Int = 0 // >0 = JS asked to listen (max seconds)
    @Volatile private var stopListenRequest = false
    @Volatile var state = "off"; private set
    @Volatile var lastError: String? = null
    @Volatile var micBusy = false

    private var thread: Thread? = null
    private val lock = Object()
    private var releasedAck = true

    // models (owned by the audio thread)
    private var kws: KeywordSpotter? = null
    private var kwsStream: OnlineStream? = null
    private var asr: OnlineRecognizer? = null
    private var asrStream: OnlineStream? = null
    private var offline: OfflineRecognizer? = null
    private var loadedKey = ""
    private var wakeMatcher = WakeMatcher(listOf(cfg.wakeWord))

    // listening session
    private var mode = Mode.WAKE
    private var listenStart = 0L
    private var lastPartial = ""
    private var wakeWordsToStrip = 0
    private var fromWake = false
    private val utterance = ByteArrayOutputStream()
    private var speechSeen = false
    private var silenceMs = 0
    private var noiseFloor = 0.004f

    private val ring = FloatArray(SR * 2)
    private var ringPos = 0

    fun configure(c: VoiceConfig) {
        cfg = c
        wakeMatcher = WakeMatcher(listOf(c.wakeWord) + c.wakeAliases)
        reloadRequested = true
        synchronized(lock) { lock.notifyAll() }
    }

    fun onModelReady() {
        reloadRequested = true
        synchronized(lock) { lock.notifyAll() }
    }

    fun start() {
        if (running) return
        running = true
        thread = Thread({ loop() }, "portal-voice").apply { priority = Thread.MAX_PRIORITY - 1; start() }
    }

    fun stop() {
        running = false
        synchronized(lock) { lock.notifyAll() }
        thread?.join(2000)
        thread = null
        state = "off"
    }

    fun restart() {
        stop()
        reloadRequested = true
        start()
    }

    /** Release the microphone and wait (≤1.5 s) until it is really released. */
    fun pause() {
        synchronized(lock) {
            paused = true
            releasedAck = false
            lock.notifyAll()
            val until = System.currentTimeMillis() + 1500
            while (!releasedAck && running && System.currentTimeMillis() < until) lock.wait(50)
        }
        emitState("paused")
    }

    fun resume() {
        synchronized(lock) {
            paused = false
            lock.notifyAll()
        }
    }

    fun startListening(maxSec: Int) {
        listenRequest = maxSec.coerceIn(3, 30)
        synchronized(lock) { lock.notifyAll() }
    }

    fun stopListening() {
        stopListenRequest = true
    }

    fun wakeStatus(): String = statusFor(if (cfg.wakeMode == "kws") cfg.kwsModel else cfg.asrModel, if (cfg.wakeMode == "kws") kws != null else asr != null)
    fun sttStatus(): String = statusFor(cfg.asrModel, asr != null)

    private fun statusFor(id: String?, loaded: Boolean): String {
        if (loaded) return "ready"
        val spec = cfg.model(id) ?: return "missing"
        val st = models.state(spec)
        return when (st.state) {
            "downloading", "queued", "extracting" -> "downloading"
            "error" -> "error"
            "ready" -> if (lastError != null) "error" else "downloading" // ready on disk, loading
            else -> "missing"
        }
    }

    // ------------------------------------------------------------------ audio thread

    @SuppressLint("MissingPermission")
    private fun loop() {
        var rec: AudioRecord? = null
        val chunk = SR / 10 // 100 ms
        val shorts = ShortArray(chunk)
        val floats = FloatArray(chunk)
        emitState("starting")
        while (running) {
            try {
                if (reloadRequested) {
                    reloadRequested = false
                    loadModels()
                }
                if (paused) {
                    if (rec != null) { releaseRec(rec); rec = null }
                    synchronized(lock) { releasedAck = true; lock.notifyAll(); if (paused && running) lock.wait(500) }
                    continue
                }
                val canWake = kws != null || (cfg.wakeMode == "asr" && asr != null)
                if (!canWake && listenRequest == 0 && mode != Mode.LISTENING) {
                    // Nothing to listen for: do not hold the microphone.
                    if (rec != null) { releaseRec(rec); rec = null }
                    synchronized(lock) { releasedAck = true; if (running) lock.wait(1000) }
                    emitState("wake")
                    continue
                }
                if (rec == null) {
                    rec = openRec()
                    if (rec == null) {
                        micBusy = true
                        lastError = "microphone unavailable (another app may hold it)"
                        emitState("error")
                        synchronized(lock) { releasedAck = true; lock.wait(5000) }
                        continue
                    }
                    micBusy = false
                    if (lastError?.startsWith("microphone") == true) lastError = null
                    emitState(if (mode == Mode.LISTENING) "listening" else "wake")
                }
                if (listenRequest > 0 && mode == Mode.WAKE) {
                    beginListening(fromWakeWord = false, strip = 0, prefeedMs = 0)
                }
                val n = rec.read(shorts, 0, chunk)
                if (n <= 0) {
                    Log.w(TAG, "AudioRecord.read=$n, reopening")
                    releaseRec(rec); rec = null; Thread.sleep(300); continue
                }
                for (i in 0 until n) floats[i] = shorts[i] / 32768f
                val samples = if (n == chunk) floats else floats.copyOf(n)
                pushRing(samples)
                if (muted) continue
                when (mode) {
                    Mode.WAKE -> processWake(samples)
                    Mode.LISTENING -> processListening(samples, shorts, n)
                }
            } catch (e: InterruptedException) {
                break
            } catch (e: Throwable) {
                lastError = e.message ?: e.toString()
                Log.e(TAG, "voice loop error", e)
                emitState("error")
                try { Thread.sleep(1000) } catch (_: InterruptedException) { break }
            }
        }
        rec?.let { releaseRec(it) }
        synchronized(lock) { releasedAck = true; lock.notifyAll() }
        emitState("off")
    }

    @SuppressLint("MissingPermission")
    private fun openRec(): AudioRecord? {
        val min = AudioRecord.getMinBufferSize(SR, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        for (source in intArrayOf(MediaRecorder.AudioSource.VOICE_RECOGNITION, MediaRecorder.AudioSource.MIC)) {
            try {
                val r = AudioRecord(source, SR, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(min * 2, SR))
                if (r.state != AudioRecord.STATE_INITIALIZED) { r.release(); continue }
                r.startRecording()
                if (r.recordingState != AudioRecord.RECORDSTATE_RECORDING) { r.release(); continue }
                return r
            } catch (e: Exception) {
                Log.w(TAG, "AudioRecord source $source failed: $e")
            }
        }
        return null
    }

    private fun releaseRec(r: AudioRecord) {
        runCatching { r.stop() }
        runCatching { r.release() }
    }

    private fun pushRing(s: FloatArray) {
        for (v in s) { ring[ringPos] = v; ringPos = (ringPos + 1) % ring.size }
    }

    private fun ringTail(ms: Int): FloatArray {
        val n = minOf(ring.size, SR * ms / 1000)
        return FloatArray(n) { i -> ring[(ringPos - n + i + ring.size) % ring.size] }
    }

    // ------------------------------------------------------------------ models

    private fun loadModels() {
        val c = cfg
        val key = listOf(c.wakeMode, c.kwsModel, c.asrModel, c.wakeWord, c.wakeAliases.joinToString("|"), c.kwsThreshold, c.kwsScore,
            models.isReady(c.kwsModel), models.isReady(c.asrModel)).joinToString(";")
        if (key == loadedKey) return
        loadedKey = key
        releaseModels()
        lastError = null
        try {
            if (c.wakeMode == "kws") c.model(c.kwsModel)?.takeIf { models.isReady(it.id) }?.let { kws = buildKws(c, it) }
            c.model(c.asrModel)?.takeIf { models.isReady(it.id) }?.let { asr = buildAsr(it) }
        } catch (e: Throwable) {
            lastError = "model load: ${e.message}"
            Log.e(TAG, "model load failed", e)
        }
        kwsStream = kws?.createStream("")
        asrStream = asr?.createStream("")
        mode = Mode.WAKE
        Log.i(TAG, "models loaded: kws=${kws != null} asr=${asr != null} mode=${c.wakeMode}")
        emitStatus()
    }

    private fun releaseModels() {
        runCatching { kwsStream?.release() }; kwsStream = null
        runCatching { asrStream?.release() }; asrStream = null
        runCatching { kws?.release() }; kws = null
        runCatching { asr?.release() }; asr = null
    }

    private fun buildKws(c: VoiceConfig, spec: ModelSpec): KeywordSpotter? {
        val bpe = models.file(spec, "bpe")?.let { File(it) } ?: return null
        val tok = SpmTokenizer(bpe)
        val phrases = (listOf(c.wakeWord) + c.wakeAliases).map { it.trim() }.filter { it.isNotEmpty() }.distinct()
        val lines = phrases.joinToString("\n") { p ->
            "${tok.encode(p)} :${c.kwsScore} #${c.kwsThreshold} @${p.uppercase().replace(' ', '_')}"
        }
        val kwFile = File(models.dir(spec.id), "portal_keywords.txt")
        kwFile.writeText(lines + "\n")
        Log.i(TAG, "KWS keywords:\n$lines")
        val mc = OnlineModelConfig(
            transducer = OnlineTransducerModelConfig(
                encoder = models.file(spec, "encoder")!!, decoder = models.file(spec, "decoder")!!, joiner = models.file(spec, "joiner")!!,
            ),
            tokens = models.file(spec, "tokens")!!, numThreads = 1, provider = "cpu", modelType = "zipformer2",
        )
        val conf = KeywordSpotterConfig(
            featConfig = FeatureConfig(sampleRate = SR, featureDim = 80),
            modelConfig = mc, maxActivePaths = 4, keywordsFile = kwFile.absolutePath,
            keywordsScore = c.kwsScore, keywordsThreshold = c.kwsThreshold, numTrailingBlanks = 1,
        )
        return KeywordSpotter(assetManager = null, config = conf)
    }

    private fun buildAsr(spec: ModelSpec): OnlineRecognizer {
        val mc = OnlineModelConfig(
            transducer = OnlineTransducerModelConfig(
                encoder = models.file(spec, "encoder")!!, decoder = models.file(spec, "decoder")!!, joiner = models.file(spec, "joiner")!!,
            ),
            tokens = models.file(spec, "tokens")!!, numThreads = 2, provider = "cpu",
        )
        val conf = OnlineRecognizerConfig(
            featConfig = FeatureConfig(sampleRate = SR, featureDim = 80),
            modelConfig = mc,
            endpointConfig = EndpointConfig(
                rule1 = EndpointRule(false, 4.0f, 0.0f), // nothing said for 4 s
                rule2 = EndpointRule(true, 1.1f, 0.0f), // 1.1 s of silence after speech
                rule3 = EndpointRule(false, 0.0f, 12.0f), // hard cap
            ),
            enableEndpoint = true,
            decodingMethod = "greedy_search",
        )
        return OnlineRecognizer(assetManager = null, config = conf)
    }

    // ------------------------------------------------------------------ wake

    private fun processWake(s: FloatArray) {
        if (cfg.wakeMode == "kws") {
            val k = kws ?: return
            val st = kwsStream ?: return
            st.acceptWaveform(s, SR)
            while (k.isReady(st)) {
                k.decode(st)
                val r = k.getResult(st)
                if (r.keyword.isNotBlank()) {
                    k.reset(st)
                    Log.i(TAG, "wake (kws): ${r.keyword}")
                    Events.emit("wake", JSObject().put("phrase", r.keyword).put("mode", "kws"))
                    beginListening(fromWakeWord = true, strip = 0, prefeedMs = 150)
                    return
                }
            }
        } else {
            val a = asr ?: return
            val st = asrStream ?: return
            st.acceptWaveform(s, SR)
            while (a.isReady(st)) a.decode(st)
            val text = a.getResult(st).text
            val m = if (text.isNotBlank()) wakeMatcher.find(text) else null
            if (m != null) {
                Log.i(TAG, "wake (asr): '$text'")
                Events.emit("wake", JSObject().put("phrase", cfg.wakeWord).put("mode", "asr").put("trailingText", m.remainder))
                val endpoint = a.isEndpoint(st)
                // Same stream continues: what he says right after the phrase is the command.
                beginListening(fromWakeWord = true, strip = m.endWord, prefeedMs = 0, keepStream = true)
                if (endpoint && m.remainder.isNotBlank()) finish("endpoint")
                return
            }
            if (a.isEndpoint(st)) a.reset(st)
        }
    }

    // ------------------------------------------------------------------ listening

    private fun beginListening(fromWakeWord: Boolean, strip: Int, prefeedMs: Int, keepStream: Boolean = false) {
        listenRequest = 0
        stopListenRequest = false
        mode = Mode.LISTENING
        fromWake = fromWakeWord
        listenStart = System.currentTimeMillis()
        lastPartial = ""
        wakeWordsToStrip = strip
        utterance.reset()
        speechSeen = false
        silenceMs = 0
        val a = asr
        if (a != null && !keepStream) {
            runCatching { asrStream?.release() }
            asrStream = a.createStream("").also { if (prefeedMs > 0) it.acceptWaveform(ringTail(prefeedMs), SR) }
        }
        emitState("listening")
    }

    private fun stripWake(text: String): String {
        if (!fromWake || wakeWordsToStrip == 0) return text
        wakeMatcher.find(text)?.let { return it.remainder }
        return text.trim().split(Regex("\\s+")).drop(wakeWordsToStrip).joinToString(" ")
    }

    private fun processListening(s: FloatArray, raw: ShortArray, n: Int) {
        // keep the raw audio (WAV fallback + optional high-accuracy re-transcription)
        if (utterance.size() < SR * 2 * 30) {
            val bb = ByteBuffer.allocate(n * 2).order(ByteOrder.LITTLE_ENDIAN)
            for (i in 0 until n) bb.putShort(raw[i])
            utterance.write(bb.array(), 0, n * 2)
        }
        val elapsed = System.currentTimeMillis() - listenStart
        val maxMs = cfg.maxUtteranceSec * 1000L
        if (stopListenRequest) { finish("stopped"); return }
        val a = asr
        val st = asrStream
        if (a != null && st != null) {
            st.acceptWaveform(s, SR)
            while (a.isReady(st)) a.decode(st)
            val text = stripWake(a.getResult(st).text).trim()
            if (text != lastPartial) {
                lastPartial = text
                if (text.isNotEmpty()) Events.emit("partialTranscript", JSObject().put("text", WakeMatcher.tidy(text)))
            }
            if (elapsed > maxMs) { finish("timeout"); return }
            if (a.isEndpoint(st)) {
                if (text.isNotEmpty()) finish("endpoint")
                else if (elapsed > 7000) finish("silence")
                else { a.reset(st); wakeWordsToStrip = 0 } // only the wake phrase so far: keep waiting
            }
        } else {
            // No local ASR: simple energy VAD, then hand the WAV to JS.
            var sum = 0f
            for (v in s) sum += v * v
            val rms = sqrt(sum / s.size)
            if (!speechSeen) noiseFloor = noiseFloor * 0.95f + rms * 0.05f
            val speaking = rms > maxOf(0.012f, noiseFloor * 3f)
            if (speaking) { speechSeen = true; silenceMs = 0 } else silenceMs += 100
            when {
                elapsed > maxMs -> finish("timeout")
                speechSeen && silenceMs >= 1200 -> finish("endpoint")
                !speechSeen && elapsed > 6000 -> finish("silence")
            }
        }
    }

    private fun finish(reason: String) {
        val durationMs = System.currentTimeMillis() - listenStart
        var text = lastPartial
        var engine = if (asr != null) "streaming" else "none"
        val pcm = utterance.toByteArray()
        val ev = JSObject().put("reason", reason).put("durationMs", durationMs)
        if (asr == null) {
            if (speechSeen) ev.put("audioBase64", Base64.encodeToString(wav(pcm), Base64.NO_WRAP))
        } else if (cfg.highAccuracyStt && text.isNotBlank() && !fromWake) {
            reTranscribe(pcm)?.let { if (it.isNotBlank()) { ev.put("streamingText", text); text = it; engine = "parakeet" } }
        } else if (cfg.highAccuracyStt && text.isNotBlank()) {
            // After a wake word the audio also contains the phrase: re-transcribe, then strip it.
            reTranscribe(pcm)?.let { full ->
                val stripped = wakeMatcher.find(full)?.remainder ?: full
                if (stripped.isNotBlank()) { ev.put("streamingText", text); text = stripped; engine = "parakeet" }
            }
        }
        ev.put("text", WakeMatcher.tidy(text)).put("engine", engine).put("final", true)
        Log.i(TAG, "final ($reason, $engine): '$text'")
        Events.emit("finalTranscript", ev)
        mode = Mode.WAKE
        utterance.reset()
        asr?.let { a -> runCatching { asrStream?.release() }; asrStream = a.createStream("") }
        emitState("wake")
    }

    /** Optional Parakeet TDT 0.6B v3 pass, only when RAM allows. */
    private fun reTranscribe(pcm: ByteArray): String? {
        val spec = cfg.model(cfg.asrOfflineModel) ?: return null
        if (!models.isReady(spec.id)) return null
        val am = ctx.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val mi = ActivityManager.MemoryInfo().also { am.getMemoryInfo(it) }
        if (offline == null && mi.availMem / 1_000_000 < maxOf(spec.minFreeRamMb, 900)) return null
        return try {
            val rec = offline ?: OfflineRecognizer(
                assetManager = null,
                config = OfflineRecognizerConfig(
                    featConfig = FeatureConfig(sampleRate = SR, featureDim = 80),
                    modelConfig = OfflineModelConfig(
                        transducer = OfflineTransducerModelConfig(
                            encoder = models.file(spec, "encoder")!!, decoder = models.file(spec, "decoder")!!, joiner = models.file(spec, "joiner")!!,
                        ),
                        tokens = models.file(spec, "tokens")!!, numThreads = 2, provider = "cpu", modelType = spec.modelType ?: "nemo_transducer",
                    ),
                ),
            ).also { offline = it }
            val samples = FloatArray(pcm.size / 2) { i -> ((pcm[2 * i].toInt() and 0xff) or (pcm[2 * i + 1].toInt() shl 8)).toShort() / 32768f }
            val st = rec.createStream()
            st.acceptWaveform(samples, SR)
            rec.decode(st)
            val t = rec.getResult(st).text
            st.release()
            // free the big model again if memory is tight
            if (mi.availMem / 1_000_000 < 1500) { rec.release(); offline = null }
            t
        } catch (e: Throwable) {
            Log.w(TAG, "parakeet failed", e)
            runCatching { offline?.release() }; offline = null
            null
        }
    }

    private fun wav(pcm: ByteArray): ByteArray {
        val h = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN)
        h.put("RIFF".toByteArray()).putInt(36 + pcm.size).put("WAVE".toByteArray())
        h.put("fmt ".toByteArray()).putInt(16).putShort(1).putShort(1).putInt(SR).putInt(SR * 2).putShort(2).putShort(16)
        h.put("data".toByteArray()).putInt(pcm.size)
        return h.array() + pcm
    }

    // ------------------------------------------------------------------ status

    private fun emitState(s: String) {
        if (s == state) return
        state = s
        Events.emit("voiceState", JSObject().put("state", s))
    }

    fun emitStatus() = Events.emit("voiceStatus", VoiceRuntime.statusJson(ctx))

    companion object {
        const val TAG = "PortalVoice"
        const val SR = 16000
    }
}
