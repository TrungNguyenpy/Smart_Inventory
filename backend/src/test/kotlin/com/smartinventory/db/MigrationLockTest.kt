package com.smartinventory.db

import org.junit.jupiter.api.Test
import java.security.MessageDigest
import kotlin.test.assertEquals

/**
 * Bảo vệ V1/V2/V4 đã khóa: so hash blob Git (SHA-1 của "blob <độ dài>\0" + nội dung) và SHA-256 của V2, V4 với giá trị đã chốt.
 * Nếu test này đỏ trên Windows, nguyên nhân thường là file bị đổi CRLF (kiểm tra .gitattributes) hoặc bị sửa nội dung.
 * Không cần Docker.
 */
class MigrationLockTest {
    private fun bytes(name: String): ByteArray =
        javaClass.classLoader.getResourceAsStream("db/migration/$name")!!.use { it.readBytes() }

    private fun gitBlobHash(content: ByteArray): String {
        val header = "blob ${content.size}\u0000".toByteArray(Charsets.US_ASCII)
        return MessageDigest.getInstance("SHA-1").digest(header + content).joinToString("") { "%02x".format(it) }
    }

    @Test
    fun `V1 matches locked git blob hash`() =
        assertEquals("a86ffa03609b45e5a71440424e30c97ee38fc534", gitBlobHash(bytes("V1__init.sql")))

    @Test
    fun `V2 matches locked git blob hash and sha256`() {
        val v2 = bytes("V2__fix_approval_rules.sql")
        assertEquals("10150924f917100f107022daafa7743c64ca266e", gitBlobHash(v2))
        val sha256 = MessageDigest.getInstance("SHA-256").digest(v2).joinToString("") { "%02x".format(it) }
        assertEquals("997b841d4d527b9029823299a0e0fbcb951a16ffd3ece8ea0fb3b08de0420edf", sha256)
    }

    @Test
    fun `V4 matches locked git blob hash and sha256`() {
        val v4 = bytes("V4__expected_orders_idempotency.sql")
        assertEquals("e91508715ea20a53c86057c37601cb718744d527", gitBlobHash(v4))
        val sha256 = MessageDigest.getInstance("SHA-256").digest(v4).joinToString("") { "%02x".format(it) }
        assertEquals("1e902bf41676400c119e1b8126e0cd4ba8b7c055e805c043340abf9a751a587f", sha256)
    }

    @Test
    fun `migrations contain no CR characters and no Flyway placeholders`() {
        listOf("V1__init.sql", "V2__fix_approval_rules.sql", "V3__app_role_and_grants.sql", "V4__expected_orders_idempotency.sql").forEach {
            val text = String(bytes(it), Charsets.UTF_8)
            assertEquals(false, text.contains('\r'), "$it chứa CR")
            assertEquals(false, text.contains("\${"), "$it chứa placeholder Flyway")
        }
    }
}
