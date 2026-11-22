package app.portalhome.voice

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import app.portalhome.MainActivity
import app.portalhome.R

/**
 * Foreground service (type microphone) that keeps the offline wake word running, started at boot
 * and by the app. The engine itself lives in [VoiceRuntime] so the plugin can drive it directly.
 */
class VoiceService : Service() {
    private var wakeLock: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        goForeground()
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "portalhome:voice").apply { setReferenceCounted(false); acquire() }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        goForeground()
        VoiceRuntime.startAll(this)
        return START_STICKY
    }

    override fun onDestroy() {
        runCatching { wakeLock?.release() }
        super.onDestroy()
    }

    private fun goForeground() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Assistant vocal", NotificationManager.IMPORTANCE_MIN).apply { setShowBadge(false) })
        }
        val pi = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val n: Notification = Notification.Builder(this, CHANNEL)
            .setContentTitle("Portal Home")
            .setContentText("À l'écoute (hors ligne)")
            .setSmallIcon(R.mipmap.ic_launcher)
            .setOngoing(true)
            .setContentIntent(pi)
            .build()
        try {
            if (Build.VERSION.SDK_INT >= 30) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
            else startForeground(ID, n)
        } catch (e: Exception) {
            // Android 14+: microphone FGS cannot start from the background (not an issue on Android 9).
            Log.w("PortalVoice", "startForeground failed", e)
        }
    }

    companion object {
        private const val CHANNEL = "voice"
        private const val ID = 42

        fun start(ctx: Context) {
            try {
                ctx.startForegroundService(Intent(ctx, VoiceService::class.java))
            } catch (e: Exception) {
                Log.w("PortalVoice", "could not start service", e)
                VoiceRuntime.startAll(ctx) // still run in-process while the activity is alive
            }
        }
    }
}
