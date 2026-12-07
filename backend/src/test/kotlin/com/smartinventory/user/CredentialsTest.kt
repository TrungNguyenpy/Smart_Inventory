package com.smartinventory.user

import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class CredentialsTest {
    @Test
    fun `username is trimmed and lowercased`() {
        assertEquals("admin", UsernamePolicy.normalize("  Admin "))
    }

    @Test
    fun `username pattern`() {
        listOf("abc", "owner01", "a.b-c_d", "a".repeat(50)).forEach { assertTrue(UsernamePolicy.isValid(it), it) }
        listOf("ab", "a".repeat(51), "-abc", ".abc", "ab c", "Abc", "tên", "a/b", "").forEach { assertFalse(UsernamePolicy.isValid(it), it) }
    }

    @Test
    fun `password policy accepts 12 characters and rejects short blank long and username`() {
        assertTrue(PasswordPolicy.violations("p", "Abcdefghij12", "owner").isEmpty())
        assertFalse(PasswordPolicy.violations("p", "short", "owner").isEmpty())
        assertFalse(PasswordPolicy.violations("p", "            ", "owner").isEmpty())
        assertFalse(PasswordPolicy.violations("p", "a".repeat(73), "owner").isEmpty())
        assertTrue(PasswordPolicy.violations("p", "a".repeat(72), "owner").isEmpty())
        assertFalse(PasswordPolicy.violations("p", "ownerownerowner", "ownerownerowner").isEmpty())
    }

    @Test
    fun `password policy counts bytes not characters`() {
        // 37 ký tự tiếng Việt 2 byte = 74 byte > 72
        val vi = "ệ".repeat(37)
        assertTrue(PasswordPolicy.byteLength(vi) > 72)
        assertFalse(PasswordPolicy.violations("p", vi, "owner").isEmpty())
    }

    @Test
    fun `password violation messages never contain the password`() {
        val pw = "secret-xyz"
        PasswordPolicy.violations("p", pw, "owner").forEach { assertFalse(it.message.contains(pw)) }
    }

    @Test
    fun `bootstrap validation names environment variables and never prints values`() {
        val none = OwnerBootstrapService.validate(BootstrapProperties.Owner())
        assertEquals(3, none.size)
        assertTrue(none.any { it.contains("SI_BOOTSTRAP_OWNER_USERNAME") })
        assertTrue(none.any { it.contains("SI_BOOTSTRAP_OWNER_PASSWORD") })
        assertTrue(none.any { it.contains("SI_BOOTSTRAP_OWNER_FULL_NAME") })

        val weak = OwnerBootstrapService.validate(BootstrapProperties.Owner("owner01", "weakpw", "Chủ"))
        assertTrue(weak.any { it.contains("SI_BOOTSTRAP_OWNER_PASSWORD") })
        assertFalse(weak.any { it.contains("weakpw") })

        assertTrue(OwnerBootstrapService.validate(BootstrapProperties.Owner("Owner01", "Owner-Passw0rd-123", "Chủ")).isEmpty())
        assertFalse(OwnerBootstrapService.validate(BootstrapProperties.Owner("bad name", "Owner-Passw0rd-123", "Chủ")).isEmpty())
    }

    @Test
    fun `bootstrap properties toString hides the password`() {
        val o = BootstrapProperties.Owner("owner01", "Owner-Passw0rd-123", "Chủ")
        assertFalse(o.toString().contains("Owner-Passw0rd-123"))
        assertFalse(BootstrapProperties(o).toString().contains("Owner-Passw0rd-123"))
    }
}
