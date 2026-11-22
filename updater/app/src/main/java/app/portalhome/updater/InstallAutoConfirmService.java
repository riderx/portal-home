package app.portalhome.updater;

import android.accessibilityservice.AccessibilityService;
import android.content.Context;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import java.util.List;

/**
 * Taps "Install" in Android's package-installer dialog, so remote APK updates need nobody at the Portal.
 * Android 10 always asks the user to confirm an install made by a normal app; this service answers it.
 *
 * Safety: it only acts inside the system package installer, and only for 10 minutes after one of OUR
 * installers (Installer / ApkInstaller) armed it with {@link #arm(Context)}. Enabled by AgentService through
 * WRITE_SECURE_SETTINGS (granted over USB). Runs in the ":agent" process with the remote agent.
 */
public class InstallAutoConfirmService extends AccessibilityService {
    private static final String[] INSTALLERS = {"com.android.packageinstaller", "com.google.android.packageinstaller"};
    private static final String[] BUTTON_IDS = {":id/ok_button", ":id/button1"};
    private static final String[] LABELS = {"install", "installer", "update", "mettre à jour", "installieren", "instalar"};

    public static void arm(Context c) {
        Prefs.set(c, "autoConfirmUntil", String.valueOf(System.currentTimeMillis() + 10 * 60_000));
    }

    private boolean armed() {
        try {
            String v = getSharedPreferences("portal", MODE_PRIVATE | MODE_MULTI_PROCESS).getString("autoConfirmUntil", "0");
            return Long.parseLong(v) > System.currentTimeMillis();
        } catch (Exception e) {
            return false;
        }
    }

    @Override public void onAccessibilityEvent(AccessibilityEvent e) {
        if (e == null || e.getPackageName() == null || !armed()) return;
        String pkg = e.getPackageName().toString();
        boolean installer = false;
        for (String p : INSTALLERS) installer |= p.equals(pkg);
        if (!installer) return;
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return;
        try {
            for (String id : BUTTON_IDS) {
                List<AccessibilityNodeInfo> nodes = root.findAccessibilityNodeInfosByViewId(pkg + id);
                for (AccessibilityNodeInfo n : nodes) if (clickIfInstall(n)) return;
            }
            for (String label : LABELS) {
                for (AccessibilityNodeInfo n : root.findAccessibilityNodeInfosByText(label)) if (clickIfInstall(n)) return;
            }
        } finally {
            root.recycle();
        }
    }

    private boolean clickIfInstall(AccessibilityNodeInfo n) {
        if (n == null || !n.isEnabled() || !n.isClickable() || n.getText() == null) return false;
        String t = n.getText().toString().trim().toLowerCase();
        for (String label : LABELS) {
            if (t.equals(label)) {
                AgentService.log(this, "auto-confirm: tapping '" + n.getText() + "'");
                return n.performAction(AccessibilityNodeInfo.ACTION_CLICK);
            }
        }
        return false;
    }

    @Override public void onInterrupt() {}

    /** Adds this service to the enabled list (keeping Meta's own services). Needs WRITE_SECURE_SETTINGS. */
    static void ensureEnabled(Context c) {
        try {
            String me = c.getPackageName() + "/" + InstallAutoConfirmService.class.getName();
            android.content.ContentResolver r = c.getContentResolver();
            String cur = android.provider.Settings.Secure.getString(r, "enabled_accessibility_services");
            if (cur == null) cur = "";
            if (!cur.contains(me)) {
                android.provider.Settings.Secure.putString(r, "enabled_accessibility_services", cur.isEmpty() ? me : cur + ":" + me);
                AgentService.log(c, "auto-confirm service enabled");
            }
            android.provider.Settings.Secure.putString(r, "accessibility_enabled", "1");
        } catch (Exception e) {
            AgentService.log(c, "auto-confirm enable failed: " + e);
        }
    }
}
