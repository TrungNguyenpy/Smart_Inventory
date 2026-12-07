package com.smartinventory.security

import com.smartinventory.support.MutableClock
import org.junit.jupiter.api.Test
import java.time.Duration
import java.time.Instant
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class LoginThrottleTest {
    private val clock = MutableClock(Instant.parse("2026-12-07T10:00:00Z"))

    private fun throttle(maxEntries: Int = 10_000, ipMax: Int = 30) =
        LoginThrottle(LoginThrottleProperties(5, ipMax, Duration.ofMinutes(15), Duration.ofMinutes(15), maxEntries), clock)

    @Test
    fun `blocks the fifth failure for username and ip for 15 minutes`() {
        val t = throttle()
        repeat(4) { t.recordFailure("alice", "1.1.1.1") }
        assertNull(t.blockedFor("alice", "1.1.1.1"))
        t.recordFailure("alice", "1.1.1.1")
        val remaining = assertNotNull(t.blockedFor("alice", "1.1.1.1"))
        assertEquals(Duration.ofMinutes(15), remaining)
        clock.now = clock.now.plus(Duration.ofMinutes(14))
        assertEquals(Duration.ofMinutes(1), t.blockedFor("alice", "1.1.1.1"))
        clock.now = clock.now.plus(Duration.ofMinutes(2))
        assertNull(t.blockedFor("alice", "1.1.1.1"))
    }

    @Test
    fun `same username from another ip is not blocked`() {
        val t = throttle()
        repeat(5) { t.recordFailure("alice", "1.1.1.1") }
        assertNotNull(t.blockedFor("alice", "1.1.1.1"))
        assertNull(t.blockedFor("alice", "2.2.2.2"))
    }

    @Test
    fun `failures outside the window do not accumulate`() {
        val t = throttle()
        repeat(4) { t.recordFailure("alice", "1.1.1.1") }
        clock.now = clock.now.plus(Duration.ofMinutes(16))
        t.recordFailure("alice", "1.1.1.1")
        assertNull(t.blockedFor("alice", "1.1.1.1"))
    }

    @Test
    fun `success clears the username counter`() {
        val t = throttle()
        repeat(4) { t.recordFailure("alice", "1.1.1.1") }
        t.recordSuccess("alice", "1.1.1.1")
        repeat(4) { t.recordFailure("alice", "1.1.1.1") }
        assertNull(t.blockedFor("alice", "1.1.1.1"))
    }

    @Test
    fun `ip cap blocks any username from that ip`() {
        val t = throttle(ipMax = 30)
        for (i in 1..30) t.recordFailure("user$i", "9.9.9.9")
        assertNotNull(t.blockedFor("someone-new", "9.9.9.9"))
        assertNull(t.blockedFor("someone-new", "8.8.8.8"))
    }

    @Test
    fun `memory stays bounded`() {
        val t = throttle(maxEntries = 50)
        for (i in 1..500) t.recordFailure("name$i", "7.7.7.$i")
        assertTrue(t.size() <= 50, "size=${t.size()}")
    }
}
