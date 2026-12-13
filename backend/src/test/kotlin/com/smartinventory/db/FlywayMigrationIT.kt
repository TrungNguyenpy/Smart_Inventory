package com.smartinventory.db

import com.smartinventory.support.APP_ROLE
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.exec
import com.smartinventory.support.query
import com.smartinventory.support.scalarLong
import org.flywaydb.core.api.FlywayException
import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

/** Flyway trên database trống, chạy lại, và không động tới database khác của cluster. Độc lập thứ tự chạy (database riêng). */
class FlywayMigrationIT {
    private val cluster get() = SharedCluster.cluster

    @Test
    fun `first migrate applies V1 V2 V3 V4 then validate and re-migrate are no-ops`() {
        val db = "si_fresh"
        cluster.createDatabase(db)
        val first = cluster.migrate(db)
        assertTrue(first.success)
        assertEquals(4, first.migrationsExecuted)

        val flyway = cluster.flyway(db)
        flyway.validate()
        assertEquals(0, flyway.migrate().migrationsExecuted)
        assertEquals(listOf("1", "2", "3", "4"), flyway.info().applied().map { it.version.version })
    }

    @Test
    fun `clean is refused when disabled`() {
        val db = "si_clean"
        cluster.createDatabase(db)
        cluster.migrate(db)
        assertFailsWith<FlywayException> { cluster.flyway(db).clean() }
        // vẫn còn dữ liệu schema
        cluster.asOwner(db).use { assertEquals(1, it.scalarLong("SELECT count(*) FROM locations")) }
    }

    @Test
    fun `Flyway run with smartinv_app credentials fails because app cannot create objects`() {
        val db = "si_noapp"
        cluster.createDatabase(db)
        cluster.admin(db).use { it.exec("GRANT CONNECT ON DATABASE $db TO $APP_ROLE") }
        assertFailsWith<FlywayException> { cluster.flyway(db, APP_ROLE, cluster.appPassword).migrate() }
    }

    @Test
    fun `other databases in the cluster keep their default privileges`() {
        val other = "si_other"
        val db = "si_isolated"
        cluster.admin().use { it.exec("CREATE DATABASE $other") }
        cluster.createDatabase(db)
        val before = cluster.admin().use { it.publicDbPrivileges(other) }
        cluster.migrate(db)
        val after = cluster.admin().use { it.publicDbPrivileges(other) }
        assertEquals(before, after)
        assertTrue(after.contains("CONNECT") && after.contains("TEMPORARY"), "database khác phải giữ CONNECT/TEMP mặc định của PUBLIC")
        // trên database Smart Inventory thì PUBLIC không còn CONNECT/TEMP
        assertEquals(emptyList(), cluster.admin().use { it.publicDbPrivileges(db) })
    }

    private fun java.sql.Connection.publicDbPrivileges(db: String): List<String> =
        query(
            "SELECT a.privilege_type FROM pg_database d, aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a " +
                "WHERE d.datname = ? AND a.grantee = 0 ORDER BY 1",
            db,
        ) { it.getString(1) }
}
