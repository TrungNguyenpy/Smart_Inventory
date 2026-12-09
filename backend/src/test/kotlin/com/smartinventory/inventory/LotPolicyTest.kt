package com.smartinventory.inventory

import com.smartinventory.user.Role
import org.junit.jupiter.api.Test
import java.math.BigDecimal
import java.time.LocalDate
import kotlin.test.assertEquals
import kotlin.test.assertNull

class LotPolicyTest {
    private val d1 = LocalDate.of(2027, 1, 1)
    private val d2 = LocalDate.of(2027, 2, 1)
    private fun lot(exp: LocalDate? = d1, cost: String? = "10") = ExistingLot(1, exp, cost?.let { BigDecimal(it) })
    private fun spec(exp: LocalDate? = d1, cost: String? = null) = LotSpec(exp, cost?.let { BigDecimal(it) })

    @Test
    fun `reuse without cost is allowed and never changes the lot`() {
        assertNull(LotPolicy.checkExisting(lot(), spec(), Role.MANAGER))
        assertNull(LotPolicy.checkExisting(lot(cost = null), spec(), Role.STAFF))
    }

    @Test
    fun `different expiry is always a conflict, even when both null mismatch`() {
        assertEquals(LotConflict.EXPIRY_MISMATCH, LotPolicy.checkExisting(lot(), spec(d2), Role.OWNER))
        assertEquals(LotConflict.EXPIRY_MISMATCH, LotPolicy.checkExisting(lot(exp = null), spec(d1), Role.OWNER))
        assertNull(LotPolicy.checkExisting(lot(exp = null), spec(exp = null), Role.OWNER))
    }

    @Test
    fun `cost must match numerically and cannot fill a missing cost`() {
        assertNull(LotPolicy.checkExisting(lot(cost = "10"), spec(cost = "10.000"), Role.MANAGER))
        assertEquals(LotConflict.COST_MISMATCH, LotPolicy.checkExisting(lot(cost = "10"), spec(cost = "11"), Role.MANAGER))
        assertEquals(LotConflict.COST_MISMATCH, LotPolicy.checkExisting(lot(cost = null), spec(cost = "11"), Role.OWNER))
    }

    @Test
    fun `staff sending any cost on an existing lot is rejected regardless of value`() {
        assertEquals(LotConflict.COST_NOT_ALLOWED, LotPolicy.checkExisting(lot(cost = "10"), spec(cost = "10"), Role.STAFF))
        assertEquals(LotConflict.COST_NOT_ALLOWED, LotPolicy.checkExisting(lot(cost = "10"), spec(cost = "99"), Role.STAFF))
    }

    @Test
    fun `lines of the same new lot in one document must describe it identically`() {
        assertNull(LotPolicy.checkWithinDocument(spec(cost = "5"), spec(cost = "5.0")))
        assertNull(LotPolicy.checkWithinDocument(spec(), spec()))
        assertEquals(LotConflict.WITHIN_DOCUMENT_MISMATCH, LotPolicy.checkWithinDocument(spec(), spec(d2)))
        assertEquals(LotConflict.WITHIN_DOCUMENT_MISMATCH, LotPolicy.checkWithinDocument(spec(cost = "5"), spec(cost = "6")))
        assertEquals(LotConflict.WITHIN_DOCUMENT_MISMATCH, LotPolicy.checkWithinDocument(spec(cost = "5"), spec()))
    }
}
