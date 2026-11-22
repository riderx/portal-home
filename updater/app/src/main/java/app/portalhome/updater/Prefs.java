package app.portalhome.updater;

import android.content.Context;
import android.content.SharedPreferences;

/** Provisioning (hub URL + device token). Set once over USB, changeable remotely. */
public final class Prefs {
    private static SharedPreferences p(Context c) { return c.getSharedPreferences("portal", Context.MODE_PRIVATE); }
    public static String hub(Context c) { return p(c).getString("hubUrl", ""); }
    public static String token(Context c) { return p(c).getString("deviceToken", ""); }
    public static String uiUrl(Context c) {
        String custom = p(c).getString("uiUrl", "");
        return custom.isEmpty() ? hub(c) + "/portal/" : custom;
    }
    public static void set(Context c, String key, String value) { p(c).edit().putString(key, value).apply(); }
}
