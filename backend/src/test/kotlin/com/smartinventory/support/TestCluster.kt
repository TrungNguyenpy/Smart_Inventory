package com.smartinventory.support

import org.flywaydb.core.Flyway
import org.flywaydb.core.api.output.MigrateResult
import org.testcontainers.postgresql.PostgreSQLContainer
import java.sql.Connection
import java.sql.DriverManager
import java.util.UUID

const val OWNER_ROLE = "smartinv_owner"
const val APP_ROLE = "smartinv_app"

/**
 * Một cluster PostgreSQL 16 dùng một lần trong container. Role PostgreSQL tồn tại ở cấp cluster nên các test thay đổi role
 * (tạo role, role đã tồn tại, thiếu CREATEROLE) phải chạy mỗi kịch bản trong một TestCluster riêng.
 * Mật khẩu role được sinh ngẫu nhiên mỗi lần chạy; không có bí mật nào nằm trong mã nguồn.
 */
class TestCluster : AutoCloseable {
    val container: PostgreSQLContainer = PostgreSQLContainer("postgres:16").also { it.start() }
    val ownerPassword: String = UUID.randomUUID().toString()
    val appPassword: String = UUID.randomUUID().toString()

    fun url(db: String): String = "jdbc:postgresql://${container.host}:${container.getMappedPort(5432)}/$db"

    /** Kết nối quản trị (superuser của container) tới database [db]. */
    fun admin(db: String = "postgres"): Connection = DriverManager.getConnection(url(db), container.username, container.password)
    fun asOwner(db: String): Connection = DriverManager.getConnection(url(db), OWNER_ROLE, ownerPassword)
    fun asApp(db: String): Connection = DriverManager.getConnection(url(db), APP_ROLE, appPassword)

    fun adminExec(sql: String, db: String = "postgres") = admin(db).use { c -> c.createStatement().use { it.execute(sql) } }

    fun roleExists(name: String): Boolean = admin().use { it.scalarBool("SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ?)", name) }

    /**
     * Provisioning kiểu development: owner không có CREATEROLE; smartinv_app tạo sẵn NOLOGIN rồi bật LOGIN kèm mật khẩu.
     * Idempotent: role đã có thì không đổi.
     */
    fun provisionRoles() {
        admin().use { c ->
            if (!c.scalarBool("SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ?)", OWNER_ROLE)) {
                c.createStatement().use { it.execute("CREATE ROLE $OWNER_ROLE LOGIN NOCREATEROLE PASSWORD '$ownerPassword'") }
            }
            if (!c.scalarBool("SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ?)", APP_ROLE)) {
                c.createStatement().use { it.execute("CREATE ROLE $APP_ROLE NOLOGIN") }
                c.createStatement().use { it.execute("ALTER ROLE $APP_ROLE LOGIN PASSWORD '$appPassword'") }
            }
        }
    }

    /** Tạo database thuộc smartinv_owner nếu chưa có (không đụng database khác). */
    fun createDatabase(db: String) {
        admin().use { c ->
            if (!c.scalarBool("SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = ?)", db)) {
                c.createStatement().use { it.execute("CREATE DATABASE $db OWNER $OWNER_ROLE") }
            }
        }
    }

    fun flyway(db: String, user: String = OWNER_ROLE, password: String = ownerPassword): Flyway =
        Flyway.configure()
            .dataSource(url(db), user, password)
            .locations("classpath:db/migration")
            .cleanDisabled(true)
            .baselineOnMigrate(false)
            .validateOnMigrate(true)
            .load()

    fun migrate(db: String): MigrateResult = flyway(db).migrate()

    override fun close() {
        container.stop()
    }
}

/**
 * Cluster dùng chung cho các test không đổi role. Mỗi test class dùng database riêng của mình nên không phụ thuộc thứ tự chạy.
 */
object SharedCluster {
    val cluster: TestCluster by lazy {
        TestCluster().also {
            it.provisionRoles()
            Runtime.getRuntime().addShutdownHook(Thread { it.close() })
        }
    }
}
