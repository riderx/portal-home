package app.portalhome.voice

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Log
import com.k2fsa.sherpa.onnx.OfflineTts
import com.k2fsa.sherpa.onnx.OfflineTtsConfig
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsVitsModelConfig
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Piper voices through sherpa-onnx OfflineTts, streamed to an AudioTrack as sentences are generated.
 * Falls back to Android TextToSpeech if the Piper model is not ready or fails.
 */
class TtsEngine(private val ctx: Context, private val models: ModelManager) {
    private val exec = Executors.newSingleThreadExecutor { r -> Thread(r, "portal-tts") }
    private var tts: OfflineTts? = null
    private var ttsModelId: String? = null
    @Volatile private var stopFlag = false
    @Volatile private var track: AudioTrack? = null
    private var android: TextToSpeech? = null
    @Volatile private var androidReady = false
    var lastError: String? = null

    init {
        try {
            android = TextToSpeech(ctx.applicationContext) { status -> androidReady = status == TextToSpeech.SUCCESS }
        } catch (e: Exception) {
            Log.w(TAG, "no Android TTS", e)
        }
    }

    fun status(cfg: VoiceConfig): String = when {
        models.isReady(cfg.ttsModel) -> "ready"
        cfg.model(cfg.ttsModel)?.let { models.state(it).state } in setOf("downloading", "queued", "extracting") -> if (androidReady) "fallback" else "downloading"
        androidReady -> "fallback"
        else -> "missing"
    }

    /** Load (or reload) Piper for this config. Safe to call often. */
    @Synchronized
    private fun ensurePiper(cfg: VoiceConfig): OfflineTts? {
        val spec = cfg.model(cfg.ttsModel) ?: return null
        if (!models.isReady(spec.id)) return null
        if (tts != null && ttsModelId == spec.id) return tts
        tts?.release(); tts = null
        return try {
            val vits = OfflineTtsVitsModelConfig(
                model = models.file(spec, "model") ?: return null,
                tokens = models.file(spec, "tokens") ?: return null,
                dataDir = models.file(spec, "dataDir") ?: "",
            )
            val conf = OfflineTtsConfig(model = OfflineTtsModelConfig(vits = vits, numThreads = 2, provider = "cpu"))
            OfflineTts(assetManager = null, config = conf).also { tts = it; ttsModelId = spec.id }
        } catch (e: Throwable) {
            lastError = "piper load: ${e.message}"
            Log.e(TAG, "piper load failed", e)
            null
        }
    }

    /** Speak and call [done] when playback finished (engine name or error). Runs off the caller thread. */
    fun speak(cfg: VoiceConfig, text: String, speed: Float, before: () -> Unit, done: (String) -> Unit) {
        stop()
        exec.execute {
            stopFlag = false
            before()
            var engine = "none"
            try {
                val piper = ensurePiper(cfg)
                engine = if (piper != null && speakPiper(piper, text, speed)) "piper" else if (speakAndroid(cfg, text, speed)) "android" else "none"
            } catch (e: Throwable) {
                lastError = "speak: ${e.message}"
                Log.e(TAG, "speak failed", e)
                engine = if (speakAndroid(cfg, text, speed)) "android" else "error"
            }
            done(engine)
        }
    }

    private fun speakPiper(piper: OfflineTts, text: String, speed: Float): Boolean {
        val sr = piper.sampleRate()
        val minBuf = AudioTrack.getMinBufferSize(sr, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
        val t = AudioTrack.Builder()
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANT).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            .setAudioFormat(AudioFormat.Builder().setSampleRate(sr).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).setEncoding(AudioFormat.ENCODING_PCM_16BIT).build())
            .setBufferSizeInBytes(maxOf(minBuf * 4, sr))
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build()
        track = t
        var frames = 0L
        try {
            t.play()
            val cb = ChunkWriter(t)
            piper.generateWithCallback(text, 0, speed, cb)
            frames = cb.frames
            // wait until everything written has been played
            val deadline = System.currentTimeMillis() + (frames * 1000 / sr) + 3000
            while (!stopFlag && t.playbackHeadPosition < frames && System.currentTimeMillis() < deadline) Thread.sleep(40)
        } finally {
            runCatching { t.stop() }
            runCatching { t.release() }
            track = null
        }
        return frames > 0 || stopFlag
    }

    private fun speakAndroid(cfg: VoiceConfig, text: String, speed: Float): Boolean {
        val a = android ?: return false
        if (!androidReady) return false
        val latch = CountDownLatch(1)
        a.setLanguage(if (cfg.language.startsWith("en")) Locale.US else Locale.FRANCE)
        a.setSpeechRate(speed)
        a.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(id: String?) {}
            override fun onDone(id: String?) = latch.countDown()
            @Deprecated("old API") override fun onError(id: String?) = latch.countDown()
            override fun onStop(id: String?, interrupted: Boolean) = latch.countDown()
        })
        if (a.speak(text, TextToSpeech.QUEUE_FLUSH, null, "u" + System.nanoTime()) != TextToSpeech.SUCCESS) return false
        latch.await(60, TimeUnit.SECONDS)
        return true
    }

    fun stop() {
        stopFlag = true
        runCatching { track?.pause(); track?.flush() }
        runCatching { android?.stop() }
    }

    /** Preload the voice so the first reply is fast. */
    fun preload(cfg: VoiceConfig) = exec.execute { ensurePiper(cfg) }

    /**
     * Must be a real class: sherpa's JNI looks up `invoke([F)Ljava/lang/Integer;` by name, which
     * Kotlin 2 invokedynamic lambdas do not have (NoSuchMethodError → SIGABRT).
     */
    private inner class ChunkWriter(private val t: AudioTrack) : Function1<FloatArray, Int> {
        var frames = 0L
        override fun invoke(samples: FloatArray): Int {
            if (stopFlag) return 0
            val pcm = ShortArray(samples.size) { i -> (samples[i].coerceIn(-1f, 1f) * 32767f).toInt().toShort() }
            t.write(pcm, 0, pcm.size)
            frames += pcm.size
            return if (stopFlag) 0 else 1
        }
    }

    companion object {
        const val TAG = "PortalTts"
    }
}
