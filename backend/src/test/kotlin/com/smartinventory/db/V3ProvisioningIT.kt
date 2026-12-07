package com.smartinventory.db

import com.smartinventory.support.APP_ROLE
import com.smartinventory.support.OWNER_ROLE
import com.smartinventory.support.TestCluster
import com.smartinventory.support.exec
import com.smartinventory.support.query
import org.flywaydb.core.api.FlywayException
import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Các kịch bản provisioning của V3. Role PostgreSQL ở cấp cluster nên MỖI TEST dùng một container riêng (TestCluster mới).
 * Bộ test SQL đầy đủ hơn (44 ca ma trận) nằm ở reference-tests/ (chạy trên Linux, chỉ để tham khảo).
 */
class V3ProvisioningIT {
    // Trả Unit: JUnit bỏ qua (không chạy) @Test có kiểu trả về khác Unit/void
    private fun withCluster(block: (TestCluster) -> Unit) {
        TestCluster().use(block)
    }

    private fun TestCluster.ownerRole(createRole: Boolean) {
        adminExec("CREATE ROLE $OWNER_ROLE LOGIN ${if (createRole) "CREATEROLE" else "NOCREATEROLE"} PASSWORD '$ownerPassword'")
        adminExec("CREATE DATABASE si_v3 OWNER $OWNER_ROLE")
    }

    @Test
    fun `V3 creates NOLOGIN smartinv_app when absent and migration role has CREATEROLE`() = withCluster { c ->
        c.ownerRole(createRole = true)
        assertTrue(c.migrate("si_v3").success)
        c.admin().use { a ->
            val attrs = a.query("SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls FROM pg_roles WHERE rolname = ?", APP_ROLE) {
                (1..6).map { i -> it.getBoolean(i) }
            }.single()
            assertEquals(listOf(false, false, false, false, false, false), attrs) // NOLOGIN và không quyền quản trị
            val m = a.query("SELECT admin_option, inherit_option, set_option FROM pg_auth_members WHERE roleid = ?::regrole AND member = ?::regrole", APP_ROLE, OWNER_ROLE) {
                Triple(it.getBoolean(1), it.getBoolean(2), it.getBoolean(3))
            }.single()
            assertEquals(Triple(true, false, false), m)
            // LOGIN do provisioning bật sau, ngoài migration
            a.exec("ALTER ROLE $APP_ROLE LOGIN PASSWORD '${c.appPassword}'")
        }
        c.asApp("si_v3").use { it.query("SELECT 1") { r -> r.getInt(1) } }
    }

    @Test
    fun `V3 fails clearly without CREATEROLE when role is absent and leaves nothing behind`() = withCluster { c ->
        c.ownerRole(createRole = false)
        val ex = assertFailsWith<FlywayException> { c.flyway("si_v3").migrate() }
        assertTrue(generateSequence<Throwable>(ex) { it.cause }.any { it.message?.contains("CREATEROLE") == true })
        assertFalse(c.roleExists(APP_ROLE))
        c.asOwner("si_v3").use { o ->
            assertEquals(0, o.query("SELECT 1 FROM information_schema.role_table_grants WHERE grantee = ?", APP_ROLE) { it.getInt(1) }.size)
        }
    }

    @Test
    fun `V3 works with pre-created NOLOGIN role and migration role without CREATEROLE`() = withCluster { c ->
        c.ownerRole(createRole = false)
        c.adminExec("CREATE ROLE $APP_ROLE NOLOGIN")
        assertTrue(c.migrate("si_v3").success)
        assertFalse(c.admin().use { a -> a.query("SELECT rolcreaterole FROM pg_roles WHERE rolname = ?", OWNER_ROLE) { it.getBoolean(1) }.single() })
    }

    @Test
    fun `V3 rejects role with admin attribute`() = withCluster { c ->
        c.ownerRole(createRole = false)
        c.adminExec("CREATE ROLE $APP_ROLE NOLOGIN CREATEDB")
        assertFailsWith<FlywayException> { c.flyway("si_v3").migrate() }
    }

    @Test
    fun `V3 rejects membership even without inheritance`() = withCluster { c ->
        c.ownerRole(createRole = false)
        c.adminExec("CREATE ROLE $APP_ROLE NOLOGIN")
        c.adminExec("GRANT pg_read_all_data TO $APP_ROLE WITH INHERIT FALSE, SET FALSE")
        val ex = assertFailsWith<FlywayException> { c.flyway("si_v3").migrate() }
        assertTrue(generateSequence<Throwable>(ex) { it.cause }.any { it.message?.contains("không được là thành viên") == true })
    }

    @Test
    fun `V3 rejects pre-existing direct privileges`() = withCluster { c ->
        c.ownerRole(createRole = false)
        c.adminExec("CREATE ROLE $APP_ROLE NOLOGIN")
        c.migrateV1V2Only("si_v3")
        c.adminExec("GRANT SELECT ON skus TO $APP_ROLE", "si_v3")
        val ex = assertFailsWith<FlywayException> { c.flyway("si_v3").migrate() }
        assertTrue(generateSequence<Throwable>(ex) { it.cause }.any { it.message?.contains("quyền cấp sẵn") == true })
    }

    private fun TestCluster.migrateV1V2Only(db: String) {
        val f = org.flywaydb.core.Flyway.configure()
            .dataSource(url(db), OWNER_ROLE, ownerPassword)
            .locations("classpath:db/migration").target("2").cleanDisabled(true).load()
        assertEquals(2, f.migrate().migrationsExecuted)
    }

    @Test
    fun `V3 migrates a second database of the same cluster although app already has CONNECT on the first`() = withCluster { c ->
        c.ownerRole(createRole = false)
        c.adminExec("CREATE ROLE $APP_ROLE NOLOGIN")
        c.adminExec("CREATE DATABASE si_v3b OWNER $OWNER_ROLE")
        assertTrue(c.migrate("si_v3").success)
        assertTrue(c.migrate("si_v3b").success)
        c.admin().use { a ->
            assertTrue(a.query("SELECT has_database_privilege(?, 'si_v3', 'CONNECT')", APP_ROLE) { it.getBoolean(1) }.single())
            assertTrue(a.query("SELECT has_database_privilege(?, 'si_v3b', 'CONNECT')", APP_ROLE) { it.getBoolean(1) }.single())
        }
    }

    @Test
    fun `V3 still rejects CREATE TEMPORARY or grant option held by app on ANOTHER database`() {
        listOf(
            "GRANT CREATE ON DATABASE si_v3b TO $APP_ROLE" to "CREATE database si_v3b",
            "GRANT TEMPORARY ON DATABASE si_v3b TO $APP_ROLE" to "TEMPORARY database si_v3b",
            "GRANT CONNECT ON DATABASE si_v3b TO $APP_ROLE WITH GRANT OPTION" to "CONNECT database si_v3b",
        ).forEach { (grant, expected) ->
            withCluster { c ->
                c.ownerRole(createRole = false)
                c.adminExec("CREATE ROLE $APP_ROLE NOLOGIN")
                c.adminExec("CREATE DATABASE si_v3b OWNER $OWNER_ROLE")
                c.adminExec(grant)
                val ex = assertFailsWith<FlywayException> { c.flyway("si_v3").migrate() }
                assertTrue(generateSequence<Throwable>(ex) { it.cause }.any { it.message?.contains(expected) == true }, grant)
            }
        }
    }
}
