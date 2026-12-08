package com.smartinventory.common

/** Phản hồi phân trang dùng chung (trang đếm từ 0). */
class PageResponse<T>(val items: List<T>, val page: Int, val size: Int, val totalItems: Long) {
    val totalPages: Int = if (size <= 0) 0 else ((totalItems + size - 1) / size).toInt()
}
