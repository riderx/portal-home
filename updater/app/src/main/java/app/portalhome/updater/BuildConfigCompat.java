package app.portalhome.updater;

import android.content.Context;

final class BuildConfigCompat {
    static long versionCode(Context c) {
        try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).getLongVersionCode(); }
        catch (Exception e) { return -1; }
    }
}
