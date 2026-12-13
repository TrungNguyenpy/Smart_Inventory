package com.smartinventory.audit

import com.smartinventory.error.ApiException
import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

/** Bộ lọc của `GET /api/audit-logs` (3.5.4a). Không cần Docker. */
class AuditLogParserTest {
    private fun parse(
        from: String? = null, to: String? = null, actorId: String? = null, action: String? = null,
        entityType: String? = null, entityId: String? = null, page: String? = null, size: String? = null,
    ) = AuditLogParser.parse(from, to, actorId, action, entityType, entityId, page, size)

    private fun fields(block: () -> Unit): List<String> {
        val e = assertFailsWith<ApiException> { block() }
        assertEquals("VALIDATION_FAILED", e.code)
        return e.violations.map { it.field }
    }

    @Test
    fun `no parameter means no filter and the first page of twenty`() {
        val q = parse()
        assertNull(q.from)
        assertNull(q.toExclusive)
        assertNull(q.action)
        assertEquals(0, q.page)
        assertEquals(20, q.size)
    }

    @Test
    fun `dates are whole Vietnam days and both ends are included`() {
        val q = parse(from = "2026-12-01", to = "2026-12-01")
        assertEquals("2026-12-01T00:00+07:00", q.from.toString())
        assertEquals("2026-12-02T00:00+07:00", q.toExclusive.toString())
    }

    @Test
    fun `text filters keep their case`() {
        val q = parse(action = " POST ", entityType = "document")
        assertEquals("POST", q.action)
        assertEquals("document", q.entityType)
    }

    @Test
    fun `every bad value is reported with its field`() {
        assertEquals(
            listOf("from", "to", "actorId", "action", "entityType", "entityId", "size"),
            fields { parse("01/12/2026", "+999999999-01-01", "0", "  ", "x".repeat(51), "abc", size = "101") },
        )
        assertEquals(listOf("from"), fields { parse(from = "2026-12-02", to = "2026-12-01") })
        assertEquals(listOf("page"), fields { parse(page = "-1") })
        assertEquals(listOf("action"), fields { parse(action = "A\u0000B") })
    }
}
