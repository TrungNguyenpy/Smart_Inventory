package com.smartinventory.auth

import com.smartinventory.error.ApiException
import com.smartinventory.error.ApiExceptionHandler
import com.smartinventory.error.FieldViolation
import com.smartinventory.error.RequestIdFilter
import org.junit.jupiter.api.Test
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.mock.web.MockHttpServletRequest
import kotlin.test.assertEquals
import kotlin.test.assertNotNull

class ApiExceptionTest {
    private val handler = ApiExceptionHandler()
    private val request = MockHttpServletRequest("POST", "/api/auth/login").also { it.setAttribute(RequestIdFilter.ATTRIBUTE, "req-12345678") }

    @Test
    fun `api exception becomes problem json with code requestId headers and errors`() {
        val ex = ApiException(
            HttpStatus.TOO_MANY_REQUESTS, "LOGIN_THROTTLED", "Thử quá nhiều lần", "Thử lại sau 60 giây.",
            listOf(FieldViolation("username", "không hợp lệ")), mapOf("Retry-After" to "60"),
        )
        val r = handler.handleApi(ex, request)
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, r.statusCode)
        assertEquals(MediaType.APPLICATION_PROBLEM_JSON, r.headers.contentType)
        assertEquals("60", r.headers.getFirst("Retry-After"))
        val pd = assertNotNull(r.body)
        assertEquals("LOGIN_THROTTLED", pd.properties?.get("code"))
        assertEquals("req-12345678", pd.properties?.get("requestId"))
        assertEquals("urn:smartinventory:problem:login-throttled", pd.type.toString())
        assertNotNull(pd.properties?.get("errors"))
    }

    @Test
    fun `status 422 maps to VALIDATION_FAILED`() {
        assertEquals("VALIDATION_FAILED", ApiExceptionHandler.codeFor(422))
        val r = handler.handleApi(ApiException(HttpStatus.UNPROCESSABLE_CONTENT, "VALIDATION_FAILED", "t", "d"), request)
        assertEquals(422, r.statusCode.value())
    }
}
