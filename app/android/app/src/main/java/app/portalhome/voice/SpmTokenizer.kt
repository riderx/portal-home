package app.portalhome.voice

import java.io.File
import java.text.Normalizer

/**
 * SentencePiece *unigram* encoder (Viterbi over piece log-probs read from bpe.model protobuf).
 * Used to turn an arbitrary wake phrase into the token line the sherpa-onnx KeywordSpotter needs,
 * so the wake word can be changed remotely without a Python text2token step.
 * Verified against the gigaspeech KWS model's keywords.txt (9/9 identical).
 */
class SpmTokenizer(bpeModel: File) {
    private val score = HashMap<String, Float>()
    private var maxLen = 1

    init {
        val b = bpeModel.readBytes()
        var i = 0
        while (i < b.size) {
            val (key, i2) = varint(b, i); i = i2
            val field = (key shr 3).toInt()
            val type = (key and 7).toInt()
            when (type) {
                0 -> { i = varint(b, i).second }
                1 -> i += 8
                5 -> i += 4
                2 -> {
                    val (len, i3) = varint(b, i); i = i3
                    if (field == 1) parsePiece(b, i, i + len.toInt())
                    i += len.toInt()
                }
                else -> break
            }
        }
    }

    private fun parsePiece(b: ByteArray, start: Int, end: Int) {
        var i = start
        var piece: String? = null
        var sc = 0f
        var ptype = 1L
        while (i < end) {
            val (key, i2) = varint(b, i); i = i2
            val field = (key shr 3).toInt()
            when ((key and 7).toInt()) {
                0 -> { val (v, i3) = varint(b, i); i = i3; if (field == 3) ptype = v }
                1 -> i += 8
                5 -> {
                    if (field == 2) {
                        val bits = (b[i].toInt() and 0xff) or ((b[i + 1].toInt() and 0xff) shl 8) or
                            ((b[i + 2].toInt() and 0xff) shl 16) or ((b[i + 3].toInt() and 0xff) shl 24)
                        sc = java.lang.Float.intBitsToFloat(bits)
                    }
                    i += 4
                }
                2 -> {
                    val (len, i3) = varint(b, i); i = i3
                    if (field == 1) piece = String(b, i, len.toInt(), Charsets.UTF_8)
                    i += len.toInt()
                }
                else -> return
            }
        }
        if (piece != null && ptype == 1L) {
            score[piece] = sc
            if (piece.length > maxLen) maxLen = piece.length
        }
    }

    private fun varint(b: ByteArray, start: Int): Pair<Long, Int> {
        var r = 0L
        var s = 0
        var i = start
        while (i < b.size) {
            val c = b[i++].toInt() and 0xff
            r = r or ((c and 0x7f).toLong() shl s)
            s += 7
            if (c < 0x80) break
        }
        return r to i
    }

    /** "hey portal" -> "▁HE Y ▁ PORT AL" (the model's vocabulary is upper case). */
    fun encode(text: String): String {
        val clean = Normalizer.normalize(text.uppercase(), Normalizer.Form.NFD).replace(Regex("\\p{Mn}+"), "")
            .replace(Regex("[^A-Z' ]"), " ")
        val out = ArrayList<String>()
        for (w in clean.split(Regex("\\s+")).filter { it.isNotEmpty() }) {
            val s = "▁$w"
            val n = s.length
            val best = FloatArray(n + 1) { Float.NEGATIVE_INFINITY }
            val back = IntArray(n + 1) { -1 }
            best[0] = 0f
            for (e in 1..n) {
                for (st in maxOf(0, e - maxLen) until e) {
                    if (best[st] == Float.NEGATIVE_INFINITY) continue
                    val p = score[s.substring(st, e)] ?: continue
                    val v = best[st] + p
                    if (v > best[e]) { best[e] = v; back[e] = st }
                }
                if (back[e] < 0 && best[e - 1] != Float.NEGATIVE_INFINITY) { // unknown char
                    best[e] = best[e - 1] - 100f; back[e] = e - 1
                }
            }
            val seg = ArrayList<String>()
            var e = n
            while (e > 0) { val st = back[e]; seg.add(s.substring(st, e)); e = st }
            out.addAll(seg.reversed())
        }
        return out.joinToString(" ")
    }
}
