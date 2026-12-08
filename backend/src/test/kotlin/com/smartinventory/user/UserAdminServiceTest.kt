package com.smartinventory.user

import com.smartinventory.common.PageResponse
import kotlin.test.Test
import kotlin.test.assertEquals

class UserAdminServiceTest {
    @Test
    fun `like wildcards are escaped so search is a literal substring`() {
        assertEquals("a\\%b\\_c\\\\d", UserAdminService.escapeLike("a%b_c\\d"))
        assertEquals("nguyen", UserAdminService.escapeLike("nguyen"))
    }

    @Test
    fun `page response computes total pages`() {
        assertEquals(0, PageResponse(emptyList<Int>(), 0, 20, 0).totalPages)
        assertEquals(1, PageResponse(listOf(1), 0, 20, 20).totalPages)
        assertEquals(2, PageResponse(listOf(1), 0, 20, 21).totalPages)
    }
}
