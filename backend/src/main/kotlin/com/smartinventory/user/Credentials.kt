package com.smartinventory.user

import com.smartinventory.error.FieldViolation
import java.nio.charset.StandardCharsets
import java.util.Locale

object UsernamePolicy {
    private val PATTERN = Regex("^[a-z0-9][a-z0-9._-]{2,49}$")

    /** Chuẩn hóa: cắt khoảng trắng hai đầu và chuyển chữ thường (database phân biệt hoa thường, nên chuẩn hóa ở Backend). */
    fun normalize(raw: String): String = raw.trim().lowercase(Locale.ROOT)

    fun isValid(normalized: String): Boolean = PATTERN.matches(normalized)
}

/**
 * Chính sách mật khẩu khi tạo hoặc đổi (không áp lúc đăng nhập):
 * 12-72 byte UTF-8 (BCrypt chỉ dùng 72 byte đầu nên mật khẩu dài hơn bị từ chối), không toàn khoảng trắng, khác username.
 */
object PasswordPolicy {
    const val MIN_LENGTH = 12
    const val MAX_BYTES = 72

    fun byteLength(password: String): Int = password.toByteArray(StandardCharsets.UTF_8).size

    /** @return các vi phạm (thông báo không chứa giá trị mật khẩu). Danh sách rỗng nghĩa là hợp lệ. */
    fun violations(field: String, password: String, normalizedUsername: String?): List<FieldViolation> {
        val out = ArrayList<FieldViolation>()
        if (password.isBlank()) {
            out.add(FieldViolation(field, "không được để trống"))
            return out
        }
        if (password.length < MIN_LENGTH) out.add(FieldViolation(field, "cần ít nhất $MIN_LENGTH ký tự"))
        if (byteLength(password) > MAX_BYTES) out.add(FieldViolation(field, "tối đa $MAX_BYTES byte (UTF-8)"))
        if (normalizedUsername != null && password.trim().lowercase(Locale.ROOT) == normalizedUsername) {
            out.add(FieldViolation(field, "không được trùng tên đăng nhập"))
        }
        return out
    }
}
