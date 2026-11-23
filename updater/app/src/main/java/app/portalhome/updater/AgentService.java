package app.portalhome.updater;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.File;
import java.util.concurrent.TimeUnit;

/**
 * Standalone remote updater for the Portal (package app.portalhome.updater), independent of the main app:
 * if the main app (app.portalhome) breaks, this one can still install a fixed APK, run commands and relaunch it.
 * It also watches the main app: when the hub says the app has not reported for 10 min, it relaunches it.
 *
 * Remote-management agent. Always running (foreground), survives reboots via BootReceiver.
 * Polls the hub for commands: install_apk, exec (shell as this app's uid), reload, set_pref, restart, volume.
 * This is how the Portal is managed remotely once ADB is gone (ADB switches itself off at every reboot).
 */
public class AgentService extends Service {
    private static final StringBuilder LOG = new StringBuilder();
    private volatile boolean running = false;

    public static void start(Context c) {
        Intent i = new Intent(c, AgentService.class);
        if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
    }

    public static synchronized void log(Context c, String line) {
        LOG.append(System.currentTimeMillis()).append(' ').append(line).append('\n');
        if (LOG.length() > 20000) LOG.delete(0, LOG.length() - 20000);
    }

    static final String MAIN_PKG = "app.portalhome";
    private long lastOk = System.currentTimeMillis();

    /**
     * DNS safety net: when a filtering DNS is set (Private DNS "hostname", e.g. Cloudflare Zero Trust) and the
     * hub has been unreachable for 10 min, the filter is probably what broke the network → go back to
     * automatic DNS so the Portal (and remote access) come back by themselves.
     */
    private void dnsSafetyNet() {
        try {
            String mode = android.provider.Settings.Global.getString(getContentResolver(), "private_dns_mode");
            if (!"hostname".equals(mode) || System.currentTimeMillis() - lastOk < 10 * 60_000) return;
            String host = android.provider.Settings.Global.getString(getContentResolver(), "private_dns_specifier");
            android.provider.Settings.Global.putString(getContentResolver(), "private_dns_mode", "opportunistic");
            Prefs.set(this, "dnsRolledBack", host + "@" + System.currentTimeMillis());
            log(this, "dns safety net: hub unreachable 10 min with private DNS " + host + " -> back to automatic");
            lastOk = System.currentTimeMillis(); // give the network time before checking again
        } catch (Exception e) {
            log(this, "dns safety net failed: " + e);
        }
    }
    private long lastRelaunch = 0;

    private void launchMain() {
        Intent i = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
                .setComponent(new android.content.ComponentName(MAIN_PKG, MAIN_PKG + ".MainActivity"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        startActivity(i);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        // Provisioning (once, over adb): am start-foreground-service ... --es hubUrl … --es deviceToken …
        if (intent != null) for (String k : new String[]{"hubUrl", "deviceToken"}) {
            String v = intent.getStringExtra(k);
            if (v != null && !v.isEmpty()) Prefs.set(this, k, v.replaceAll("/+$", ""));
        }
        InstallAutoConfirmService.ensureEnabled(this);
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        nm.createNotificationChannel(new NotificationChannel("agent", "Portal Home", NotificationManager.IMPORTANCE_MIN));
        Notification n = new Notification.Builder(this, "agent").setContentTitle("Portal Home")
                .setSmallIcon(android.R.drawable.ic_menu_gallery).build();
        startForeground(1, n);
        if (!running) { running = true; new Thread(this::loop, "agent").start(); }
        return START_STICKY;
    }

    private void loop() {
        PowerManager.WakeLock wl = ((PowerManager) getSystemService(POWER_SERVICE))
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "portal:agent");
        long backoff = 5;
        while (running) {
            try {
                if (Prefs.hub(this).isEmpty()) { TimeUnit.SECONDS.sleep(10); continue; }
                wl.acquire(60_000);
                JSONObject body = new JSONObject().put("info", info()).put("log", drainLog());
                JSONObject res = new JSONObject(Http.request(this, "POST", "/api/device/agent", body.toString()));
                lastOk = System.currentTimeMillis();
                JSONArray cmds = res.optJSONArray("commands");
                for (int i = 0; cmds != null && i < cmds.length(); i++) handle(cmds.getJSONObject(i));
                // Watchdog: the main app reports to the hub every few minutes; silent for 10 min → relaunch it.
                long appAge = res.optLong("appAgeSec", -1);
                if (appAge > 600 && System.currentTimeMillis() - lastRelaunch > 15 * 60_000) {
                    lastRelaunch = System.currentTimeMillis();
                    log(this, "watchdog: main app silent for " + appAge + " s, relaunching");
                    try { launchMain(); } catch (Exception e) { log(this, "relaunch failed " + e); }
                }
                backoff = 5;
                TimeUnit.SECONDS.sleep(res.optInt("pollSeconds", 20));
            } catch (Exception e) {
                log(this, "agent error: " + e);
                dnsSafetyNet();
                try { TimeUnit.SECONDS.sleep(backoff); } catch (InterruptedException ignored) {}
                backoff = Math.min(backoff * 2, 300);
            } finally {
                if (wl.isHeld()) wl.release();
            }
        }
    }

    private void handle(JSONObject cmd) {
        String id = cmd.optString("id"), type = cmd.optString("type");
        String output;
        try {
            switch (type) {
                case "exec": output = exec(cmd.getString("cmd"), cmd.optInt("timeoutSec", 60)); break;
                case "install_apk": Installer.install(this, cmd.getString("url")); output = "install started"; break;
                case "put_setting": {   // needs WRITE_SECURE_SETTINGS (granted over USB at setup)
                    String ns = cmd.optString("namespace", "global"), k = cmd.getString("key"), v = cmd.getString("value");
                    boolean ok = "secure".equals(ns) ? android.provider.Settings.Secure.putString(getContentResolver(), k, v)
                            : "system".equals(ns) ? android.provider.Settings.System.putString(getContentResolver(), k, v)
                            : android.provider.Settings.Global.putString(getContentResolver(), k, v);
                    output = "ok=" + ok; break;
                }
                case "get_setting": {
                    String ns = cmd.optString("namespace", "global"), k = cmd.getString("key");
                    output = "secure".equals(ns) ? android.provider.Settings.Secure.getString(getContentResolver(), k)
                            : "system".equals(ns) ? android.provider.Settings.System.getString(getContentResolver(), k)
                            : android.provider.Settings.Global.getString(getContentResolver(), k);
                    break;
                }
                case "start_activity": {
                    Intent i = new Intent(cmd.optString("action", Intent.ACTION_MAIN));
                    if (cmd.has("component")) i.setComponent(android.content.ComponentName.unflattenFromString(cmd.getString("component")));
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(i); output = "ok"; break;
                }
                case "set_pref": Prefs.set(this, cmd.getString("key"), cmd.getString("value")); output = "ok"; break;
                case "reload":
                case "open_home": launchMain(); output = "ok"; break;
                case "volume": {
                    AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
                    for (int s : new int[]{AudioManager.STREAM_MUSIC, AudioManager.STREAM_VOICE_CALL, AudioManager.STREAM_RING}) {
                        am.setStreamVolume(s, Math.round(am.getStreamMaxVolume(s) * cmd.getInt("level") / 100f), 0);
                    }
                    output = "ok"; break;
                }
                case "restart": output = "restarting"; report(id, output); System.exit(0); return;
                default: output = "unknown command " + type;
            }
        } catch (Exception e) {
            output = "ERROR " + e;
        }
        report(id, output);
    }

    private void report(String id, String output) {
        try {
            Http.request(this, "POST", "/api/device/agent/result",
                    new JSONObject().put("id", id).put("output", output.length() > 60000 ? output.substring(0, 60000) : output).toString());
        } catch (Exception e) { log(this, "report failed " + e); }
    }

    static String exec(String cmd, int timeoutSec) throws Exception {
        Process p = new ProcessBuilder("sh", "-c", cmd).redirectErrorStream(true).start();
        if (!p.waitFor(timeoutSec, TimeUnit.SECONDS)) { p.destroyForcibly(); return "TIMEOUT\n" + Http.readAll(p.getInputStream()); }
        return "exit=" + p.exitValue() + "\n" + Http.readAll(p.getInputStream());
    }

    private JSONObject info() throws Exception {
        android.app.ActivityManager.MemoryInfo mi = new android.app.ActivityManager.MemoryInfo();
        ((android.app.ActivityManager) getSystemService(ACTIVITY_SERVICE)).getMemoryInfo(mi);
        String webview = "?";
        try { webview = android.webkit.WebView.getCurrentWebViewPackage().packageName + " " + android.webkit.WebView.getCurrentWebViewPackage().versionName; } catch (Throwable ignored) {}
        return new JSONObject()
                .put("package", getPackageName()).put("role", "updater")
                .put("privateDns", android.provider.Settings.Global.getString(getContentResolver(), "private_dns_mode") + " " + android.provider.Settings.Global.getString(getContentResolver(), "private_dns_specifier")).put("model", Build.MODEL).put("device", Build.DEVICE).put("sdk", Build.VERSION.SDK_INT)
                .put("build", Build.DISPLAY).put("fingerprint", Build.FINGERPRINT)
                .put("versionCode", BuildConfigCompat.versionCode(this)).put("webview", webview)
                .put("freeRamMb", mi.availMem / 1048576).put("totalRamMb", mi.totalMem / 1048576)
                .put("freeDiskMb", new File(getFilesDir().getPath()).getUsableSpace() / 1048576);
    }

    private static synchronized String drainLog() { String s = LOG.toString(); LOG.setLength(0); return s; }

    @Override public IBinder onBind(Intent intent) { return null; }
}
