package app.portalhome

import android.content.Context
import android.content.Intent
import com.getcapacitor.JSObject

/**
 * hubUrl + deviceToken, from `adb shell am start … --es hubUrl … --es deviceToken …`, the setup form,
 * or the agent's `set_pref`. Stored by [Prefs] in the "portal" SharedPreferences file, the same one the
 * bootstrap agent used, so the values survive the update from the bootstrap APK.
 */
object Provisioning {
    fun read(ctx: Context): Pair<String?, String?> =
        Prefs.hub(ctx).ifBlank { null } to Prefs.token(ctx).ifBlank { null }

    fun write(ctx: Context, hubUrl: String?, token: String?) {
        Prefs.set(ctx, "hubUrl", hubUrl?.trim()?.trimEnd('/') ?: "")
        Prefs.set(ctx, "deviceToken", token?.trim() ?: "")
    }

    /** Returns true when the intent carried new provisioning extras. */
    fun fromIntent(ctx: Context, intent: Intent?): Boolean {
        if (intent == null) return false
        val hub = intent.getStringExtra("hubUrl")
        val token = intent.getStringExtra("deviceToken")
        if (hub.isNullOrBlank() && token.isNullOrBlank()) return false
        val (oldHub, oldToken) = read(ctx)
        write(ctx, if (hub.isNullOrBlank()) oldHub else hub, if (token.isNullOrBlank()) oldToken else token)
        Events.emit("provisioning", toJs(ctx))
        return true
    }

    fun toJs(ctx: Context): JSObject {
        val (hub, token) = read(ctx)
        return JSObject().apply {
            put("hubUrl", hub ?: JSObject.NULL)
            put("deviceToken", token ?: JSObject.NULL)
        }
    }
}
