package app.portalhome.voice

import android.content.Context
import android.os.StatFs
import android.util.Log
import app.portalhome.Events
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import org.apache.commons.compress.archivers.tar.TarArchiveInputStream
import org.apache.commons.compress.compressors.bzip2.BZip2CompressorInputStream
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/**
 * Downloads sherpa-onnx model archives (.tar.bz2 from GitHub releases) into filesDir/models/<id>,
 * smallest first, one at a time, with resume, retries and progress events. Never used by the
 * always-on listening path itself (that is 100 % offline).
 */
class ModelManager(private val ctx: Context) {
    data class St(var state: String, var progress: Float = 0f, var error: String? = null)

    private val root = File(ctx.filesDir, "models").apply { mkdirs() }
    private val tmp = File(root, ".tmp").apply { mkdirs() }
    private val states = ConcurrentHashMap<String, St>()
    private val queued = ConcurrentHashMap.newKeySet<String>()
    private val worker = Executors.newSingleThreadExecutor { r -> Thread(r, "portal-models").apply { priority = Thread.MIN_PRIORITY } }
    var onReady: ((String) -> Unit)? = null

    fun dir(id: String) = File(root, id)
    fun isReady(id: String?) = id != null && File(dir(id), ".ready").exists()

    fun state(spec: ModelSpec): St = when {
        isReady(spec.id) -> St("ready", 1f)
        else -> states[spec.id] ?: St("missing")
    }

    /** Resolve a file inside a model folder: explicit name from the spec, else auto-detect. */
    fun file(spec: ModelSpec, key: String): String? {
        val d = dir(spec.id)
        spec.files[key]?.let { val f = File(d, it); if (f.exists()) return f.absolutePath }
        val all = d.listFiles()?.toList() ?: return null
        fun pick(prefix: String): File? {
            val c = all.filter { it.isFile && it.name.startsWith(prefix) && it.name.endsWith(".onnx") }
            return c.firstOrNull { it.name.contains(".int8.") } ?: c.firstOrNull()
        }
        return when (key) {
            "encoder" -> pick("encoder")
            "decoder" -> pick("decoder")
            "joiner" -> pick("joiner")
            "tokens" -> all.firstOrNull { it.name == "tokens.txt" }
            "bpe" -> all.firstOrNull { it.name == "bpe.model" }
            "dataDir" -> all.firstOrNull { it.isDirectory && it.name == "espeak-ng-data" }
            "model" -> all.filter { it.isFile && it.name.endsWith(".onnx") && !it.name.startsWith("encoder") && !it.name.startsWith("decoder") && !it.name.startsWith("joiner") }
                .let { l -> l.firstOrNull { !it.name.contains(".int8.") } ?: l.firstOrNull() }
            else -> null
        }?.absolutePath
    }

    fun ensure(specs: List<ModelSpec>) {
        // Drop half-downloaded archives of models nobody asks for any more (e.g. after switching models):
        // on a Portal Mini a stale 300 MB archive is the difference between fitting and not fitting.
        val wanted = specs.map { it.id }.toSet()
        tmp.listFiles()?.forEach { f ->
            val id = f.name.removeSuffix(".tar.bz2")
            if (id !in wanted && id !in queued) { Log.i(TAG, "removing stale archive ${f.name}"); f.delete() }
        }
        // Same for extraction folders left behind when the process died mid-extract (reboot, APK update).
        root.listFiles()?.filter { it.isDirectory && it.name.endsWith(".partial") }?.forEach { d ->
            if (d.name.removeSuffix(".partial") !in queued) { Log.i(TAG, "removing stale ${d.name}"); d.deleteRecursively() }
        }
        for (s in specs.sortedBy { it.sizeMb }) {
            if (isReady(s.id) || !queued.add(s.id)) continue
            states[s.id] = St("queued")
            emit(s)
            worker.execute { runCatching { download(s) }.onFailure { Log.e(TAG, "download ${s.id}", it) }; queued.remove(s.id) }
        }
    }

    fun delete(id: String) {
        dir(id).deleteRecursively()
        states.remove(id)
    }

    fun statusJson(specs: List<ModelSpec>): JSArray {
        val a = JSArray()
        for (s in specs) {
            val st = state(s)
            a.put(JSObject().put("id", s.id).put("kind", s.kind).put("state", st.state).put("progress", st.progress.toDouble())
                .put("sizeMb", s.sizeMb).put("error", st.error ?: JSObject.NULL))
        }
        return a
    }

    private fun emit(s: ModelSpec) {
        val st = state(s)
        Events.emit("modelProgress", JSObject().put("id", s.id).put("state", st.state).put("progress", st.progress.toDouble()).put("error", st.error ?: JSObject.NULL))
    }

    private fun download(s: ModelSpec) {
        val archive = File(tmp, "${s.id}.tar.bz2")
        // A resumed download already holds part of the archive on disk: count it as available.
        val haveMb = (if (archive.exists()) archive.length() else 0L) / 1_000_000
        val freeMb = StatFs(root.absolutePath).availableBytes / 1_000_000 + haveMb
        val needMb = (s.sizeMb * 3.2).toLong() + 50 // archive + extracted (bz2 ~ 1.5-2x) + margin
        if (freeMb < needMb) {
            states[s.id] = St("error", 0f, "not enough storage: ${freeMb} MB free, ${needMb} MB needed")
            emit(s); return
        }
        var attempt = 0
        while (true) {
            try {
                fetch(s, archive)
                break
            } catch (e: Exception) {
                attempt++
                Log.w(TAG, "fetch ${s.id} attempt $attempt failed: $e")
                if (attempt >= 5) {
                    states[s.id] = St("error", states[s.id]?.progress ?: 0f, e.message ?: e.toString()); emit(s); return
                }
                Thread.sleep(5000L * attempt)
            }
        }
        states[s.id] = St("extracting", 1f); emit(s)
        val out = File(root, "${s.id}.partial")
        try {
            out.deleteRecursively(); out.mkdirs()
            extract(archive, out)
            val dest = dir(s.id)
            dest.deleteRecursively()
            if (!out.renameTo(dest)) throw IllegalStateException("rename failed")
            File(dest, ".ready").writeText(System.currentTimeMillis().toString())
            archive.delete()
            states[s.id] = St("ready", 1f); emit(s)
            Log.i(TAG, "model ${s.id} ready")
            onReady?.invoke(s.id)
        } catch (e: Exception) {
            out.deleteRecursively(); archive.delete()
            states[s.id] = St("error", 0f, "extract: ${e.message}"); emit(s)
        }
    }

    private fun fetch(s: ModelSpec, archive: File) {
        var url = URL(s.url)
        var have = if (archive.exists()) archive.length() else 0L
        var conn: HttpURLConnection
        var redirects = 0
        while (true) {
            conn = url.openConnection() as HttpURLConnection
            conn.instanceFollowRedirects = false
            conn.connectTimeout = 20000
            conn.readTimeout = 60000
            conn.setRequestProperty("User-Agent", "PortalHome/1")
            if (have > 0) conn.setRequestProperty("Range", "bytes=$have-")
            val code = conn.responseCode
            if (code in 300..399 && redirects < 8) {
                url = URL(url, conn.getHeaderField("Location")); conn.disconnect(); redirects++; continue
            }
            if (code == 416) { archive.delete(); have = 0; conn.disconnect(); continue }
            if (code != 200 && code != 206) throw IllegalStateException("HTTP $code")
            if (code == 200) have = 0
            break
        }
        val total = have + conn.contentLengthLong.coerceAtLeast(0)
        states[s.id] = St("downloading", if (total > 0) have.toFloat() / total else 0f); emit(s)
        RandomAccessFile(archive, "rw").use { raf ->
            raf.setLength(have); raf.seek(have)
            conn.inputStream.use { inp ->
                val buf = ByteArray(1 shl 16)
                var done = have
                var lastPct = -1
                while (true) {
                    val n = inp.read(buf)
                    if (n < 0) break
                    raf.write(buf, 0, n)
                    done += n
                    if (total > 0) {
                        val pct = (done * 100 / total).toInt()
                        if (pct != lastPct) { lastPct = pct; states[s.id] = St("downloading", done.toFloat() / total); emit(s) }
                    }
                }
                if (total > 0 && done < total) throw IllegalStateException("truncated $done/$total")
            }
        }
        conn.disconnect()
    }

    private fun extract(archive: File, out: File) {
        val canonOut = out.canonicalPath + File.separator
        TarArchiveInputStream(BZip2CompressorInputStream(BufferedInputStream(FileInputStream(archive), 1 shl 16))).use { tar ->
            while (true) {
                val e = tar.nextEntry ?: break
                // strip the top-level folder of the archive
                val parts = e.name.split('/').filter { it.isNotEmpty() && it != "." }
                if (parts.size <= 1 && e.isDirectory) continue
                val rel = if (parts.size > 1) parts.drop(1).joinToString("/") else parts.firstOrNull() ?: continue
                if (rel.startsWith("test_wavs")) continue
                val f = File(out, rel)
                if (!f.canonicalPath.startsWith(canonOut)) throw SecurityException("bad entry ${e.name}")
                if (e.isDirectory) { f.mkdirs(); continue }
                if (e.isSymbolicLink) continue
                f.parentFile?.mkdirs()
                FileOutputStream(f).use { o -> tar.copyTo(o, 1 shl 16) }
            }
        }
    }

    companion object {
        const val TAG = "PortalModels"
    }
}
