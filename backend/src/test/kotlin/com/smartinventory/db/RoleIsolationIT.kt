package com.smartinventory.db

import com.smartinventory.support.OWNER_ROLE
import com.smartinventory.support.APP_ROLE
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.exec
import com.smartinventory.support.query
import com.smartinventory.support.scalarBool
import com.smartinventory.support.scalarLong
import com.smartinventory.support.sqlStateOf
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.TestInstance
import java.sql.Connection
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Kiểm thử quyền bằng smartinv_app trên PostgreSQL 16 thật (database riêng `si_roles`, migrate bằng Flyway/owner).
 * Chuyển từ bộ test SQL chạy trên Linux. Mỗi test tự tạo dữ liệu với mã duy nhất nên không phụ thuộc thứ tự chạy.
 */
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class RoleIsolationIT {
    private val db = "si_roles"
    private val cluster get() = SharedCluster.cluster

    @BeforeAll
    fun migrate() {
        cluster.createDatabase(db)
        cluster.migrate(db)
    }

    private fun app(): Connection = cluster.asApp(db)

    private data class Seed(val user: Long, val sku: Long, val lot: Long, val unit: Long, val doc: Long)

    /** Tạo user, SKU, đơn vị, lô và một phiếu nhập DRAFT có 10 lít (10000 ml) bằng smartinv_app. */
    private fun seedDraftReceipt(c: Connection): Seed {
        val tag = UUID.randomUUID().toString().take(8)
        val user = c.scalarLong("INSERT INTO app_users(username,password_hash,full_name,role) VALUES (?,?,?,?) RETURNING id", "u$tag", "x", "Staff", "STAFF")
        val sku = c.scalarLong("INSERT INTO skus(code,name,base_unit,track_expiry) VALUES (?,?,?,false) RETURNING id", "S$tag", "Sữa", "ml")
        val unit = c.scalarLong("INSERT INTO sku_units(sku_id,code,factor) VALUES (?,?,1000) RETURNING id", sku, "l")
        val lot = c.scalarLong("INSERT INTO lots(sku_id,lot_code) VALUES (?,?) RETURNING id", sku, "L$tag")
        val doc = c.scalarLong("INSERT INTO documents(doc_type,location_id,occurred_at,created_by) VALUES ('RECEIPT',1,clock_timestamp(),?) RETURNING id", user)
        c.exec("INSERT INTO document_lines(document_id,sku_id,lot_id,unit_id,entered_qty,factor_snapshot,base_qty) VALUES (?,?,?,?,10,1000,10000)", doc, sku, lot, unit, )
        return Seed(user, sku, lot, unit, doc)
    }

    private fun post(c: Connection, s: Seed, requestId: String) =
        c.query("SELECT post_document(?, ?, ?::uuid, 'h')", s.doc, s.user, requestId) { it.getLong(1) }

    @Test
    fun `happy path through post_document with replay keeps single movement`() {
        app().use { c ->
            val s = seedDraftReceipt(c)
            val req = UUID.randomUUID().toString()
            post(c, s, req)
            post(c, s, req) // gửi lại cùng request_id
            assertEquals(10000, c.scalarLong("SELECT quantity FROM stock_balances WHERE lot_id = ?", s.lot))
            assertEquals(1, c.scalarLong("SELECT count(*) FROM stock_movements WHERE document_id = ?", s.doc))
            assertEquals("POSTED", c.query("SELECT status FROM documents WHERE id = ?", s.doc) { it.getString(1) }.single())
        }
    }

    @Test
    fun `direct ledger insert and balance update are blocked by triggers with SI001`() {
        app().use { c ->
            val s = seedDraftReceipt(c)
            post(c, s, UUID.randomUUID().toString())
            assertEquals("SI001", sqlStateOf {
                c.exec("INSERT INTO stock_movements(document_id,location_id,sku_id,lot_id,qty_delta,occurred_at,created_at,created_by) VALUES (?,1,?,?,1,now(),now(),?)", s.doc, s.sku, s.lot, s.user)
            })
            assertEquals("SI001", sqlStateOf { c.exec("UPDATE stock_balances SET quantity = 1 WHERE lot_id = ?", s.lot) })
            assertEquals(10000, c.scalarLong("SELECT quantity FROM stock_balances WHERE lot_id = ?", s.lot))
        }
    }

    @Test
    fun `immutable and unlisted tables reject writes with 42501`() {
        app().use { c ->
            val s = seedDraftReceipt(c)
            post(c, s, UUID.randomUUID().toString())
            mapOf(
                "UPDATE stock_movements" to "UPDATE stock_movements SET qty_delta = 1",
                "DELETE stock_movements" to "DELETE FROM stock_movements",
                "TRUNCATE stock_movements" to "TRUNCATE stock_movements",
                "UPDATE audit_log" to "UPDATE audit_log SET action = 'x'",
                "DELETE audit_log" to "DELETE FROM audit_log",
                "UPDATE sku_units" to "UPDATE sku_units SET factor = 1",
                "UPDATE lots" to "UPDATE lots SET lot_code = 'z'",
                "UPDATE document_lines" to "UPDATE document_lines SET entered_qty = 1",
                "DELETE document_lines" to "DELETE FROM document_lines",
                "DELETE stocktake_lines" to "DELETE FROM stocktake_lines",
                "DELETE documents" to "DELETE FROM documents",
                "DELETE app_users" to "DELETE FROM app_users",
                "UPDATE locations" to "UPDATE locations SET name = 'x'",
                "UPDATE idempotency_keys" to "UPDATE idempotency_keys SET payload_hash = 'x'",
                "UPDATE stocktake_count_history" to "UPDATE stocktake_count_history SET counted_qty = 0",
                "UPDATE documents.reason (cột không được cấp)" to "UPDATE documents SET reason = 'x'",
                "UPDATE documents.created_by (cột không được cấp)" to "UPDATE documents SET created_by = 1",
                "UPDATE expected_orders.ordered_qty (cột không được cấp)" to "UPDATE expected_orders SET ordered_qty = 1",
                "UPDATE stock_balances.location_id (cột không được cấp)" to "UPDATE stock_balances SET location_id = 1",
                "UPDATE stocktake_lines.system_qty (cột không được cấp)" to "UPDATE stocktake_lines SET system_qty = 1",
            ).forEach { (name, sql) -> assertEquals("42501", sqlStateOf { c.exec(sql) }, name) }
        }
    }

    @Test
    fun `app cannot escalate or administer`() {
        app().use { c ->
            mapOf(
                "SET ROLE owner" to "SET ROLE $OWNER_ROLE",
                "SET ROLE pg_read_all_data" to "SET ROLE pg_read_all_data",
                // Dùng role CÓ TỒN TẠI: với role không tồn tại PostgreSQL trả 22023 trước khi kiểm tra quyền (container Testcontainers không có role "postgres")
                "SET SESSION AUTHORIZATION" to "SET SESSION AUTHORIZATION $OWNER_ROLE",
                "ALTER ROLE SUPERUSER" to "ALTER ROLE $APP_ROLE SUPERUSER",
                "CREATE ROLE" to "CREATE ROLE evil",
                "CREATE DATABASE" to "CREATE DATABASE evil",
                "CREATE TABLE in public" to "CREATE TABLE evil(i int)",
                "CREATE FUNCTION in public" to "CREATE FUNCTION evil() RETURNS int LANGUAGE sql AS 'SELECT 1'",
                "CREATE TEMP TABLE" to "CREATE TEMP TABLE evil(i int)",
                "DROP TABLE skus" to "DROP TABLE skus",
                "disable triggers" to "ALTER TABLE stock_movements DISABLE TRIGGER ALL",
                "COPY TO PROGRAM" to "COPY (SELECT 1) TO PROGRAM 'id'",
                "pg_read_file" to "SELECT pg_read_file('/etc/passwd')",
                "read pg_authid" to "SELECT rolpassword FROM pg_authid",
                "read flyway_schema_history" to "SELECT * FROM flyway_schema_history",
                "call trigger function directly" to "SELECT guard_document()",
                "call apply_movement directly" to "SELECT apply_movement()",
            ).forEach { (name, sql) -> assertEquals("42501", sqlStateOf { c.createStatement().use { it.execute(sql) } }, name) }
        }
    }

    @Test
    fun `self GRANT has no effect`() {
        app().use { c ->
            c.createStatement().use { it.execute("GRANT ALL ON stock_movements TO $APP_ROLE") }  // chỉ cảnh báo, không có hiệu lực
            assertFalse(c.scalarBool("SELECT has_table_privilege(?, 'stock_movements', 'DELETE')", APP_ROLE))
            assertFalse(c.scalarBool("SELECT has_table_privilege(?, 'stock_movements', 'UPDATE')", APP_ROLE))
            assertEquals("42501", sqlStateOf { c.exec("DELETE FROM stock_movements") })
        }
    }

    @Test
    fun `role has no admin attributes and no memberships`() {
        app().use { c ->
            val attrs = c.query("SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolcanlogin FROM pg_roles WHERE rolname = current_user") {
                (1..5).map { i -> it.getBoolean(i) } to it.getBoolean(6)
            }.single()
            assertTrue(attrs.first.none { it })
            assertTrue(attrs.second)
            assertEquals(0, c.scalarLong("SELECT count(*) FROM pg_auth_members WHERE member = current_user::regrole"))
        }
    }

    @Test
    fun `table grants match the approved GRANT table exactly`() {
        val expectedTables = mapOf(
            "app_users" to "INSERT,SELECT,UPDATE", "audit_log" to "INSERT,SELECT", "document_lines" to "INSERT,SELECT",
            "documents" to "INSERT,SELECT", "expected_orders" to "INSERT,SELECT", "idempotency_keys" to "INSERT,SELECT",
            "locations" to "SELECT", "lots" to "INSERT,SELECT", "sku_units" to "INSERT,SELECT", "skus" to "INSERT,SELECT,UPDATE",
            "stock_balances" to "INSERT,SELECT", "stock_movements" to "INSERT,SELECT", "stocktake_count_history" to "INSERT,SELECT",
            "stocktake_lines" to "INSERT,SELECT", "stocktake_unverifiable" to "SELECT", "suppliers" to "INSERT,SELECT,UPDATE",
            "v_daily_consumption" to "SELECT",
        )
        val expectedUpdateColumns = mapOf(
            "documents" to "occurred_at,posted_at,posted_by,posted_txid,status",
            "expected_orders" to "expected_date,received_qty,status",
            "stock_balances" to "quantity",
            "stocktake_lines" to "counted_by,counted_qty,note",
        )
        app().use { c ->
            val tables = c.query(
                "SELECT table_name, string_agg(DISTINCT privilege_type, ',' ORDER BY privilege_type) FROM information_schema.role_table_grants " +
                    "WHERE grantee = ? GROUP BY table_name",
                APP_ROLE,
            ) { it.getString(1) to it.getString(2) }.toMap()
            assertEquals(expectedTables, tables)

            val columns = c.query(
                "SELECT table_name, string_agg(column_name, ',' ORDER BY column_name) FROM information_schema.column_privileges " +
                    "WHERE grantee = ? AND privilege_type = 'UPDATE' AND table_name = ANY (?::text[]) GROUP BY table_name",
                APP_ROLE, c.createArrayOf("text", expectedUpdateColumns.keys.toTypedArray()),
            ) { it.getString(1) to it.getString(2) }.toMap()
            assertEquals(expectedUpdateColumns, columns)

            val functions = c.query("SELECT routine_name FROM information_schema.routine_privileges WHERE grantee = ? ORDER BY 1", APP_ROLE) { it.getString(1) }
            assertEquals(listOf("fail", "post_document", "record_stocktake_count", "require_draft"), functions)
            assertEquals(0, c.scalarLong("SELECT count(*) FROM information_schema.role_table_grants WHERE grantee = ? AND is_grantable = 'YES'", APP_ROLE))
        }
    }

    @Test
    fun `PUBLIC has no privileges on application objects and database`() {
        cluster.admin(db).use { c ->
            assertEquals(0, c.scalarLong("SELECT count(*) FROM information_schema.role_table_grants WHERE grantee = 'PUBLIC' AND table_schema = 'public'"))
            assertEquals(0, c.scalarLong(
                "SELECT count(*) FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a " +
                    "WHERE p.pronamespace = 'public'::regnamespace AND a.grantee = 0",
            ))
            assertEquals(0, c.scalarLong(
                "SELECT count(*) FROM pg_database d, aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a " +
                    "WHERE d.datname = current_database() AND a.grantee = 0",
            ))
        }
    }
}
