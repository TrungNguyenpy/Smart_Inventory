package com.smartinventory.audit

import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class MiniJsonTest {
    @Test
    fun `writes scalars maps and lists`() {
        assertEquals("{}", MiniJson.write(emptyMap<String, Any?>()))
        assertEquals("""{"a":"x","b":1,"c":true,"d":null,"e":[1,"y"],"f":{"g":2.5}}""",
            MiniJson.write(linkedMapOf("a" to "x", "b" to 1, "c" to true, "d" to null, "e" to listOf(1, "y"), "f" to mapOf("g" to 2.5))))
    }

    @Test
    fun `escapes quotes backslashes and control characters`() {
        assertEquals("""{"k":"a\"b\\c\nd"}""", MiniJson.write(mapOf("k" to "a\"b\\c\nd")))
    }

    @Test
    fun `rejects unsupported types and non-finite numbers`() {
        assertFailsWith<IllegalArgumentException> { MiniJson.write(mapOf("k" to Any())) }
        assertFailsWith<IllegalArgumentException> { MiniJson.write(mapOf("k" to Double.NaN)) }
    }
}
