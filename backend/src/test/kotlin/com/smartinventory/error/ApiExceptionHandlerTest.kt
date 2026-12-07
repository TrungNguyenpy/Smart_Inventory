package com.smartinventory.error

import org.junit.jupiter.api.Test
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.mock.web.MockHttpServletRequest
import org.springframework.security.access.AccessDeniedException
import org.springframework.security.authentication.BadCredentialsException
import java.sql.SQLException
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class ApiExceptionHandlerTest {
    private val handler = ApiExceptionHandler()
    private val request = MockHttpServletRequest("POST", "/api/x").also { it.setAttribute(RequestIdFilter.ATTRIBUTE, "req-12345678") }

    @Test
    fun `sql business error becomes RFC 9457 problem with code`() {
        val r = handler.handleOther(RuntimeException("w", SQLException("Chỉ đếm trên phiếu DRAFT", "SI001")), request)
        assertEquals(HttpStatus.CONFLICT, r.statusCode)
        assertEquals(MediaType.APPLICATION_PROBLEM_JSON, r.headers.contentType)
        val pd = assertNotNull(r.body)
        assertEquals(409, pd.status)
        assertEquals("STATE_CONFLICT", pd.properties?.get("code"))
        assertEquals("urn:smartinventory:problem:state-conflict", pd.type.toString())
        assertEquals("/api/x", pd.instance.toString())
        assertEquals("req-12345678", pd.properties?.get("requestId"))
    }

    @Test
    fun `unknown error is 500 without internal details`() {
        val r = handler.handleOther(IllegalStateException("password=secret jdbc:postgresql://db"), request)
        val pd = assertNotNull(r.body)
        assertEquals(500, pd.status)
        assertEquals("INTERNAL_ERROR", pd.properties?.get("code"))
        assertEquals("req-12345678", pd.properties?.get("requestId"))
        assertFalse(pd.toString().contains("secret"))
        assertFalse((pd.detail ?: "").contains("jdbc"))
    }

    @Test
    fun `authentication and access denied map to 401 and 403`() {
        assertEquals(401, assertNotNull(handler.handleAuthentication(BadCredentialsException("x"), request).body).status)
        assertEquals(403, assertNotNull(handler.handleAccessDenied(AccessDeniedException("x"), request).body).status)
    }

    @Test
    fun `problem json writer escapes and keeps the same shape`() {
        assertTrue(ProblemSupport.escape("a\"b\\c\n").contains("\\\""))
        assertEquals("not-found", ProblemSupport.typeUri("NOT_FOUND").toString().removePrefix(ProblemSupport.TYPE_PREFIX))
    }
}
