package app.portalhome.voice

import android.content.Context
import com.getcapacitor.JSObject
import org.json.JSONObject

/** Process-wide voice singletons shared by the foreground service and the Capacitor plugin. */
object VoiceRuntime {
    @Volatile private var inst: Holder? = null

    class Holder(ctx: Context) {
        val models = ModelManager(ctx)
        val engine = VoiceEngine(ctx, models)
        val tts = TtsEngine(ctx, models)

        init {
            models.onReady = { id ->
                engine.onModelReady()
                if (id == engine.cfg.ttsModel) tts.preload(engine.cfg)
                engine.emitStatus()
            }
        }
    }

    fun get(ctx: Context): Holder =
        inst ?: synchronized(this) { inst ?: Holder(ctx.applicationContext).also { inst = it } }

    fun configure(ctx: Context, json: JSONObject) {
        VoiceConfig.save(ctx, json)
        val h = get(ctx)
        val c = VoiceConfig.fromJson(json)
        h.engine.configure(c)
        h.tts.preload(c)
    }

    /** Start listening and fetch whatever models the current config still needs. */
    fun startAll(ctx: Context) {
        val h = get(ctx)
        h.engine.start()
        h.models.ensure(h.engine.cfg.neededModels())
        h.tts.preload(h.engine.cfg)
    }

    fun statusJson(ctx: Context): JSObject {
        val h = get(ctx)
        val c = h.engine.cfg
        return JSObject()
            .put("state", h.engine.state)
            .put("wake", h.engine.wakeStatus())
            .put("stt", h.engine.sttStatus())
            .put("tts", h.tts.status(c))
            .put("wakeMode", c.wakeMode)
            .put("wakeWord", c.wakeWord)
            .put("micBusy", h.engine.micBusy)
            .put("lastError", h.engine.lastError ?: h.tts.lastError ?: JSObject.NULL)
            .put("models", h.models.statusJson(c.models.filter { m -> c.neededModels().any { it.id == m.id } || h.models.isReady(m.id) }))
    }
}
