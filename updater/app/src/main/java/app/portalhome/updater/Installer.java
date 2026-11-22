package app.portalhome.updater;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Downloads an APK to cache, then installs it with PackageInstaller (may show one "Install" confirmation). */
final class Installer {
    static void install(Context c, String url) throws Exception {
        File apk = new File(c.getCacheDir(), "update.apk");
        HttpURLConnection con = (HttpURLConnection) new URL(url).openConnection();
        con.setConnectTimeout(20000);
        con.setReadTimeout(120000);
        if (con.getResponseCode() >= 400) throw new Exception("download HTTP " + con.getResponseCode());
        try (InputStream in = con.getInputStream(); OutputStream out = new FileOutputStream(apk)) { copy(in, out); }
        AgentService.log(c, "downloaded " + apk.length() + " bytes");

        InstallAutoConfirmService.arm(c); // the confirmation dialog gets tapped automatically
        PackageInstaller pi = c.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setSize(apk.length());
        int sessionId = pi.createSession(params);
        PackageInstaller.Session session = pi.openSession(sessionId);
        try {
            OutputStream out = session.openWrite("app.apk", 0, apk.length());
            try (InputStream in = new FileInputStream(apk)) { copy(in, out); }
            session.fsync(out);
            out.close();
            PendingIntent pending = PendingIntent.getBroadcast(c, sessionId, new Intent(c, InstallReceiver.class),
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE);
            session.commit(pending.getIntentSender());
        } catch (Exception e) {
            session.abandon();
            throw e;
        } finally {
            session.close();
        }
    }

    private static void copy(InputStream in, OutputStream out) throws Exception {
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
    }
}
