package com.smartinventory.error

import org.junit.jupiter.api.Test
import org.springframework.http.HttpStatus
import java.sql.SQLException
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertFalse

class SqlErrorMapperTest {
    private fun map(state: String, message: String = "thông báo") = SqlErrorMapper.map(SQLException(message, state))

    @Test
    fun `SI001 SI005 SI409 map to 409`() {
        listOf("SI001", "SI005", "SI409").forEach { assertEquals(HttpStatus.CONFLICT, map(it)?.status, it) }
    }

    @Test
    fun `SI002 maps to 403`() = assertEquals(HttpStatus.FORBIDDEN, map("SI002")?.status)

    @Test
    fun `SI003 and SI004 map to 422`() {
        listOf("SI003", "SI004").forEach { assertEquals(HttpStatus.UNPROCESSABLE_CONTENT, map(it)?.status, it) }
    }

    @Test
    fun `23514 on balance constraint maps to 409 insufficient stock`() {
        val e = map("23514", "new row for relation \"stock_balances\" violates check constraint \"ck_balance_non_negative\"")
        assertNotNull(e)
        assertEquals(HttpStatus.CONFLICT, e.status)
        assertEquals("INSUFFICIENT_STOCK", e.code)
    }

    @Test
    fun `23514 on another constraint maps to 422`() {
        val e = map("23514", "new row for relation \"skus\" violates check constraint \"skus_min_stock_check\"")
        assertNotNull(e)
        assertEquals(HttpStatus.UNPROCESSABLE_CONTENT, e.status)
    }

    @Test
    fun `23505 maps to 409`() = assertEquals(HttpStatus.CONFLICT, map("23505")?.status)

    @Test
    fun `constraint errors do not leak database detail`() {
        val e = map("23505", "duplicate key value violates unique constraint \"skus_code_key\" Detail: Key (code)=(SECRET)")
        assertNotNull(e)
        assertFalse(e.detail.contains("skus_code_key"))
        assertFalse(e.detail.contains("SECRET"))
    }

    @Test
    fun `business message is the first line only`() {
        val e = map("SI001", "Chỉ đếm trên phiếu DRAFT\nWhere: PL/pgSQL function post_document line 5")
        assertNotNull(e)
        assertEquals("Chỉ đếm trên phiếu DRAFT", e.detail)
    }

    @Test
    fun `finds SQLException inside nested causes`() {
        val wrapped = RuntimeException("outer", IllegalStateException("middle", SQLException("x", "SI002")))
        assertEquals(HttpStatus.FORBIDDEN, SqlErrorMapper.map(wrapped)?.status)
    }

    @Test
    fun `finds SQLException in nextException chain`() {
        val first = SQLException("batch", null as String?)
        first.nextException = SQLException("real", "SI004")
        assertEquals(HttpStatus.UNPROCESSABLE_CONTENT, SqlErrorMapper.map(first)?.status)
    }

    @Test
    fun `unknown SQLSTATE and deadlock are not mapped`() {
        assertNull(map("42P01"))
        assertNull(map("40P01"))
        assertNull(SqlErrorMapper.map(RuntimeException("no sql")))
    }

    @Test
    fun `cyclic cause chain terminates`() {
        val a = RuntimeException("a")
        val b = RuntimeException("b", a)
        a.initCause(b)
        assertNull(SqlErrorMapper.map(a))
    }

    @Test
    fun `22003 numeric out of range maps to 422 without database detail`() {
        val e = map("22003", "bigint out of range Detail: SECRET")
        assertNotNull(e)
        assertEquals(HttpStatus.UNPROCESSABLE_CONTENT, e.status)
        assertEquals("VALUE_OUT_OF_RANGE", e.code)
        assertFalse(e.detail.contains("SECRET"))
    }
}
