package app.portalhome;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Color;
import android.media.AudioManager;
import android.os.Bundle;
import android.os.Handler;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import org.json.JSONObject;

/** HOME launcher: full-screen WebView showing the hub-hosted UI (updatable without touching the device). */
public class MainActivity extends Activity {
    static final String ACTION_RELOAD = "app.portalhome.RELOAD";
    private WebView web;
    private final Handler h = new Handler();

    private final BroadcastReceiver reload = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) { load(); }
    };

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        readProvisioning(getIntent());
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON | WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD);
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        WebView.setWebContentsDebuggingEnabled(true);
        web.addJavascriptInterface(new Bridge(), "PortalNative");
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest r) { runOnUiThread(() -> r.grant(r.getResources())); }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError err) {
                if (req.isForMainFrame()) offline("" + err.getDescription());
            }
        });
        setContentView(web);
        registerReceiver(reload, new IntentFilter(ACTION_RELOAD));
        AgentService.start(this);
        load();
    }

    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); if (readProvisioning(i)) load(); }

    private boolean readProvisioning(Intent i) {
        boolean changed = false;
        for (String k : new String[]{"hubUrl", "deviceToken", "uiUrl"}) {
            String v = i == null ? null : i.getStringExtra(k);
            if (v != null) { Prefs.set(this, k, v.replaceAll("/+$", "")); changed = true; }
        }
        return changed;
    }

    private void load() {
        if (Prefs.hub(this).isEmpty()) { offline("Not provisioned"); return; }
        web.loadUrl(Prefs.uiUrl(this));
    }

    private void offline(String why) {
        String html = "<html><body style='background:#111;color:#f3eee6;font-family:sans-serif;display:flex;align-items:center;"
                + "justify-content:center;height:100vh;margin:0;text-align:center'><div><div style='font-size:9vh'>"
                + new java.text.SimpleDateFormat("HH:mm").format(new java.util.Date())
                + "</div><div style='font-size:4vh;opacity:.7'>Connexion… / Connecting…</div><div style='font-size:2vh;opacity:.4'>"
                + why.replace("<", "") + "</div></div></body></html>";
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
        h.removeCallbacksAndMessages(null);
        h.postDelayed(this::load, 30_000);
    }

    @Override protected void onResume() {
        super.onResume();
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    @Override public void onBackPressed() { web.evaluateJavascript("window.onPortalBack&&window.onPortalBack()", null); }

    @Override protected void onDestroy() { unregisterReceiver(reload); super.onDestroy(); }

    /** Minimal JS API for the hosted UI. The full app replaces this later. */
    class Bridge {
        @JavascriptInterface public String info() {
            try {
                return new JSONObject().put("hubUrl", Prefs.hub(MainActivity.this)).put("deviceToken", Prefs.token(MainActivity.this))
                        .put("nativeVersion", 1).put("versionCode", BuildConfigCompat.versionCode(MainActivity.this)).toString();
            } catch (Exception e) { return "{}"; }
        }
        @JavascriptInterface public void setVolume(int level) {
            AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
            am.setStreamVolume(AudioManager.STREAM_MUSIC, Math.round(am.getStreamMaxVolume(AudioManager.STREAM_MUSIC) * level / 100f), 0);
        }
        @JavascriptInterface public void setBrightness(int level) {
            runOnUiThread(() -> { WindowManager.LayoutParams lp = getWindow().getAttributes(); lp.screenBrightness = level / 100f; getWindow().setAttributes(lp); });
        }
        @JavascriptInterface public void reload() { runOnUiThread(MainActivity.this::load); }
    }
}
