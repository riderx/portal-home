package app.portalhome;

import android.content.Context;
import android.content.SharedPreferences;

@SuppressWarnings("deprecation")

/**
 * Provisioning (hub URL + device token). Set once over USB, changeable remotely.
 * Same file/keys as the bootstrap agent (versionCode <= 4), so an APK update keeps them.
 * MODE_MULTI_PROCESS: the agent runs in the ":agent" process, the UI in the main one.
 */
public final class Prefs {
    private static SharedPreferences p(Context c) { return c.getSharedPreferences("portal", Context.MODE_PRIVATE | Context.MODE_MULTI_PROCESS); }
    public static String hub(Context c) { return p(c).getString("hubUrl", ""); }
    public static String token(Context c) { return p(c).getString("deviceToken", ""); }
    public static String uiUrl(Context c) {
        String custom = p(c).getString("uiUrl", "");
        return custom.isEmpty() ? hub(c) + "/portal/" : custom;
    }
    public static void set(Context c, String key, String value) { p(c).edit().putString(key, value).commit(); }
}
