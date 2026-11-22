package app.portalhome.voice

import java.text.Normalizer

/**
 * Fuzzy wake-phrase detection on streaming ASR text (used for French, where no KWS model exists).
 * Word-window match with character edit distance, accent/case/punctuation-insensitive.
 */
class WakeMatcher(phrases: List<String>) {
    private val targets = phrases.map { norm(it) }.filter { it.isNotBlank() }.distinct()
    private val maxWords = (targets.maxOfOrNull { it.split(' ').size } ?: 2) + 1

    data class Match(val endWord: Int, val remainder: String)

    /** Returns the match (index of the first word after the phrase + raw remainder) or null. */
    fun find(raw: String): Match? {
        if (targets.isEmpty()) return null
        val words = raw.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
        val normWords = words.map { norm(it) }
        for (i in normWords.indices) {
            if (normWords[i].isEmpty()) continue
            for (k in 1..maxWords) {
                if (i + k > normWords.size) break
                val window = normWords.subList(i, i + k).filter { it.isNotEmpty() }.joinToString(" ")
                for (t in targets) {
                    val tol = maxOf(1, Math.round(t.length * 0.2f))
                    if (Math.abs(window.length - t.length) > tol) continue
                    if (lev(window, t) <= tol) {
                        val rest = words.subList(i + k, words.size).joinToString(" ").trim().trimStart(',', '.', '!', '?', ' ')
                        return Match(i + k, rest)
                    }
                }
            }
        }
        return null
    }

    companion object {
        fun norm(s: String): String =
            Normalizer.normalize(s.lowercase(), Normalizer.Form.NFD).replace(Regex("\\p{Mn}+"), "")
                .replace(Regex("[^a-z ]"), " ").replace(Regex("\\s+"), " ").trim()

        fun lev(a: String, b: String): Int {
            val dp = IntArray(b.length + 1) { it }
            for (i in 1..a.length) {
                var prev = dp[0]
                dp[0] = i
                for (j in 1..b.length) {
                    val tmp = dp[j]
                    dp[j] = minOf(dp[j] + 1, dp[j - 1] + 1, prev + if (a[i - 1] == b[j - 1]) 0 else 1)
                    prev = tmp
                }
            }
            return dp[b.length]
        }

        /** "BONJOUR PORTAIL APPELLE MARIE" -> "Bonjour portail appelle marie" (some models emit all caps). */
        fun tidy(s: String): String {
            val t = s.trim()
            if (t.isEmpty()) return t
            val letters = t.filter { it.isLetter() }
            val caps = letters.isNotEmpty() && letters.all { it.isUpperCase() }
            val base = if (caps) t.lowercase() else t
            return base.replaceFirstChar { it.uppercase() }
        }
    }
}
