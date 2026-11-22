package app.portalhome.voice

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

data class ModelSpec(
    val id: String,
    val kind: String, // kws | asr | asrOffline | tts
    val lang: String,
    val url: String,
    val sizeMb: Int,
    val files: Map<String, String>,
    val modelType: String?,
    val minFreeRamMb: Int,
) {
    companion object {
        fun fromJson(o: JSONObject): ModelSpec {
            val f = mutableMapOf<String, String>()
            o.optJSONObject("files")?.let { fo -> fo.keys().forEach { k -> f[k] = fo.getString(k) } }
            return ModelSpec(
                o.getString("id"), o.getString("kind"), o.optString("lang", ""), o.getString("url"),
                o.optInt("sizeMb", 0), f, o.optString("modelType").ifBlank { null }, o.optInt("minFreeRamMb", 0),
            )
        }
    }
}

/**
 * Everything the engine needs. Sent by the web layer (configureVoice) and persisted, so the
 * boot-time service can start listening before the WebView is up. Defaults = French policy.
 */
data class VoiceConfig(
    val language: String = "fr",
    val wakeWord: String = "bonjour portail",
    val wakeAliases: List<String> = listOf("bonjour portail", "bonjour portal", "bon jour portail"),
    val wakeMode: String = "asr",
    val kwsModel: String? = null,
    val asrModel: String? = "asr-fr-2023",
    val asrOfflineModel: String? = null,
    val ttsModel: String? = "tts-fr-siwis",
    val highAccuracyStt: Boolean = false,
    val maxUtteranceSec: Int = 12,
    val kwsThreshold: Float = 0.2f,
    val kwsScore: Float = 1.5f,
    val models: List<ModelSpec> = DEFAULT_MODELS,
) {
    fun model(id: String?): ModelSpec? = if (id == null) null else models.firstOrNull { it.id == id }

    /** Models this configuration needs, smallest first. */
    fun neededModels(): List<ModelSpec> =
        listOfNotNull(
            if (wakeMode == "kws") model(kwsModel) else null,
            model(asrModel), model(ttsModel),
            if (highAccuracyStt) model(asrOfflineModel) else null,
        ).distinctBy { it.id }.sortedBy { it.sizeMb }

    companion object {
        private const val PREFS = "portal_voice"
        private const val GH = "https://github.com/k2-fsa/sherpa-onnx/releases/download"

        val DEFAULT_MODELS = listOf(
            ModelSpec("kws-en-gigaspeech", "kws", "en", "$GH/kws-models/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01.tar.bz2", 18,
                mapOf("encoder" to "encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx", "decoder" to "decoder-epoch-12-avg-2-chunk-16-left-64.onnx",
                    "joiner" to "joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx", "tokens" to "tokens.txt", "bpe" to "bpe.model"), null, 0),
            ModelSpec("tts-fr-siwis", "tts", "fr", "$GH/tts-models/vits-piper-fr_FR-siwis-medium.tar.bz2", 67,
                mapOf("model" to "fr_FR-siwis-medium.onnx", "tokens" to "tokens.txt", "dataDir" to "espeak-ng-data"), null, 0),
            ModelSpec("tts-en-amy", "tts", "en", "$GH/tts-models/vits-piper-en_US-amy-medium.tar.bz2", 67,
                mapOf("model" to "en_US-amy-medium.onnx", "tokens" to "tokens.txt", "dataDir" to "espeak-ng-data"), null, 0),
            ModelSpec("asr-en-20m", "asr", "en", "$GH/asr-models/sherpa-onnx-streaming-zipformer-en-20M-2023-02-17.tar.bz2", 128, emptyMap(), null, 0),
            ModelSpec("asr-fr-2023", "asr", "fr", "$GH/asr-models/sherpa-onnx-streaming-zipformer-fr-2023-04-14.tar.bz2", 398,
                mapOf("encoder" to "encoder-epoch-29-avg-9-with-averaged-model.int8.onnx", "decoder" to "decoder-epoch-29-avg-9-with-averaged-model.onnx",
                    "joiner" to "joiner-epoch-29-avg-9-with-averaged-model.int8.onnx", "tokens" to "tokens.txt"), null, 0),
            ModelSpec("asr-parakeet-v3", "asrOffline", "multi", "$GH/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8.tar.bz2", 487,
                emptyMap(), "nemo_transducer", 1200),
        )

        fun fromJson(o: JSONObject): VoiceConfig {
            val d = VoiceConfig()
            val aliases = o.optJSONArray("wakeAliases")?.let { a -> (0 until a.length()).map { a.getString(it) } } ?: emptyList()
            val models = o.optJSONArray("models")?.let { a -> (0 until a.length()).map { ModelSpec.fromJson(a.getJSONObject(it)) } }
            fun str(k: String, def: String?) = if (o.has(k) && !o.isNull(k)) o.getString(k) else if (o.has(k)) null else def
            return VoiceConfig(
                language = o.optString("language", d.language),
                wakeWord = o.optString("wakeWord", d.wakeWord).lowercase().trim(),
                wakeAliases = aliases,
                wakeMode = o.optString("wakeMode", d.wakeMode),
                kwsModel = str("kwsModel", d.kwsModel),
                asrModel = str("asrModel", d.asrModel),
                asrOfflineModel = str("asrOfflineModel", d.asrOfflineModel),
                ttsModel = str("ttsModel", d.ttsModel),
                highAccuracyStt = o.optBoolean("highAccuracyStt", false),
                maxUtteranceSec = o.optInt("maxUtteranceSec", 12).coerceIn(4, 30),
                kwsThreshold = o.optDouble("kwsThreshold", 0.2).toFloat(),
                kwsScore = o.optDouble("kwsScore", 1.5).toFloat(),
                models = if (models.isNullOrEmpty()) DEFAULT_MODELS else models,
            )
        }

        fun load(ctx: Context): VoiceConfig {
            val s = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("config", null) ?: return VoiceConfig()
            return try {
                fromJson(JSONObject(s))
            } catch (e: Exception) {
                VoiceConfig()
            }
        }

        fun save(ctx: Context, json: JSONObject) {
            ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("config", json.toString()).apply()
        }
    }
}

internal fun JSONArray.strings(): List<String> = (0 until length()).map { getString(it) }
