package app.portalhome.plugin

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.util.Log
import app.portalhome.Events
import com.getcapacitor.JSObject
import java.io.File
import java.io.FileInputStream
import java.net.HttpURLConnection
import java.net.URL

/**
 * APK self-update: download, then install through PackageInstaller. Needs REQUEST_INSTALL_PACKAGES
 * (granted with appops at setup). Android may show its confirmation dialog: that is expected.
 */
object ApkInstaller {
    private const val TAG = "PortalApk"

    fun install(ctx: Context, url: String): String {
        val file = File(ctx.cacheDir, "update.apk")
        emit("downloading", 0.0)
        download(url, file)
        emit("installing", 1.0)
        app.portalhome.InstallAutoConfirmService.arm(ctx)
        val pi = ctx.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(ctx.packageName)
        }
        val id = pi.createSession(params)
        pi.openSession(id).use { session ->
            FileInputStream(file).use { input ->
                session.openWrite("portal-home.apk", 0, file.length()).use { out ->
                    input.copyTo(out, 1 shl 16)
                    session.fsync(out)
                }
            }
            val intent = Intent(ctx, ApkInstallReceiver::class.java)
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (android.os.Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
            val sender = PendingIntent.getBroadcast(ctx, id, intent, flags)
            session.commit(sender.intentSender)
        }
        return "committed"
    }

    private fun download(url: String, dest: File) {
        var u = URL(url)
        var redirects = 0
        while (true) {
            val c = u.openConnection() as HttpURLConnection
            c.instanceFollowRedirects = false
            c.connectTimeout = 20000
            c.readTimeout = 60000
            val code = c.responseCode
            if (code in 300..399 && redirects++ < 8) { u = URL(u, c.getHeaderField("Location")); c.disconnect(); continue }
            if (code != 200) throw IllegalStateException("HTTP $code")
            val total = c.contentLengthLong
            var done = 0L
            var last = -1
            c.inputStream.use { i ->
                dest.outputStream().use { o ->
                    val buf = ByteArray(1 shl 16)
                    while (true) {
                        val n = i.read(buf); if (n < 0) break
                        o.write(buf, 0, n); done += n
                        if (total > 0) { val p = (done * 100 / total).toInt(); if (p != last) { last = p; emit("downloading", done.toDouble() / total) } }
                    }
                }
            }
            c.disconnect()
            return
        }
    }

    fun emit(status: String, progress: Double = 0.0, message: String? = null) {
        Log.i(TAG, "$status $progress ${message ?: ""}")
        Events.emit("apkStatus", JSObject().put("status", status).put("progress", progress).put("message", message ?: JSObject.NULL))
    }
}

class ApkInstallReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        when (val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, -999)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION")
                val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
                ApkInstaller.emit("confirm")
                confirm?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)?.let { ctx.startActivity(it) }
            }
            PackageInstaller.STATUS_SUCCESS -> ApkInstaller.emit("success", 1.0)
            else -> ApkInstaller.emit("failed", 0.0, "$status ${intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)}")
        }
    }
}
