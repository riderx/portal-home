package app.portalhome.voice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import java.io.File

class VoiceTextTest {
    private fun res(name: String) = File(javaClass.classLoader!!.getResource(name)!!.toURI())

    @Test
    fun tokenizerMatchesSherpaKeywords() {
        val tok = SpmTokenizer(res("bpe.model"))
        val raw = res("keywords_raw.txt").readLines().filter { it.isNotBlank() }
        val expected = res("keywords.txt").readLines().filter { it.isNotBlank() }
        raw.zip(expected).forEach { (r, e) -> assertEquals(r, e.trim(), tok.encode(r)) }
        assertEquals("▁HE Y ▁ PORT AL", tok.encode("hey portal"))
    }

    private val fr = WakeMatcher(listOf("bonjour portail", "bonjour portal", "bon jour portail"))

    @Test
    fun frenchWakePhrase() {
        // outputs seen from the French streaming models on synthetic speech
        assertEquals("", fr.find("BONJOUR PORTAIL")!!.remainder)
        assertEquals("APPELLE MARIE", fr.find("BONJOUR PORTAIL APPELLE MARIE")!!.remainder)
        assertEquals("appelle Marie.", fr.find("Bonjour portail, appelle Marie.")!!.remainder)
        assertNotNull(fr.find("bonjour portaille quelle heure"))
        assertNotNull(fr.find("et bonjour portal"))
    }

    @Test
    fun frenchNegatives() {
        assertNull(fr.find("BONJOUR COMMENT ÇA VA AUJOURD'HUI"))
        assertNull(fr.find("LE PORTAIL DU JARDIN EST OUVERT"))
        assertNull(fr.find("FAIT BEAU CE MATIN JE VAIS PROMENER LE CHIEN"))
        assertNull(fr.find("bonjour pour toi"))
        assertNull(fr.find(""))
    }

    @Test
    fun tidy() {
        assertEquals("Appelle marie", WakeMatcher.tidy("APPELLE MARIE"))
        assertEquals("Quel temps fait-il ?", WakeMatcher.tidy("quel temps fait-il ?"))
    }
}
