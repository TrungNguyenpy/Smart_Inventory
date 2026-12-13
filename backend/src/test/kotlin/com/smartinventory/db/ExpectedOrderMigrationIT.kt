package com.smartinventory.db

import com.smartinventory.support.OWNER_ROLE
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.exec
import com.smartinventory.support.query
import com.smartinventory.support.scalarLong
import com.smartinventory.support.sqlStateOf
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.Test
import java.sql.Connection
import java.util.UUID
import kotlin.test.assertEquals

/** V4 trên database mới và trên database V3 đã có đơn đặt: dữ liệu cũ, ràng buộc, quyền của smartinv_app. */
class ExpectedOrderMigrationIT {
    private val cluster get() = SharedCluster.cluster

    private fun migrateToV3(db: String) {
        val f = Flyway.configure()
            .dataSource(cluster.url(db), OWNER_ROLE, cluster.ownerPassword)
            .locations("classpath:db/migration").target("3").cleanDisabled(true).load()
        assertEquals(3, f.migrate().migrationsExecuted)
    }

    /** Người dùng và SKU tối thiểu; trả (userId, skuId). */
    private fun seed(c: Connection): Pair<Long, Long> {
        c.exec("INSERT INTO app_users(username, password_hash, full_name, role) VALUES ('mig', 'x', 'Mig', 'MANAGER')")
        c.exec("INSERT INTO skus(code, name, base_unit, track_expiry) VALUES ('MIG1', 'Mig', 'ml', false)")
        return c.scalarLong("SELECT id FROM app_users WHERE username = 'mig'") to c.scalarLong("SELECT id FROM skus WHERE code = 'MIG1'")
    }

    private val oldInsert = "INSERT INTO expected_orders(sku_id, ordered_qty, received_qty, expected_date, status, created_by) " +
        "VALUES (?, ?, ?, DATE '2026-01-05', ?, ?)"
    private val newInsert = "INSERT INTO expected_orders(sku_id, ordered_qty, expected_date, created_by, request_id, payload_hash) " +
        "VALUES (?, 10, DATE '2030-01-01', ?, CAST(? AS uuid), ?)"

    private fun rows(c: Connection) = c.query(
        "SELECT sku_id, ordered_qty, received_qty, expected_date::text, status, created_by, created_at::text FROM expected_orders ORDER BY id",
    ) { rs -> (1..7).map { rs.getString(it) } }

    private fun checkConstraintsAndPrivileges(db: String, user: Long, sku: Long) {
        cluster.asApp(db).use { app ->
            val rid = UUID.randomUUID().toString()
            app.exec(newInsert, sku, user, rid, "v1:a")
            assertEquals("23505", sqlStateOf { app.exec(newInsert, sku, user, rid, "v1:a") }, "request_id trùng")
            assertEquals("23514", sqlStateOf { app.exec(newInsert, sku, user, UUID.randomUUID().toString(), null) }, "thiếu hash")
            assertEquals("23514", sqlStateOf { app.exec(newInsert, sku, user, null, "v1:a") }, "thiếu request_id")
            app.exec(oldInsert, sku, 5L, 0L, "OPEN", user) // cả hai NULL vẫn hợp lệ, nhiều dòng NULL không đụng UNIQUE
            app.exec(oldInsert, sku, 6L, 0L, "OPEN", user)
            app.exec("UPDATE expected_orders SET status = 'CLOSED', expected_date = DATE '2030-02-01', received_qty = 1 WHERE request_id = CAST(? AS uuid)", rid)
            assertEquals("42501", sqlStateOf { app.exec("UPDATE expected_orders SET payload_hash = 'v1:b' WHERE request_id = CAST(? AS uuid)", rid) })
            assertEquals("42501", sqlStateOf { app.exec("UPDATE expected_orders SET request_id = NULL, payload_hash = NULL WHERE request_id = CAST(? AS uuid)", rid) })
            assertEquals("42501", sqlStateOf { app.exec("UPDATE expected_orders SET ordered_qty = 1") })
            assertEquals("42501", sqlStateOf { app.exec("DELETE FROM expected_orders") })
        }
    }

    @Test
    fun `new database migrates V1 to V4 with the constraints and app privileges`() {
        val db = "si_v4_new"
        cluster.createDatabase(db)
        assertEquals(4, cluster.migrate(db).migrationsExecuted)
        val (user, sku) = cluster.admin(db).use { seed(it) }
        checkConstraintsAndPrivileges(db, user, sku)
    }

    @Test
    fun `V3 database with expected orders upgrades to V4 keeping the old rows`() {
        val db = "si_v4_upgrade"
        cluster.createDatabase(db)
        migrateToV3(db)
        val (user, sku) = cluster.admin(db).use { c ->
            val ids = seed(c)
            c.exec(oldInsert, ids.second, 500L, 100L, "OPEN", ids.first)
            c.exec(oldInsert, ids.second, 40L, 40L, "CLOSED", ids.first)
            ids
        }
        val before = cluster.admin(db).use { rows(it) }

        val result = cluster.migrate(db)

        assertEquals(1, result.migrationsExecuted)
        cluster.flyway(db).validate()
        cluster.admin(db).use { c ->
            assertEquals(before, rows(c))
            assertEquals(2, c.scalarLong("SELECT count(*) FROM expected_orders WHERE request_id IS NULL AND payload_hash IS NULL"))
        }
        // đơn cũ vẫn đổi ngày, đóng được bằng quyền ứng dụng
        cluster.asApp(db).use { assertEquals(2, it.exec("UPDATE expected_orders SET expected_date = DATE '2030-03-01', status = 'CLOSED'")) }
        checkConstraintsAndPrivileges(db, user, sku)
    }
}
