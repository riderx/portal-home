package app.portalhome

import android.content.Intent
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.OnBackPressedCallback
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import app.portalhome.plugin.PortalNativePlugin
import app.portalhome.voice.VoiceService
import com.getcapacitor.BridgeActivity
import com.getcapacitor.JSObject

/**
 * The home screen. Immersive sticky full screen, screen kept on (toggleable from JS),
 * Back never leaves (JS is told), Home re-press is forwarded to JS, provisioning extras are read.
 */
class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(PortalNativePlugin::class.java)
        super.onCreate(savedInstanceState)
        Provisioning.fromIntent(this, intent)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        setShowWhenLocked(true)
        try {
            // Ringtone, chimes and remote call audio must play without a user gesture.
            bridge?.webView?.settings?.mediaPlaybackRequiresUserGesture = false
        } catch (_: Exception) {
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                Events.emit("backButton", JSObject().put("home", false))
            }
        })
        VoiceService.start(this)
        hideSystemUi()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (!Provisioning.fromIntent(this, intent) && intent.hasCategory(Intent.CATEGORY_HOME)) {
            Events.emit("backButton", JSObject().put("home", true))
        }
    }

    override fun onResume() {
        super.onResume()
        hideSystemUi()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideSystemUi()
    }

    fun hideSystemUi() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val c = WindowInsetsControllerCompat(window, window.decorView)
        c.hide(WindowInsetsCompat.Type.systemBars())
        c.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    }
}
