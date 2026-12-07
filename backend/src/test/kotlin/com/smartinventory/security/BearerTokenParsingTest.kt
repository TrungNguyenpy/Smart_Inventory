package com.smartinventory.security

import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class BearerTokenParsingTest {
    @Test
    fun `parses bearer header case-insensitively`() {
        assertEquals("abc.def.ghi", BearerAuthenticationFilter.bearerToken("Bearer abc.def.ghi"))
        assertEquals("abc", BearerAuthenticationFilter.bearerToken("bearer abc"))
        assertEquals("abc", BearerAuthenticationFilter.bearerToken("BEARER   abc  "))
    }

    @Test
    fun `rejects other schemes and empty values`() {
        assertNull(BearerAuthenticationFilter.bearerToken(null))
        assertNull(BearerAuthenticationFilter.bearerToken(""))
        assertNull(BearerAuthenticationFilter.bearerToken("Bearer"))
        assertNull(BearerAuthenticationFilter.bearerToken("Bearer "))
        assertNull(BearerAuthenticationFilter.bearerToken("Basic dXNlcjpwYXNz"))
        assertNull(BearerAuthenticationFilter.bearerToken("Bearerabc"))
    }
}
