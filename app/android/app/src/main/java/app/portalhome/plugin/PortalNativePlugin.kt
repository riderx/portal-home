package app.portalhome.plugin

import android.Manifest
import android.app.ActivityManager
import android.app.AlarmManager
import android.app.KeyguardManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioManager
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import android.os.Process
import android.os.StatFs
import android.os.SystemClock
import android.provider.Settings
import android.view.WindowManager
import android.webkit.WebView
import app.portalhome.BuildConfig
import app.portalhome.Events
import app.portalhome.MainActivity
import app.portalhome.Provisioning
import app.portalhome.voice.VoiceRuntime
import app.portalhome.voice.VoiceService
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * "PortalNative": small, generic, stable surface. Policy lives in the (live-updatable) web layer.
 * Bump BuildConfig.NATIVE_VERSION (app/build.gradle) whenever this API changes.
 */
@CapacitorPlugin(
    name = "PortalNative",
    permissions = [
        Permission(alias = "microphone", strings = [Manifest.permission.RECORD_AUDIO]),
        Permission(alias = "camera", strings = [Manifest.permission.CAMERA]),
        Permission(alias = "notifications", strings = [Manifest.permission.POST_NOTIFICATIONS]),
    ],
)
class PortalNativePlugin : Plugin() {
    private val io = Executors.newCachedThreadPool()
    private var screenLock: PowerManager.WakeLock? = null

    override fun load() {
        Events.sink = { name, data -> notifyListeners(name, data, true) }
        // The Portal's camera/mic privacy switch (top of the frame) is reported with a sticky broadcast.
        runCatching {
            val sticky = androidx.core.content.ContextCompat.registerReceiver(
                context, privacyReceiver, android.content.IntentFilter(PRIVACY_ACTION), androidx.core.content.ContextCompat.RECEIVER_EXPORTED,
            )
            lastPrivacy = extrasJson(sticky)
        }
        watchShutter()
    }

    // The middle position of the switch only closes the camera shutter. Its broadcast
    // (SHUTTER_STATE_CHANGED) needs a Meta signature permission, but Meta logs every change and this app may
    // read the log: follow it and add "shutter" (1 = camera covered) to the privacy extras.
    @Volatile private var shutter: Int? = null
    private val shutterRe = Regex("(?:shutter_state=|shutterState = |shutter state is )(\\d)")
    private fun watchShutter() {
        io.execute {
            runCatching {
                val p = ProcessBuilder("logcat", "-d", "-v", "brief", "-s", "PlatformStateService:D", "StatusViewPrivacyController:D", "ShutterStateObserver:V")
                    .redirectErrorStream(true).start()
                p.inputStream.bufferedReader().forEachLine { l -> shutterRe.find(l)?.let { shutter = it.groupValues[1].toInt() } }
                if (shutter != null) setShutter(shutter!!, false)
            }
            while (true) {
                runCatching {
                    val p = ProcessBuilder("logcat", "-T", "1", "-v", "brief", "-s", "StatusViewPrivacyController:D", "ShutterStateObserver:V")
                        .redirectErrorStream(true).start()
                    p.inputStream.bufferedReader().forEachLine { l -> shutterRe.find(l)?.let { setShutter(it.groupValues[1].toInt(), true) } }
                }
                Thread.sleep(5000)
            }
        }
    }
    private fun setShutter(v: Int, emit: Boolean) {
        val changed = v != (lastPrivacy.optJSONObject("extras")?.optInt("shutter", -1) ?: -1)
        shutter = v
        lastPrivacy = withShutter(lastPrivacy)
        if (emit && changed) Events.emit("privacy", lastPrivacy)
    }
    private fun withShutter(o: JSObject): JSObject {
        val s = shutter ?: return o
        val ex = o.optJSONObject("extras") ?: org.json.JSONObject()
        ex.put("shutter", s)
        return o.put("available", true).put("extras", ex)
    }

    override fun handleOnDestroy() {
        Events.sink = null
        runCatching { context.unregisterReceiver(privacyReceiver) }
        super.handleOnDestroy()
    }

    private val PRIVACY_ACTION = "android.intent.action.PRIVACY_CHANGE"
    @Volatile private var lastPrivacy: JSObject = JSObject()
    private val privacyReceiver = object : android.content.BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) {
            lastPrivacy = withShutter(extrasJson(i))
            Events.emit("privacy", lastPrivacy)
        }
    }

    /** Every extra of the broadcast, with its type, so JS can read whatever keys this firmware uses. */
    private fun extrasJson(i: Intent?): JSObject {
        val o = JSObject()
        val b = i?.extras ?: return o.put("available", i != null)
        o.put("available", true)
        val raw = JSObject()
        for (k in b.keySet()) {
            @Suppress("DEPRECATION") val v = b.get(k)
            when (v) {
                is Boolean -> raw.put(k, v)
                is Int -> raw.put(k, v)
                is Long -> raw.put(k, v)
                is Float, is Double -> raw.put(k, (v as Number).toDouble())
                null -> raw.put(k, JSObject.NULL)
                else -> raw.put(k, v.toString())
            }
        }
        return o.put("extras", raw)
    }

    @PluginMethod
    fun getLevels(call: PluginCall) {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val vol = Math.round(am.getStreamVolume(AudioManager.STREAM_MUSIC) * 100f / am.getStreamMaxVolume(AudioManager.STREAM_MUSIC))
        val b = runCatching { Settings.System.getInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS) }.getOrDefault(200)
        call.resolve(JSObject().put("volume", vol).put("brightness", Math.round(b * 100f / 255)))
    }

    @PluginMethod
    fun getPrivacy(call: PluginCall) {
        call.resolve(lastPrivacy)
    }

    private val rt get() = VoiceRuntime.get(context)

    // ---------------------------------------------------------------- app / provisioning

    @PluginMethod
    fun getInfo(call: PluginCall) {
        val pi = context.packageManager.getPackageInfo(context.packageName, 0)
        call.resolve(JSObject().put("nativeVersion", BuildConfig.NATIVE_VERSION).put("versionName", pi.versionName)
            .put("versionCode", if (Build.VERSION.SDK_INT >= 28) pi.longVersionCode.toInt() else @Suppress("DEPRECATION") pi.versionCode))
    }

    // ---------- Generic native toolkit (native 4): lets new features ship as web bundles (Capgo) ----------

    /** Start any activity: {action?, data?, package?, component?, extras?: {k: string}}. */
    @PluginMethod
    fun intent(call: PluginCall) {
        try {
            val i = Intent(call.getString("action") ?: Intent.ACTION_VIEW)
            call.getString("data")?.let { i.data = android.net.Uri.parse(it) }
            call.getString("package")?.let { i.setPackage(it) }
            call.getString("component")?.let { i.component = android.content.ComponentName.unflattenFromString(it) }
            call.getObject("extras")?.let { ex -> ex.keys().forEach { k -> i.putExtra(k, ex.getString(k)) } }
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(i)
            call.resolve()
        } catch (e: Exception) {
            call.reject(e.message ?: e.toString())
        }
    }

    /** Android settings: {namespace: system|secure|global, key, value?}. Writes need WRITE_SETTINGS / WRITE_SECURE_SETTINGS. */
    @PluginMethod
    fun setting(call: PluginCall) {
        val ns = call.getString("namespace", "system")!!
        val key = call.getString("key") ?: return call.reject("key required")
        val value = call.getString("value")
        val r = context.contentResolver
        try {
            if (value != null) {
                when (ns) {
                    "secure" -> Settings.Secure.putString(r, key, value)
                    "global" -> Settings.Global.putString(r, key, value)
                    else -> Settings.System.putString(r, key, value)
                }
            }
            val cur = when (ns) {
                "secure" -> Settings.Secure.getString(r, key)
                "global" -> Settings.Global.getString(r, key)
                else -> Settings.System.getString(r, key)
            }
            call.resolve(JSObject().put("value", cur ?: JSObject.NULL))
        } catch (e: Exception) {
            call.reject(e.message ?: e.toString())
        }
    }

    /** Shell command as the app's uid (has DUMP/READ_LOGS): {cmd, timeoutSec?} → {exit, output}. */
    @PluginMethod
    fun exec(call: PluginCall) {
        val cmd = call.getString("cmd") ?: return call.reject("cmd required")
        val timeout = (call.getInt("timeoutSec") ?: 30).toLong()
        io.execute {
            try {
                val p = ProcessBuilder("sh", "-c", cmd).redirectErrorStream(true).start()
                val out = StringBuilder()
                val reader = Thread { p.inputStream.bufferedReader().forEachLine { if (out.length < 200_000) out.append(it).append('\n') } }
                reader.start()
                val done = p.waitFor(timeout, java.util.concurrent.TimeUnit.SECONDS)
                if (!done) p.destroyForcibly()
                reader.join(1000)
                call.resolve(JSObject().put("exit", if (done) p.exitValue() else -1).put("output", out.toString()))
            } catch (e: Exception) {
                call.reject(e.message ?: e.toString())
            }
        }
    }

    /** Installed packages: [{package, version, enabled}]. */
    @PluginMethod
    fun listPackages(call: PluginCall) {
        val arr = com.getcapacitor.JSArray()
        for (p in context.packageManager.getInstalledPackages(0)) {
            arr.put(JSObject().put("package", p.packageName).put("version", p.versionName ?: "").put("enabled", p.applicationInfo?.enabled ?: true))
        }
        call.resolve(JSObject().put("packages", arr))
    }

    /** JPEG of the app's own screen (PixelCopy of the window, WebView included) as base64. */
    @PluginMethod
    fun screenshot(call: PluginCall) {
        val quality = call.getInt("quality") ?: 70
        activity.runOnUiThread {
            try {
                val w = activity.window
                val v = w.decorView
                val bmp = android.graphics.Bitmap.createBitmap(v.width, v.height, android.graphics.Bitmap.Config.ARGB_8888)
                android.view.PixelCopy.request(w, bmp, { res ->
                    if (res != android.view.PixelCopy.SUCCESS) {
                        call.reject("PixelCopy failed $res"); return@request
                    }
                    io.execute {
                        val out = java.io.ByteArrayOutputStream()
                        bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, quality, out)
                        bmp.recycle()
                        call.resolve(JSObject().put("jpeg", android.util.Base64.encodeToString(out.toByteArray(), android.util.Base64.NO_WRAP)))
                    }
                }, android.os.Handler(android.os.Looper.getMainLooper()))
            } catch (e: Exception) {
                call.reject(e.message ?: e.toString())
            }
        }
    }

    /** Opens Android/Meta system settings (Wi-Fi, or everything). Back returns to the home screen. */
    @PluginMethod
    fun openSettings(call: PluginCall) {
        val action = when (call.getString("what", "wifi")) {
            "all" -> Settings.ACTION_SETTINGS
            "bluetooth" -> Settings.ACTION_BLUETOOTH_SETTINGS
            "sound" -> Settings.ACTION_SOUND_SETTINGS
            "display" -> Settings.ACTION_DISPLAY_SETTINGS
            else -> Settings.ACTION_WIFI_SETTINGS
        }
        try {
            context.startActivity(Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            call.resolve()
        } catch (e: Exception) {
            try {
                context.startActivity(Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                call.resolve()
            } catch (e2: Exception) {
                call.reject(e2.message ?: e2.toString())
            }
        }
    }

    /** Wi-Fi positioning (see [WifiLocator]). Rejects with "no_key", "no_access_points" or "google_<code>: …". */
    @PluginMethod
    fun wifiLocate(call: PluginCall) {
        io.execute {
            try {
                call.resolve(JSObject.fromJSONObject(WifiLocator.locate(context)))
            } catch (e: Exception) {
                call.reject(e.message ?: e.toString())
            }
        }
    }

    @PluginMethod
    fun getProvisioning(call: PluginCall) = call.resolve(Provisioning.toJs(context))

    @PluginMethod
    fun setProvisioning(call: PluginCall) {
        Provisioning.write(context, call.getString("hubUrl"), call.getString("deviceToken"))
        call.resolve()
    }

    // ---------------------------------------------------------------- screen

    @PluginMethod
    fun setKeepScreenOn(call: PluginCall) {
        val on = call.getBoolean("on", true)!!
        activity.runOnUiThread {
            if (on) activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            call.resolve()
        }
    }

    /** Turn the screen on and bring the home screen to the front (incoming call, reminder). */
    @PluginMethod
    fun wakeScreen(call: PluginCall) {
        val secs = call.getInt("seconds", 60)!!.coerceIn(5, 600)
        val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        @Suppress("DEPRECATION")
        val wl = pm.newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP or PowerManager.ON_AFTER_RELEASE, "portalhome:screen")
        runCatching { screenLock?.release() }
        wl.acquire(secs * 1000L)
        screenLock = wl
        activity.runOnUiThread {
            activity.setTurnScreenOn(true)
            activity.setShowWhenLocked(true)
            (context.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager).requestDismissKeyguard(activity, null)
            activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            if (!activity.hasWindowFocus()) {
                runCatching {
                    context.startActivity(Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT))
                }
            }
            call.resolve()
        }
    }

    /** level 0-100 (window brightness), -1 = give control back to the system. persist=true also writes the system setting. */
    @PluginMethod
    fun setBrightness(call: PluginCall) {
        val level = call.getInt("level", -1)!!
        val persist = call.getBoolean("persist", false)!!
        var system = false
        if (persist && level >= 0 && Settings.System.canWrite(context)) {
            runCatching {
                Settings.System.putInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS_MODE, Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL)
                Settings.System.putInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS, (level.coerceIn(1, 100) * 255 / 100))
                system = true
            }
        }
        activity.runOnUiThread {
            val lp = activity.window.attributes
            lp.screenBrightness = if (level < 0 || system) WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE else (level.coerceIn(1, 100) / 100f)
            activity.window.attributes = lp
            call.resolve(JSObject().put("system", system))
        }
    }

    @PluginMethod
    fun setVolume(call: PluginCall) {
        val level = call.getInt("level", 70)!!.coerceIn(0, 100)
        val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        for (s in intArrayOf(AudioManager.STREAM_MUSIC, AudioManager.STREAM_VOICE_CALL, AudioManager.STREAM_RING, AudioManager.STREAM_NOTIFICATION)) {
            runCatching {
                val max = am.getStreamMaxVolume(s)
                val v = Math.round(level / 100f * max).let { if (s == AudioManager.STREAM_VOICE_CALL) it.coerceAtLeast(1) else it }
                am.setStreamVolume(s, v, 0)
            }
        }
        call.resolve(JSObject().put("level", level))
    }

    @PluginMethod
    fun getDeviceInfo(call: PluginCall) {
        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val mi = ActivityManager.MemoryInfo().also { am.getMemoryInfo(it) }
        val bat = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val lvl = bat?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = bat?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
        val plugged = (bat?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) != 0
        val pi = context.packageManager.getPackageInfo(context.packageName, 0)
        val wv = runCatching { WebView.getCurrentWebViewPackage() }.getOrNull()
        val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val vol = Math.round(audio.getStreamVolume(AudioManager.STREAM_MUSIC) * 100f / audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC))
        val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        val home = context.packageManager.resolveActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), 0)
        val sysBright = runCatching { Settings.System.getInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS) * 100 / 255 }.getOrDefault(-1)
        val winBright = activity?.window?.attributes?.screenBrightness ?: -1f
        call.resolve(
            JSObject()
                .put("nativeVersion", BuildConfig.NATIVE_VERSION)
                .put("versionName", pi.versionName)
                .put("versionCode", pi.longVersionCode.toInt())
                .put("android", Build.VERSION.RELEASE)
                .put("sdkInt", Build.VERSION.SDK_INT)
                .put("model", Build.MODEL)
                .put("manufacturer", Build.MANUFACTURER)
                .put("webViewPackage", wv?.packageName ?: "unknown")
                .put("webViewVersion", wv?.versionName ?: "unknown")
                .put("totalRamMb", mi.totalMem / 1_000_000)
                .put("freeRamMb", mi.availMem / 1_000_000)
                .put("lowRam", mi.lowMemory)
                .put("battery", if (lvl >= 0) lvl * 100 / scale else -1)
                .put("charging", plugged)
                .put("freeStorageMb", StatFs(context.filesDir.absolutePath).availableBytes / 1_000_000)
                .put("canWriteSettings", Settings.System.canWrite(context))
                .put("canInstallPackages", context.packageManager.canRequestPackageInstalls())
                .put("ignoringBatteryOptimizations", pm.isIgnoringBatteryOptimizations(context.packageName))
                .put("isDefaultHome", home?.activityInfo?.packageName == context.packageName)
                .put("uptimeSec", SystemClock.elapsedRealtime() / 1000)
                .put("volume", vol)
                .put("brightness", if (winBright >= 0) Math.round(winBright * 100) else sysBright),
        )
    }

    @PluginMethod
    fun restartApp(call: PluginCall) {
        call.resolve()
        val i = Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
        val pi = PendingIntent.getActivity(context, 1, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_CANCEL_CURRENT)
        (context.getSystemService(Context.ALARM_SERVICE) as AlarmManager).set(AlarmManager.ELAPSED_REALTIME, SystemClock.elapsedRealtime() + 800, pi)
        activity.finishAffinity()
        Process.killProcess(Process.myPid())
    }

    @PluginMethod
    fun installApk(call: PluginCall) {
        val url = call.getString("url") ?: return call.reject("url required")
        io.execute {
            try {
                call.resolve(JSObject().put("status", ApkInstaller.install(context, url)))
            } catch (e: Exception) {
                ApkInstaller.emit("failed", 0.0, e.message)
                call.reject("install failed: ${e.message}")
            }
        }
    }

    @PluginMethod
    fun ensurePermissions(call: PluginCall) {
        if (getPermissionState("microphone") != PermissionState.GRANTED || getPermissionState("camera") != PermissionState.GRANTED) {
            requestAllPermissions(call, "permsDone")
        } else permsDone(call)
    }

    @PermissionCallback
    private fun permsDone(call: PluginCall) {
        val mic = getPermissionState("microphone") == PermissionState.GRANTED
        if (mic) VoiceService.start(context)
        call.resolve(JSObject().put("microphone", mic).put("camera", getPermissionState("camera") == PermissionState.GRANTED)
            .put("notifications", Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED))
    }

    // ---------------------------------------------------------------- voice

    @PluginMethod
    fun configureVoice(call: PluginCall) {
        VoiceRuntime.configure(context, JSONObject(call.data.toString()))
        rt.models.ensure(rt.engine.cfg.neededModels())
        call.resolve()
    }

    @PluginMethod
    fun setWakeWord(call: PluginCall) {
        val cur = JSONObject(context.getSharedPreferences("portal_voice", Context.MODE_PRIVATE).getString("config", "{}")!!)
        cur.put("wakeWord", call.getString("phrase") ?: return call.reject("phrase required"))
        call.getArray("aliases")?.let { cur.put("wakeAliases", it) }
        call.getString("language")?.let { cur.put("language", it) }
        VoiceRuntime.configure(context, cur)
        call.resolve()
    }

    @PluginMethod
    fun startVoice(call: PluginCall) {
        VoiceService.start(context)
        VoiceRuntime.startAll(context)
        call.resolve()
    }

    @PluginMethod
    fun stopVoice(call: PluginCall) {
        io.execute { rt.engine.stop(); call.resolve() }
    }

    @PluginMethod
    fun restartVoice(call: PluginCall) {
        io.execute {
            rt.engine.configure(app.portalhome.voice.VoiceConfig.load(context))
            rt.engine.restart()
            call.resolve()
        }
    }

    @PluginMethod
    fun startListening(call: PluginCall) {
        rt.tts.stop()
        rt.engine.start()
        rt.engine.startListening(call.getInt("maxSec", 12)!!)
        call.resolve()
    }

    @PluginMethod
    fun stopListening(call: PluginCall) {
        rt.engine.stopListening()
        call.resolve()
    }

    /** Release the microphone (WebRTC call). Resolves once AudioRecord is really released. */
    @PluginMethod
    fun pauseVoice(call: PluginCall) {
        io.execute { rt.tts.stop(); rt.engine.pause(); call.resolve() }
    }

    @PluginMethod
    fun resumeVoice(call: PluginCall) {
        rt.engine.resume()
        call.resolve()
    }

    @PluginMethod
    fun speak(call: PluginCall) {
        val text = call.getString("text")?.takeIf { it.isNotBlank() } ?: return call.resolve(JSObject().put("engine", "none"))
        val speed = call.getFloat("speed", 0.92f)!!
        val engine = rt.engine
        rt.tts.speak(engine.cfg, text, speed, before = { engine.muted = true }) { used ->
            // keep the mic deaf a little longer so the tail of our own voice is not heard
            Thread.sleep(350)
            engine.muted = false
            call.resolve(JSObject().put("engine", used))
        }
    }

    @PluginMethod
    fun stopSpeaking(call: PluginCall) {
        rt.tts.stop()
        rt.engine.muted = false
        call.resolve()
    }

    @PluginMethod
    fun getVoiceStatus(call: PluginCall) = call.resolve(VoiceRuntime.statusJson(context))

    @PluginMethod
    fun downloadModels(call: PluginCall) {
        val ids = call.getArray("ids")?.toList<String>()
        val cfg = rt.engine.cfg
        val specs = if (ids.isNullOrEmpty()) cfg.neededModels() else cfg.models.filter { it.id in ids }
        rt.models.ensure(specs)
        call.resolve()
    }
}
