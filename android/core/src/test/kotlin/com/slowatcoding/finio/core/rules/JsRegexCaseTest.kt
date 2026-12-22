package com.slowatcoding.finio.core.rules

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class JsRegexCaseTest {
    /** The short cuts for ASCII and caseless chars must say what the full tables say, for every char. */
    @Test
    fun shortCutsMatchTheFullTables() {
        for (code in 0..0xFFFF) {
            val c = code.toChar()
            assertEquals("U+%04X".format(code), JsCase.tableEquivalents(c)?.toSet(), JsCase.equivalents(c)?.toSet())
        }
    }

    /** `\\w`, `\\s`, `\\d` and their opposites are not folded, because folding adds nothing to them. */
    @Test
    fun classEscapesMatchTheSameWithAndWithoutTheIFlag() {
        for (escape in listOf("\\d", "\\D", "\\s", "\\S", "\\w", "\\W")) {
            val plain = JsRegex.compile("^$escape$")
            val folded = JsRegex.compile("^$escape$", "i")
            for (code in 0..0xFFFF) {
                val s = code.toChar().toString()
                // A set is closed when every char in it brings its other cases along.
                val expected = plain.test(s) || JsCase.tableEquivalents(s[0]).orEmptyChars().any { plain.test(it.toString()) }
                assertEquals("$escape U+%04X".format(code), expected, folded.test(s))
            }
        }
    }

    @Test
    fun foldsNonAsciiLetters() {
        assertTrue(JsRegex.compile("^\u00e9t\u00e9$", "i").test("\u00c9T\u00c9"))
        assertFalse(JsRegex.compile("^k$", "i").test("\u212a"))
    }

    private fun CharArray?.orEmptyChars(): CharArray = this ?: CharArray(0)
}
