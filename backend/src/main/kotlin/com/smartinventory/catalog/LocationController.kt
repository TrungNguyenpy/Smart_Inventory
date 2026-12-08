package com.smartinventory.catalog

import com.smartinventory.common.PageResponse
import com.smartinventory.common.Paging
import com.smartinventory.error.Problems
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController

/**
 * Địa điểm: CHỈ ĐỌC (smartinv_app chỉ có SELECT trên `locations`; giao diện một kho `MAIN`). Mọi vai trò đã đăng nhập được đọc.
 */
@RestController
@RequestMapping("/api/locations")
class LocationController(private val jdbc: JdbcClient) {

    @GetMapping
    fun list(@RequestParam(defaultValue = "0") page: Int, @RequestParam(defaultValue = "20") size: Int): PageResponse<LocationView> {
        val v = Paging.violations(page, size)
        if (v.isNotEmpty()) throw Problems.validation(v)
        val total = jdbc.sql("SELECT count(*) FROM locations").query { rs, _ -> rs.getLong(1) }.single()
        val items = jdbc.sql("SELECT id, code, name FROM locations ORDER BY code, id LIMIT :limit OFFSET :offset")
            .param("limit", size).param("offset", page.toLong() * size)
            .query { rs, _ -> LocationView(rs.getLong("id"), rs.getString("code"), rs.getString("name")) }.list()
        return PageResponse(items, page, size, total)
    }

    @GetMapping("/{id}")
    fun get(@PathVariable id: Long): LocationView =
        jdbc.sql("SELECT id, code, name FROM locations WHERE id = :id").param("id", id)
            .query { rs, _ -> LocationView(rs.getLong("id"), rs.getString("code"), rs.getString("name")) }
            .optional().orElseThrow { Problems.notFound("địa điểm") }
}
