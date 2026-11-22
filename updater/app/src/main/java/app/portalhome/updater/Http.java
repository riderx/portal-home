package app.portalhome.updater;

import android.content.Context;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

final class Http {
    static String request(Context c, String method, String path, String jsonBody) throws Exception {
        HttpURLConnection con = (HttpURLConnection) new URL(Prefs.hub(c) + path).openConnection();
        con.setRequestMethod(method);
        con.setConnectTimeout(15000);
        con.setReadTimeout(30000);
        con.setRequestProperty("Authorization", "Bearer " + Prefs.token(c));
        if (jsonBody != null) {
            con.setDoOutput(true);
            con.setRequestProperty("Content-Type", "application/json");
            try (OutputStream os = con.getOutputStream()) { os.write(jsonBody.getBytes("UTF-8")); }
        }
        int code = con.getResponseCode();
        InputStream in = code >= 400 ? con.getErrorStream() : con.getInputStream();
        String body = in == null ? "" : readAll(in);
        if (code >= 400) throw new Exception("HTTP " + code + " " + body);
        return body;
    }

    static String readAll(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        in.close();
        return out.toString("UTF-8");
    }
}
