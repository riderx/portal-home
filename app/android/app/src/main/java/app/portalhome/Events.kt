package app.portalhome

import android.util.Log
import com.getcapacitor.JSObject

/**
 * Tiny in-process event bus: native components (voice engine, model downloads, APK installer,
 * activity) emit, the Capacitor plugin forwards to JS via notifyListeners.
 */
object Events {
    @Volatile
    var sink: ((String, JSObject) -> Unit)? = null

    fun emit(name: String, data: JSObject = JSObject()) {
        val s = sink
        if (s == null) {
            Log.d("PortalEvents", "dropped $name (no plugin)")
            return
        }
        try {
            s(name, data)
        } catch (e: Exception) {
            Log.w("PortalEvents", "emit $name failed", e)
        }
    }
}
