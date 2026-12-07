package com.smartinventory.error

import jakarta.servlet.FilterChain
import org.junit.jupiter.api.Test
import org.slf4j.MDC
import org.springframework.mock.web.MockHttpServletRequest
import org.springframework.mock.web.MockHttpServletResponse
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class RequestIdFilterTest {
    private val filter = RequestIdFilter()

    private fun run(inbound: String?): Triple<String?, MockHttpServletRequest, MockHttpServletResponse> {
        val req = MockHttpServletRequest("GET", "/x")
        if (inbound != null) req.addHeader(RequestIdFilter.HEADER, inbound)
        val res = MockHttpServletResponse()
        var seen: String? = null
        filter.doFilter(req, res, FilterChain { _, _ -> seen = MDC.get(RequestIdFilter.MDC_KEY) })
        return Triple(seen, req, res)
    }

    @Test
    fun `generates a UUID when absent and uses it everywhere`() {
        val (seen, req, res) = run(null)
        val id = res.getHeader(RequestIdFilter.HEADER)
        assertTrue(Regex("^[0-9a-f-]{36}$").matches(id!!))
        assertEquals(id, seen)
        assertEquals(id, RequestIdFilter.of(req))
    }

    @Test
    fun `keeps a valid inbound id`() {
        val (seen, req, res) = run("client-id_1234.AB")
        assertEquals("client-id_1234.AB", res.getHeader(RequestIdFilter.HEADER))
        assertEquals("client-id_1234.AB", seen)
        assertEquals("client-id_1234.AB", RequestIdFilter.of(req))
    }

    @Test
    fun `replaces invalid inbound ids (too short, too long, bad characters)`() {
        listOf("short", "a".repeat(65), "has space 12345", "line\r\nbreak-12345", "x\u0000yyyyyyyy").forEach {
            val (_, _, res) = run(it)
            assertNotEquals(it, res.getHeader(RequestIdFilter.HEADER), it)
        }
    }

    @Test
    fun `clears MDC after the request even when the chain throws`() {
        val req = MockHttpServletRequest("GET", "/x")
        try {
            filter.doFilter(req, MockHttpServletResponse(), FilterChain { _, _ -> error("boom") })
        } catch (_: IllegalStateException) {
        }
        assertNull(MDC.get(RequestIdFilter.MDC_KEY))
    }

    @Test
    fun `different requests get different generated ids`() {
        assertNotEquals(run(null).third.getHeader(RequestIdFilter.HEADER), run(null).third.getHeader(RequestIdFilter.HEADER))
    }
}
