package app.portalhome.plugin

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

/**
 * Wi-Fi positioning (like a phone): nearby access points → Google Geolocation API → lat/lon (~20-100 m).
 *
 * The access points come from `dumpsys wifiscanner` / `dumpsys wifi`, which this app may read because
 * DUMP was granted over USB. That avoids ACCESS_FINE_LOCATION + location mode, which the Portal does not have.
 * The API key lives only in the "portal" prefs (`googleGeoKey`, set remotely with the agent's set_pref),
 * never in the web layer or the repo.
 */
object WifiLocator {
    data class Ap(val bssid: String, val rssi: Int)

    private val ROW = Regex("""^\s+((?:[0-9a-f]{2}:){5}[0-9a-f]{2})\s+\d+\s+(-\d+)""", RegexOption.MULTILINE)
    private val CONNECTED = Regex("""BSSID: ((?:[0-9a-f]{2}:){5}[0-9a-f]{2}).*?RSSI: (-\d+)""")

    private fun dump(service: String): String = try {
        val p = ProcessBuilder("dumpsys", service).redirectErrorStream(true).start()
        val out = p.inputStream.bufferedReader().readText()
        p.waitFor(10, TimeUnit.SECONDS)
        out
    } catch (e: Exception) {
        ""
    }

    fun accessPoints(): List<Ap> {
        val best = HashMap<String, Int>()
        fun add(b: String, r: Int) {
            // Skip locally administered MACs (guest/mesh virtual APs): location databases ignore them.
            val first = b.substring(0, 2).toInt(16)
            if (first and 0x02 != 0) return
            best[b] = maxOf(best[b] ?: -200, r)
        }
        ROW.findAll(dump("wifiscanner")).forEach { add(it.groupValues[1], it.groupValues[2].toInt()) }
        dump("wifi").lineSequence().filter { it.startsWith("mWifiInfo") }.forEach { line ->
            CONNECTED.find(line)?.let { add(it.groupValues[1], it.groupValues[2].toInt()) }
        }
        return best.map { Ap(it.key, it.value) }.sortedByDescending { it.rssi }.take(40)
    }

    /** Returns {lat, lon, accuracy, aps}; throws with a short reason on failure. */
    fun locate(ctx: Context): JSONObject {
        val key = ctx.getSharedPreferences("portal", Context.MODE_PRIVATE or Context.MODE_MULTI_PROCESS).getString("googleGeoKey", "") ?: ""
        if (key.isBlank()) throw IllegalStateException("no_key")
        val aps = accessPoints()
        if (aps.isEmpty()) throw IllegalStateException("no_access_points")
        val body = JSONObject().put("considerIp", false).put("wifiAccessPoints", JSONArray().apply {
            aps.forEach { put(JSONObject().put("macAddress", it.bssid).put("signalStrength", it.rssi)) }
        })
        val c = URL("https://www.googleapis.com/geolocation/v1/geolocate?key=$key").openConnection() as HttpURLConnection
        c.requestMethod = "POST"
        c.connectTimeout = 15000
        c.readTimeout = 15000
        c.doOutput = true
        c.setRequestProperty("Content-Type", "application/json")
        c.outputStream.use { it.write(body.toString().toByteArray()) }
        val code = c.responseCode
        val text = (if (code >= 400) c.errorStream else c.inputStream)?.bufferedReader()?.readText() ?: ""
        c.disconnect()
        if (code >= 400) {
            val reason = runCatching { JSONObject(text).getJSONObject("error").getString("message") }.getOrDefault("HTTP $code")
            throw IllegalStateException("google_$code: $reason")
        }
        val j = JSONObject(text)
        val loc = j.getJSONObject("location")
        return JSONObject().put("lat", loc.getDouble("lat")).put("lon", loc.getDouble("lng"))
            .put("accuracy", j.optDouble("accuracy", -1.0)).put("aps", aps.size)
    }
}
