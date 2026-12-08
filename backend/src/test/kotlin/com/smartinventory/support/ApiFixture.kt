package com.smartinventory.support

import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder
import java.sql.Connection

/** Tiện ích cho IT gọi API thật: token theo vai trò, dựng JSON, đếm audit. Người dùng MANAGER/STAFF được thêm bằng kết nối quản trị. */
class ApiFixture(private val cluster: TestCluster, private val db: String, val http: TestHttp) {
    private val encoder = BCryptPasswordEncoder(10)
    private val tokens = HashMap<String, String>()

    fun admin(): Connection = cluster.admin(db)

    @Synchronized
    fun token(role: String): String = tokens.getOrPut(role) {
        if (role == "OWNER") {
            http.tokenOf(TEST_OWNER_USERNAME, TEST_OWNER_PASSWORD)
        } else {
            val username = "fx" + role.lowercase()
            admin().use {
                it.exec(
                    "INSERT INTO app_users(username, password_hash, full_name, role) VALUES (?, ?, ?, ?) ON CONFLICT (username) DO NOTHING",
                    username, encoder.encode(TEST_USER_PASSWORD), "Fixture $role", role,
                )
            }
            http.tokenOf(username, TEST_USER_PASSWORD)
        }
    }

    fun audits(action: String, entityType: String, entityId: Long): Long = admin().use {
        it.scalarLong("SELECT count(*) FROM audit_log WHERE action = ? AND entity_type = ? AND entity_id = ?", action, entityType, entityId)
    }

    fun auditDetail(action: String, entityType: String, entityId: Long): String = admin().use {
        it.scalarString("SELECT detail::text FROM audit_log WHERE action = ? AND entity_type = ? AND entity_id = ? ORDER BY id DESC LIMIT 1", action, entityType, entityId)!!
    }
}

/** Dựng JSON phẳng: null, chuỗi, số, boolean. */
fun json(vararg pairs: Pair<String, Any?>): String = pairs.joinToString(",", "{", "}") { "\"${it.first}\":${jsonLiteral(it.second)}" }

private fun jsonLiteral(v: Any?): String = when (v) {
    null -> "null"
    is String -> "\"" + v.replace("\\", "\\\\").replace("\"", "\\\"") + "\""
    else -> v.toString()
}

/** Giá trị số nguyên của trường JSON đầu tiên có tên [name] (đủ cho test). */
fun jsonLong(body: String, name: String): Long =
    Regex("\"" + Regex.escape(name) + "\"\\s*:\\s*(\\d+)").find(body)?.groupValues?.get(1)?.toLong() ?: error("Không có số '$name' trong: $body")

fun count(body: String, name: String): Int = Regex("\"" + Regex.escape(name) + "\"").findAll(body).count()
