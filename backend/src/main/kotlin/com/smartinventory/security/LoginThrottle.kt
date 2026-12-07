package com.smartinventory.security

import org.springframework.stereotype.Component
import java.time.Clock
import java.time.Duration
import java.util.concurrent.ConcurrentHashMap

/**
 * Giới hạn đăng nhập thất bại, lưu trong bộ nhớ (không cần migration, quyết định D3).
 * - Khóa 1: (username, IP). `maxFailures` lần sai trong `window` thì chặn `lockDuration`.
 * - Khóa 2: chỉ IP, trần `ipMaxFailures` lần trong cùng cửa sổ.
 * - Đăng nhập đúng xóa bộ đếm của khóa (username, IP).
 * Vì khóa 1 gồm IP, kẻ tấn công từ một IP không khóa được tài khoản khi người dùng thật đăng nhập từ IP khác.
 * Giới hạn đã biết: bộ đếm mất khi khởi động lại và mỗi instance đếm riêng. Số khóa bị chặn trên [maxEntries].
 */
@Component
class LoginThrottle(private val props: LoginThrottleProperties, private val clock: Clock) {

    private class Entry(var count: Int, var windowStart: Long, var blockedUntil: Long)

    private val entries = ConcurrentHashMap<String, Entry>()

    /** @return thời gian còn bị chặn, hoặc null nếu được phép thử. */
    fun blockedFor(username: String, ip: String): Duration? {
        val now = clock.millis()
        val remaining = maxOf(remaining(userKey(username, ip), now), remaining(ipKey(ip), now))
        return if (remaining > 0) Duration.ofMillis(remaining) else null
    }

    fun recordFailure(username: String, ip: String) {
        val now = clock.millis()
        bump(userKey(username, ip), props.maxFailures, now)
        bump(ipKey(ip), props.ipMaxFailures, now)
    }

    fun recordSuccess(username: String, ip: String) {
        entries.remove(userKey(username, ip))
    }

    internal fun size(): Int = entries.size

    private fun remaining(key: String, now: Long): Long {
        val e = entries[key] ?: return 0
        synchronized(e) { return e.blockedUntil - now }
    }

    private fun bump(key: String, limit: Int, now: Long) {
        if (entries.size >= props.maxEntries) evict(now)
        val e = entries.computeIfAbsent(key) { Entry(0, now, 0) }
        synchronized(e) {
            if (now - e.windowStart > props.window.toMillis() && e.blockedUntil <= now) {
                e.count = 0
                e.windowStart = now
            }
            e.count++
            if (e.count >= limit) e.blockedUntil = now + props.lockDuration.toMillis()
        }
    }

    /** Xóa các khóa đã hết hạn; nếu vẫn đầy thì bỏ bớt khoảng 10% để bộ nhớ luôn bị chặn trên. */
    private fun evict(now: Long) {
        val windowMs = props.window.toMillis()
        entries.entries.removeIf { (_, e) -> synchronized(e) { e.blockedUntil <= now && now - e.windowStart > windowMs } }
        if (entries.size >= props.maxEntries) {
            var toDrop = maxOf(1, props.maxEntries / 10)
            val it = entries.entries.iterator()
            while (it.hasNext() && toDrop > 0) {
                it.next()
                it.remove()
                toDrop--
            }
        }
    }

    private fun userKey(username: String, ip: String) = "u:" + username.take(100) + "|" + ip
    private fun ipKey(ip: String) = "ip:$ip"
}
