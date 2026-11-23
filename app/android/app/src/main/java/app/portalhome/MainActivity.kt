package app.portalhome

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.OnBackPressedCallback
import androidx.core.content.ContextCompat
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
    companion object {
        /** Sent by the remote agent ("reload" command). Same action string as the bootstrap app. */
        const val ACTION_RELOAD = "app.portalhome.RELOAD"
    }

    private val reloadReceiver = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) {
            runOnUiThread { runCatching { bridge?.reload() } }
        }
    }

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
        ContextCompat.registerReceiver(this, reloadReceiver, IntentFilter(ACTION_RELOAD), ContextCompat.RECEIVER_NOT_EXPORTED)
        AgentService.start(this)
        VoiceService.start(this)
        hideSystemUi()
    }

    override fun onDestroy() {
        runCatching { unregisterReceiver(reloadReceiver) }
        super.onDestroy()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (!Provisioning.fromIntent(this, intent) && intent.hasCategory(Intent.CATEGORY_HOME)) {
            Events.emit("backButton", JSObject().put("home", true))
        }
    }

    // Hardware way into the "Réglages" menu: hold volume − for 3 s, or press both volume keys together.
    private var volDownAt = 0L
    private var volUpDown = false
    private var volDownDown = false
    override fun dispatchKeyEvent(event: android.view.KeyEvent): Boolean {
        val code = event.keyCode
        if (code == android.view.KeyEvent.KEYCODE_VOLUME_DOWN || code == android.view.KeyEvent.KEYCODE_VOLUME_UP) {
            val down = event.action == android.view.KeyEvent.ACTION_DOWN
            if (code == android.view.KeyEvent.KEYCODE_VOLUME_UP) volUpDown = down
            if (code == android.view.KeyEvent.KEYCODE_VOLUME_DOWN) {
                if (down && event.repeatCount == 0) volDownAt = event.eventTime
                volDownDown = down
                if (down && event.repeatCount > 0 && event.eventTime - volDownAt > 3000) {
                    volDownAt = Long.MAX_VALUE / 2
                    Events.emit("systemMenu")
                    return true
                }
            }
            if (down && volUpDown && volDownDown) {
                Events.emit("systemMenu")
                return true
            }
            // Our own volume: every sound stream moves together and the app shows a volume bar.
            if (down && !(volUpDown && volDownDown)) stepVolume(if (code == android.view.KeyEvent.KEYCODE_VOLUME_UP) 1 else -1)
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    private fun stepVolume(dir: Int) {
        val am = getSystemService(Context.AUDIO_SERVICE) as android.media.AudioManager
        val music = android.media.AudioManager.STREAM_MUSIC
        val max = am.getStreamMaxVolume(music)
        val cur = am.getStreamVolume(music)
        val next = (cur + dir).coerceIn(0, max)
        val level = Math.round(next * 100f / max)
        for (s in intArrayOf(music, android.media.AudioManager.STREAM_VOICE_CALL, android.media.AudioManager.STREAM_RING, android.media.AudioManager.STREAM_NOTIFICATION)) {
            runCatching {
                val m = am.getStreamMaxVolume(s)
                val v = Math.round(level / 100f * m).let { if (s == android.media.AudioManager.STREAM_VOICE_CALL) it.coerceAtLeast(1) else it }
                am.setStreamVolume(s, v, 0)
            }
        }
        Events.emit("volumeKey", JSObject().put("level", level).put("dir", dir))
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
