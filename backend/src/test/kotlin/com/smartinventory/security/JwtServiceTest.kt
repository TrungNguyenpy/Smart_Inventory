package com.smartinventory.security

import com.nimbusds.jose.JWSAlgorithm
import com.nimbusds.jose.JWSHeader
import com.nimbusds.jose.crypto.MACSigner
import com.nimbusds.jwt.JWTClaimsSet
import com.nimbusds.jwt.PlainJWT
import com.nimbusds.jwt.SignedJWT
import com.smartinventory.support.MutableClock
import com.smartinventory.support.TestSecrets
import org.junit.jupiter.api.Test
import java.time.Duration
import java.time.Instant
import java.util.Base64
import java.util.Date
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class JwtServiceTest {
    private val t0: Instant = Instant.parse("2026-12-07T10:00:00Z")
    private val secret = TestSecrets.jwtSecret()

    private fun service(
        clock: MutableClock = MutableClock(t0),
        secret: String = this.secret,
        issuer: String = "smart-inventory",
        ttl: Duration = Duration.ofHours(8),
    ) = JwtService(JwtProperties(secret, issuer, ttl), clock)

    private fun sign(claims: JWTClaimsSet, secretB64: String = secret, alg: JWSAlgorithm = JWSAlgorithm.HS256): String {
        val jwt = SignedJWT(JWSHeader.Builder(alg).build(), claims)
        jwt.sign(MACSigner(Base64.getDecoder().decode(secretB64)))
        return jwt.serialize()
    }

    private fun claims(sub: String = "7", iss: String = "smart-inventory", iat: Instant = t0, exp: Instant = t0.plusSeconds(3600)) =
        JWTClaimsSet.Builder().subject(sub).issuer(iss).issueTime(Date.from(iat)).expirationTime(Date.from(exp)).build()

    @Test
    fun `issued token verifies and expires after 8 hours`() {
        val clock = MutableClock(t0)
        val s = service(clock)
        val issued = s.issue(42)
        assertEquals(t0.plus(Duration.ofHours(8)), issued.expiresAt)
        assertEquals(42L, s.verify(issued.token))
        clock.now = t0.plus(Duration.ofHours(8)).minusSeconds(1)
        assertEquals(42L, s.verify(issued.token))
        clock.now = t0.plus(Duration.ofHours(8))
        assertNull(s.verify(issued.token), "hết hạn đúng thời điểm exp")
        clock.now = t0.plus(Duration.ofHours(9))
        assertNull(s.verify(issued.token))
    }

    @Test
    fun `token carries only sub iss iat exp and uses HS256`() {
        val token = service().issue(5).token
        val jwt = SignedJWT.parse(token)
        assertEquals(JWSAlgorithm.HS256, jwt.header.algorithm)
        assertEquals(setOf("sub", "iss", "iat", "exp"), jwt.jwtClaimsSet.claims.keys)
        assertEquals("5", jwt.jwtClaimsSet.subject)
        assertFalse(token.contains("OWNER") || token.contains("role"))
    }

    @Test
    fun `wrong signature is rejected`() {
        val other = service(secret = TestSecrets.jwtSecret()).issue(1).token
        assertNull(service().verify(other))
    }

    @Test
    fun `tampered payload is rejected`() {
        val parts = service().issue(1).token.split(".")
        val forgedPayload = Base64.getUrlEncoder().withoutPadding().encodeToString(
            """{"sub":"2","iss":"smart-inventory","iat":${t0.epochSecond},"exp":${t0.epochSecond + 3600}}""".toByteArray(),
        )
        assertNull(service().verify(parts[0] + "." + forgedPayload + "." + parts[2]))
    }

    @Test
    fun `wrong issuer is rejected`() {
        assertNull(service().verify(sign(claims(iss = "someone-else"))))
        assertNull(service().verify(service(issuer = "other").issue(1).token))
    }

    @Test
    fun `unsigned alg none token is rejected`() {
        val plain = PlainJWT(claims()).serialize()
        assertNull(service().verify(plain))
        assertNull(service().verify(plain.removeSuffix(".") + ".AAAA"))
    }

    @Test
    fun `other HMAC algorithm is rejected even with the right key`() {
        val longSecret = TestSecrets.jwtSecret(64)
        val s = service(secret = longSecret)
        assertEquals(7L, s.verify(sign(claims(), longSecret, JWSAlgorithm.HS256)))
        assertNull(s.verify(sign(claims(), longSecret, JWSAlgorithm.HS512)))
        assertNull(s.verify(sign(claims(), longSecret, JWSAlgorithm.HS384)))
    }

    @Test
    fun `subject must be a positive number`() {
        val s = service()
        assertNull(s.verify(sign(claims(sub = "abc"))))
        assertNull(s.verify(sign(claims(sub = "0"))))
        assertNull(s.verify(sign(claims(sub = "-3"))))
        assertEquals(9L, s.verify(sign(claims(sub = "9"))))
    }

    @Test
    fun `missing exp or iat is rejected and future iat beyond skew is rejected`() {
        val s = service()
        val noExp = JWTClaimsSet.Builder().subject("7").issuer("smart-inventory").issueTime(Date.from(t0)).build()
        val noIat = JWTClaimsSet.Builder().subject("7").issuer("smart-inventory").expirationTime(Date.from(t0.plusSeconds(60))).build()
        assertNull(s.verify(sign(noExp)))
        assertNull(s.verify(sign(noIat)))
        assertNull(s.verify(sign(claims(iat = t0.plusSeconds(600), exp = t0.plusSeconds(4000)))))
        assertNotNull(s.verify(sign(claims(iat = t0.plusSeconds(30), exp = t0.plusSeconds(4000)))))
    }

    @Test
    fun `garbage input is rejected`() {
        val s = service()
        listOf("", "abc", "a.b.c", "....", "x".repeat(JwtService.MAX_TOKEN_LENGTH + 1), "Bearer abc").forEach {
            assertNull(s.verify(it), it.take(20))
        }
    }

    @Test
    fun `missing short or malformed secret stops startup without printing the secret`() {
        val blank = assertFailsWith<IllegalStateException> { service(secret = "") }
        assertTrue(blank.message!!.contains("SI_JWT_SECRET"))
        val shortSecret = Base64.getEncoder().encodeToString(ByteArray(16) { 1 })
        val tooShort = assertFailsWith<IllegalStateException> { service(secret = shortSecret) }
        assertTrue(tooShort.message!!.contains("32"))
        assertFalse(tooShort.message!!.contains(shortSecret))
        val notBase64 = "!!!này-không-phải-base64!!!"
        val bad = assertFailsWith<IllegalStateException> { service(secret = notBase64) }
        assertFalse(bad.message!!.contains(notBase64))
    }

    @Test
    fun `ttl above 8 hours or below 1 minute is refused`() {
        assertFailsWith<IllegalStateException> { service(ttl = Duration.ofHours(9)) }
        assertFailsWith<IllegalStateException> { service(ttl = Duration.ofSeconds(30)) }
        service(ttl = Duration.ofMinutes(1))
    }

    @Test
    fun `properties toString does not print the secret`() {
        assertFalse(JwtProperties(secret, "i", Duration.ofHours(1)).toString().contains(secret))
    }
}
