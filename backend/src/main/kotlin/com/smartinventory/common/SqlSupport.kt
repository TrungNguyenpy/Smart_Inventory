package com.smartinventory.common

import com.smartinventory.error.FieldViolation
import org.springframework.jdbc.core.simple.JdbcClient
import java.sql.ResultSet

/** Phân trang chung: trang đếm từ 0, kích thước 1-100. */
object Paging {
    const val MAX_SIZE = 100

    fun violations(page: Int, size: Int): List<FieldViolation> {
        val out = ArrayList<FieldViolation>()
        if (page < 0) out.add(FieldViolation("page", "phải >= 0"))
        if (size < 1 || size > MAX_SIZE) out.add(FieldViolation("size", "phải từ 1 đến $MAX_SIZE"))
        return out
    }
}

object SqlSupport {
    /** Thoát ký tự đặc biệt của LIKE (ESCAPE '\') để tìm kiếm là chuỗi con theo nghĩa đen. */
    fun escapeLike(s: String): String = s.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")

    fun bind(spec: JdbcClient.StatementSpec, params: Map<String, Any>): JdbcClient.StatementSpec {
        var s = spec
        params.forEach { (k, v) -> s = s.param(k, v) }
        return s
    }
}

fun ResultSet.intOrNull(column: String): Int? = getInt(column).let { if (wasNull()) null else it }
fun ResultSet.longOrNull(column: String): Long? = getLong(column).let { if (wasNull()) null else it }
