package com.smartinventory.inventory

import com.smartinventory.support.SharedCluster
import org.junit.jupiter.api.Test
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.jdbc.datasource.SingleConnectionDataSource
import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.util.Random
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * Đối chiếu câu SQL window ([LotAvailability.CAPS_SQL]) với bản tham chiếu thuần Kotlin ([HistoricalStock.cap]) trên dữ liệu ngẫu nhiên.
 * Dùng bảng TẠM `stock_movements` (che bảng thật trong phiên này) nên không cần qua `post_document` và không động vào dữ liệu thật.
 */
class LotAvailabilitySqlIT {
    private val base = Instant.parse("2026-12-10T10:00:00Z")

    @Test
    fun `sql and the kotlin reference agree on random histories`() {
        SharedCluster.cluster.admin().use { conn ->
            conn.createStatement().use {
                it.execute(
                    "CREATE TEMP TABLE stock_movements (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, lot_id bigint, sku_id bigint, location_id bigint, " +
                        "occurred_at timestamptz, qty_delta bigint)",
                )
            }
            val ds = SingleConnectionDataSource(conn, true)
            val jdbc = JdbcClient.create(ds)
            val rnd = Random(20261210L)
            var lotsChecked = 0
            repeat(120) { trial ->
                jdbc.sql("TRUNCATE stock_movements").update()
                val perLot = HashMap<Long, MutableList<Movement>>()
                val rows = ArrayList<Triple<Long, Long, Long>>()
                for (lot in 1L..3L) {
                    var running = 0L
                    val times = (0 until 1 + rnd.nextInt(7)).map { rnd.nextInt(9) - 4L }.sorted()
                    for (m in times) {
                        val d = if (running == 0L || rnd.nextBoolean()) (1 + rnd.nextInt(40)).toLong() else -(1 + rnd.nextInt(running.toInt())).toLong()
                        running += d
                        rows.add(Triple(lot, m, d))
                    }
                }
                rows.shuffle(rnd) // id khong theo thu tu thoi gian: phan biet duoc (occurred_at, id)
                for ((lot, minute, d) in rows) {
                    val at = OffsetDateTime.ofInstant(base.plusSeconds(minute * 60), ZoneOffset.UTC)
                    jdbc.sql("INSERT INTO stock_movements(lot_id, sku_id, location_id, occurred_at, qty_delta) VALUES (:l, 1, 1, :t, :d)")
                        .param("l", lot).param("t", at).param("d", d).update()
                }
                jdbc.sql("SELECT lot_id, id, occurred_at, qty_delta FROM stock_movements").query { rs, _ ->
                    perLot.getOrPut(rs.getLong("lot_id")) { ArrayList() }.add(Movement(rs.getObject("occurred_at", OffsetDateTime::class.java).toInstant(), rs.getLong("id"), rs.getLong("qty_delta")))
                }.list()
                val sql = jdbc.sql(LotAvailability.CAPS_SQL).param("skus", listOf(1L)).param("loc", 1L).param("t", OffsetDateTime.ofInstant(base, ZoneOffset.UTC))
                    .query { rs, _ -> Triple(rs.getLong("lot_id"), rs.getLong("cap"), rs.getLong("cur")) }.list().associateBy { it.first }
                for ((lot, ms) in perLot) {
                    val got = sql.getValue(lot)
                    assertEquals(HistoricalStock.cap(ms, base), got.second, "trial=$trial lot=$lot cap")
                    assertEquals(HistoricalStock.current(ms), got.third, "trial=$trial lot=$lot current")
                    lotsChecked++
                }
            }
            assertTrue(lotsChecked >= 120, "lotsChecked=$lotsChecked")
        }
    }
}
