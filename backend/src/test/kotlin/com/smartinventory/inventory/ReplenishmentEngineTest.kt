package com.smartinventory.inventory

import com.smartinventory.inventory.ReplenishmentEngine.DayStatus
import org.junit.jupiter.api.Test
import java.math.BigDecimal
import java.math.RoundingMode
import java.time.LocalDate
import java.time.OffsetDateTime
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Engine gợi ý nhập: BA mục 4. Ngày tính theo vị trí trong cửa sổ W = 28 (back = 1 là hôm qua). */
class ReplenishmentEngineTest {
    private val today = LocalDate.of(2026, 12, 12)

    private fun day(back: Int) = today.minusDays(back.toLong())

    private fun params(
        min: Long = 0, lead: Int? = 2, review: Int = 7, safety: Int = 2, shelf: Int? = 30,
        manual: String? = null, pack: Long? = null, moq: Long? = null,
    ) = ReplenishmentEngine.Params(min, lead, review, safety, shelf, manual?.let { BigDecimal(it) }, pack, moq)

    private fun lot(id: Long, qty: Long, expiresIn: Int?) =
        ReplenishmentEngine.Lot(id, "L$id", expiresIn?.let { today.plusDays(it.toLong()) }, OffsetDateTime.parse("2026-01-01T00:00:00Z").plusDays(id), qty)

    private fun entry(back: Int, delta: Long, lotId: Long = 1, expiresIn: Int? = null) =
        ReplenishmentEngine.Entry(lotId, expiresIn?.let { today.plusDays(it.toLong()) }, day(back), delta)

    private fun opening(qty: Long, lotId: Long = 1, expiresIn: Int? = null) =
        ReplenishmentEngine.Opening(lotId, expiresIn?.let { today.plusDays(it.toLong()) }, qty)

    private fun compute(
        params: ReplenishmentEngine.Params = params(), lots: List<ReplenishmentEngine.Lot> = emptyList(),
        opening: List<ReplenishmentEngine.Opening> = emptyList(), entries: List<ReplenishmentEngine.Entry> = emptyList(),
        first: LocalDate? = day(100), consumption: Map<LocalDate, Long> = emptyMap(),
        shortage: Long = 0, onOrder: Long = 0, overdue: Boolean = false,
    ) = ReplenishmentEngine.compute(
        ReplenishmentEngine.Input(today, 28, params, lots, opening, entries, first, consumption, shortage, onOrder, overdue),
    )

    /** [days] ngày gần nhất (tính từ lần nhập đầu), mỗi ngày xuất [perDay], tồn còn dư. */
    private fun steady(days: Int, perDay: Long, params: ReplenishmentEngine.Params = params(), lots: List<ReplenishmentEngine.Lot> = emptyList()) =
        compute(
            params, lots, listOf(opening(1_000_000)),
            (days downTo 1).map { entry(it, -perDay) }, day(days), (1..days).associate { day(it) to perDay },
        )

    private fun num(v: BigDecimal?) = v!!.setScale(3, RoundingMode.HALF_UP).toPlainString()

    @Test
    fun `BA example 4_5 - fresh milk`() {
        // C = 48000, D = 24 -> d = 2000; bốn ngày đầu cửa sổ là trước lần nhập đầu tiên.
        val r = steady(24, 2000, params(pack = 12000), listOf(lot(1, 3000, 0), lot(2, 5000, 19)))
        assertEquals(24, r.validDays)
        assertEquals(48000, r.consumedQty)
        assertEquals("2000.000", num(r.dailyUsage))
        assertEquals("7000.000", num(r.usableQty))
        assertEquals(listOf("2000.000", "5000.000"), r.lots.map { num(it.usedQty) })
        assertEquals(listOf("1000.000", "0.000"), r.lots.map { num(it.wasteRiskQty) })
        assertEquals("4000.000", num(r.safetyStock))
        assertEquals("8000.000", num(r.reorderPoint))
        assertEquals("7000.000", num(r.inventoryPosition))
        assertTrue(r.needsOrder)
        assertEquals("15000.000", num(r.rawOrderQty))
        assertEquals(24000L, r.suggestedQty)
        assertEquals("57000.000", num(r.maxOrderQty))
        assertEquals("3.500", num(r.daysOfCover))
        assertEquals(listOf("EXPIRY_RISK"), r.warnings)
    }

    @Test
    fun `usable quantity U is not availableQty`() {
        val r = steady(24, 100, lots = listOf(lot(1, 5000, 1), lot(2, 40, -1), lot(3, 70, null)))
        assertEquals(5070, r.availableQty) // trừ lô đã hết hạn
        assertEquals("270.000", num(r.usableQty)) // 100 x 2 ngày + lô không hạn
        assertEquals("4800.000", num(r.lots.first().wasteRiskQty))
    }

    @Test
    fun `D = 0 has no usage, only the U less than or equal to M warning`() {
        val r = compute(params(min = 10), first = null)
        assertEquals(0, r.validDays)
        assertNull(r.dailyUsage)
        assertEquals("NONE", r.usageSource)
        assertNull(r.reorderPoint)
        assertNull(r.suggestedQty)
        assertTrue(r.needsOrder)
        assertEquals(listOf("NO_USAGE_DATA", "BELOW_MIN"), r.warnings)
        assertTrue(r.days.all { it.status == DayStatus.BEFORE_FIRST_RECEIPT })
        assertEquals(false, compute(params(min = 0), first = null).needsOrder)
    }

    @Test
    fun `D = 6 uses the manual estimate or nothing`() {
        val manual = steady(6, 100, params(manual = "50"))
        assertEquals(6, manual.validDays)
        assertEquals("MANUAL", manual.usageSource)
        assertEquals("50.000", num(manual.dailyUsage))
        assertTrue("MANUAL_USAGE" in manual.warnings)
        assertNull(steady(6, 100).dailyUsage)
    }

    @Test
    fun `D = 7 and 13 are low confidence, D = 14 is normal`() {
        for ((days, confidence) in listOf(7 to "LOW", 13 to "LOW", 14 to "NORMAL")) {
            val r = steady(days, 100, params(manual = "1"))
            assertEquals(days, r.validDays)
            assertEquals("HISTORY", r.usageSource)
            assertEquals(confidence, r.confidence, "D=$days")
            assertEquals("100.000", num(r.dailyUsage))
        }
    }

    @Test
    fun `a day with stock and no issue counts as zero, a day without stock is excluded`() {
        // Có 100 từ đầu; ngày 20 xuất hết (100), trống ngày 19..11, nhập lại ngày 10.
        val r = compute(
            opening = listOf(opening(100)),
            entries = listOf(entry(20, -100), entry(10, 500)),
            consumption = mapOf(day(20) to 100L),
        )
        val status = r.days.associate { it.date to it.status }
        assertEquals(DayStatus.COUNTED, status[day(25)])
        assertEquals(DayStatus.NO_STOCK, status[day(15)])
        assertEquals(DayStatus.COUNTED, status[day(10)])
        assertEquals(9, r.days.count { it.status == DayStatus.NO_STOCK })
        // 8 + 10 ngày có hàng không xuất = 0; ngày cạn có xuất 100 >= d_tạm = 0 nên được giữ.
        assertEquals(DayStatus.DEPLETED_COUNTED, status[day(20)])
        assertEquals(19, r.validDays)
        assertEquals(100, r.consumedQty)
    }

    @Test
    fun `a depleted day is kept only when it issued at least the average of the normal days`() {
        val entries = (10 downTo 3).map { entry(it, -10) } + listOf(entry(2, -5), entry(1, 100), entry(1, -100))
        val r = compute(
            opening = listOf(opening(85)), entries = entries, first = day(10),
            consumption = (3..10).associate { day(it) to 10L } + mapOf(day(2) to 5L, day(1) to 100L),
        )
        assertEquals(DayStatus.DEPLETED_EXCLUDED, r.days.single { it.date == day(2) }.status) // 5 < 10
        assertEquals(DayStatus.DEPLETED_COUNTED, r.days.single { it.date == day(1) }.status) // 100 >= 10
        assertEquals(9, r.validDays)
        assertEquals(180, r.consumedQty) // C chỉ gồm các ngày được tính trong D
    }

    @Test
    fun `negative reconstructed history counts as zero without resetting the running total`() {
        // Tổng chạy: -50 ở đầu cửa sổ; +30 (ngày 20) vẫn -20; +40 (ngày 10) thành 20.
        val r = compute(opening = listOf(opening(-50)), entries = listOf(entry(20, 30), entry(10, 40)))
        val status = r.days.associate { it.date to it.status }
        assertEquals(DayStatus.NO_STOCK, status[day(15)]) // nếu reset về 0 thì ngày này sẽ có 30
        assertEquals(DayStatus.COUNTED, status[day(9)])
        assertEquals(10, r.validDays)
        assertEquals(19, r.negativeHistoryDays) // ngày 28..10
        assertEquals("NEGATIVE_HISTORY", r.warnings.first())
    }

    @Test
    fun `a negative lot does not cancel the stock of another lot`() {
        val r = compute(opening = listOf(opening(-30, 1), opening(20, 2)))
        assertEquals(28, r.validDays)
        assertEquals(28, r.negativeHistoryDays)
    }

    @Test
    fun `a lot is available on its expiry day and not after`() {
        // Lô hết hạn đúng ngày cách hôm nay 5 ngày (expiresIn = -5).
        val r = compute(opening = listOf(opening(100, expiresIn = -5)))
        val status = r.days.associate { it.date to it.status }
        assertEquals(DayStatus.COUNTED, status[day(5)])
        assertEquals(DayStatus.NO_STOCK, status[day(4)])
    }

    @Test
    fun `order quantity respects pack and minimum order, and stays zero when nothing is needed`() {
        fun q(raw: String, pack: Long?, moq: Long?) = ReplenishmentEngine.roundOrder(BigDecimal(raw), pack, moq)
        assertEquals(24000L, q("15000", 12000, null))
        assertEquals(24000L, q("100", 12000, 13000)) // MOQ không chia hết quy cách: vẫn đúng quy cách
        assertEquals(500L, q("100", null, 500))
        assertEquals(101L, q("100.2", null, null))
        assertEquals(12000L, q("12000", 12000, null))
        val enough = steady(14, 10, params(pack = 12000, moq = 24000), listOf(lot(1, 100_000, null)))
        assertEquals(false, enough.needsOrder)
        assertEquals("0.000", num(enough.rawOrderQty))
        assertEquals(0L, enough.suggestedQty) // Q_thô = 0 không bị nâng lên MOQ
    }

    @Test
    fun `missing lead time gives no quantity, missing shelf life drops Q max, zero lead time is valid`() {
        val noLead = steady(14, 100, params(lead = null))
        assertNull(noLead.reorderPoint)
        assertNull(noLead.suggestedQty)
        assertTrue("LEAD_TIME_MISSING" in noLead.warnings)
        val noShelf = steady(14, 100, params(shelf = null))
        assertNull(noShelf.maxOrderQty)
        assertTrue("SHELF_LIFE_MISSING" in noShelf.warnings)
        assertEquals("200.000", num(steady(14, 100, params(lead = 0)).reorderPoint))
    }

    @Test
    fun `a quantity above Q max is flagged but not cut`() {
        val r = steady(14, 100, params(shelf = 1, pack = 100_000), emptyList())
        assertEquals(100_000L, r.suggestedQty)
        assertTrue("EXCEEDS_SHELF_LIFE_LIMIT" in r.warnings)
    }

    @Test
    fun `no consumption only tops up to M`() {
        val r = compute(params(min = 50), lots = listOf(lot(1, 20, null)), opening = listOf(opening(20)))
        assertEquals("0.000", num(r.dailyUsage))
        assertNull(r.daysOfCover)
        assertEquals(30L, r.suggestedQty)
        assertTrue("NO_CONSUMPTION" in r.warnings)
    }

    @Test
    fun `open orders count into the inventory position and overdue ones are flagged`() {
        val r = compute(
            params(min = 0), listOf(lot(1, 100, null)), listOf(opening(1_000_000)),
            (14 downTo 1).map { entry(it, -100) }, day(14), (1..14).associate { day(it) to 100L }, onOrder = 1000, overdue = true,
        )
        assertEquals("1100.000", num(r.inventoryPosition))
        assertEquals(false, r.needsOrder)
        assertTrue("ORDER_OVERDUE" in r.warnings)
    }

    @Test
    fun `shortage ratio is shortage over shortage plus issued, null when both are zero`() {
        assertNull(compute().shortageRatio)
        val r = compute(consumption = mapOf(day(1) to 300L), shortage = 100, opening = listOf(opening(1000)))
        assertEquals("0.2500", r.shortageRatio!!.setScale(4, RoundingMode.HALF_UP).toPlainString())
    }

    @Test
    fun `repeating decimals do not push the order up by one pack`() {
        // d = 1000/3 không hữu hạn; d x (L + R) + SS phải ra đúng bội số của quy cách.
        val issues = (1..9).associate { day(it) to if (it <= 3) 1000L else 0L }
        val r = compute(
            params(lead = 2, review = 7, safety = 0, pack = 1000), opening = listOf(opening(3001)),
            entries = listOf(entry(3, -1000), entry(2, -1000), entry(1, -1000)), first = day(9), consumption = issues,
        )
        assertEquals(9, r.validDays)
        assertEquals(3000L, r.suggestedQty)
    }
}
