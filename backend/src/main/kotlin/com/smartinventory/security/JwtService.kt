package com.smartinventory.security

import com.nimbusds.jose.JOSEException
import com.nimbusds.jose.JWSAlgorithm
import com.nimbusds.jose.JWSHeader
import com.nimbusds.jose.crypto.MACSigner
import com.nimbusds.jose.crypto.MACVerifier
import com.nimbusds.jwt.JWTClaimsSet
import com.nimbusds.jwt.SignedJWT
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Component
import java.text.ParseException
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.Base64
import java.util.Date

class IssuedToken(val token: String, val expiresAt: Instant)

/**
 * Cấp và kiểm tra access token JWT HS256.
 * - Token chỉ chứa `sub` (id người dùng), `iss`, `iat`, `exp`. Không có role: role luôn đọc từ database mỗi request.
 * - Kiểm tra: đúng 3 phần, thuật toán đúng HS256 (từ chối `none`, HS384, HS512...), chữ ký, issuer, thời hạn, `sub` là số.
 * - Mọi lỗi kiểm tra trả null; không ghi token hay lý do chi tiết vào log.
 * Secret: Base64 của >= 32 byte ngẫu nhiên (biến môi trường SI_JWT_SECRET); thiếu hoặc quá ngắn thì không khởi động.
 */
@Component
class JwtService(props: JwtProperties, private val clock: Clock) {
    private val log = LoggerFactory.getLogger(JwtService::class.java)
    private val key: ByteArray
    private val issuer: String = props.issuer
    private val ttl: Duration = props.ttl

    init {
        require(issuer.isNotBlank()) { "smartinventory.security.jwt.issuer không được để trống." }
        check(ttl >= MIN_TTL && ttl <= MAX_TTL) { "smartinventory.security.jwt.ttl phải từ 1 phút đến 8 giờ (đã duyệt: 8 giờ)." }
        key = decodeSecret(props.secret)
    }

    fun issue(userId: Long): IssuedToken {
        val now = Instant.now(clock)
        // JWT lưu thời điểm theo giây; làm tròn xuống để expiresAt trả cho client trùng claim `exp`
        val iat = Instant.ofEpochSecond(now.epochSecond)
        val exp = iat.plus(ttl)
        val claims = JWTClaimsSet.Builder()
            .issuer(issuer)
            .subject(userId.toString())
            .issueTime(Date.from(iat))
            .expirationTime(Date.from(exp))
            .build()
        val jwt = SignedJWT(JWSHeader.Builder(JWSAlgorithm.HS256).build(), claims)
        jwt.sign(MACSigner(key))
        return IssuedToken(jwt.serialize(), exp)
    }

    /** @return id người dùng nếu token hợp lệ, ngược lại null. */
    fun verify(token: String): Long? {
        if (token.isEmpty() || token.length > MAX_TOKEN_LENGTH) return null
        return try {
            val jwt = SignedJWT.parse(token)
            if (jwt.header.algorithm != JWSAlgorithm.HS256) return null
            if (!jwt.verify(MACVerifier(key))) return null
            val claims = jwt.jwtClaimsSet
            if (claims.issuer != issuer) return null
            val exp = claims.expirationTime ?: return null
            val iat = claims.issueTime ?: return null
            val now = Instant.now(clock)
            if (!now.isBefore(exp.toInstant())) return null
            if (iat.toInstant().isAfter(now.plus(CLOCK_SKEW))) return null
            val sub = claims.subject ?: return null
            sub.toLongOrNull()?.takeIf { it > 0 }
        } catch (e: ParseException) {
            null
        } catch (e: JOSEException) {
            null
        } catch (e: RuntimeException) {
            log.debug("Token bị từ chối do lỗi không mong đợi: {}", e.javaClass.simpleName)
            null
        }
    }

    companion object {
        const val MAX_TOKEN_LENGTH = 4096
        const val MIN_SECRET_BYTES = 32
        private val MIN_TTL: Duration = Duration.ofMinutes(1)
        private val MAX_TTL: Duration = Duration.ofHours(8)
        private val CLOCK_SKEW: Duration = Duration.ofSeconds(60)

        /** Giải mã và kiểm tra secret. Thông báo lỗi nêu tên biến môi trường nhưng không bao giờ in giá trị. */
        fun decodeSecret(secret: String): ByteArray {
            check(secret.isNotBlank()) {
                "Thiếu JWT secret: đặt biến môi trường SI_JWT_SECRET (Base64 của ít nhất 32 byte ngẫu nhiên). Không có secret mặc định."
            }
            val bytes = try {
                Base64.getDecoder().decode(secret.trim())
            } catch (e: IllegalArgumentException) {
                throw IllegalStateException("SI_JWT_SECRET không phải Base64 hợp lệ.")
            }
            check(bytes.size >= MIN_SECRET_BYTES) {
                "SI_JWT_SECRET quá ngắn: cần ít nhất $MIN_SECRET_BYTES byte (256 bit) sau khi giải mã Base64."
            }
            return bytes
        }
    }
}
