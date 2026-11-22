package app.portalhome

import android.content.Context
import android.content.Intent
import com.getcapacitor.JSObject

/** hubUrl + deviceToken, from `adb shell am start … --es hubUrl … --es deviceToken …` or the setup form. */
object Provisioning {
    private const val PREFS = "portal_provisioning"

    fun read(ctx: Context): Pair<String?, String?> {
        val p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return p.getString("hubUrl", null) to p.getString("deviceToken", null)
    }

    fun write(ctx: Context, hubUrl: String?, token: String?) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString("hubUrl", hubUrl?.trim()?.trimEnd('/'))
            .putString("deviceToken", token?.trim())
            .apply()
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
