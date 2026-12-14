package com.smartinventory.security

import com.smartinventory.support.ApiFixture
import com.smartinventory.support.SharedCluster
import com.smartinventory.support.TestHttp
import com.smartinventory.support.TestSecrets
import com.smartinventory.support.appProperties
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.beans.factory.annotation.Qualifier
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping
import java.net.http.HttpResponse
import kotlin.test.assertContains
import kotlin.test.assertEquals

/**
 * Ma trận quyền toàn Backend (3.5.5a, docs/01 mục 2). Bảng [MATRIX] phải khớp đúng danh sách endpoint ứng dụng đăng ký:
 * thêm endpoint mà chưa khai quyền ở đây thì test đỏ. Chỉ kiểm tầng phân quyền: yêu cầu dùng id không tồn tại và body rỗng
 * nên không ghi dữ liệu nghiệp vụ.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class RoleMatrixIT {
    private enum class Access(val roles: Set<String>) {
        PUBLIC(setOf("OWNER", "MANAGER", "STAFF")),
        ANY(setOf("OWNER", "MANAGER", "STAFF")),
        MANAGER(setOf("OWNER", "MANAGER")),
        OWNER(setOf("OWNER")),
    }

    companion object {
        private const val DB = "si_role_matrix"
        private val SECRET = TestSecrets.jwtSecret()

        @JvmStatic
        @DynamicPropertySource
        fun properties(registry: DynamicPropertyRegistry) {
            val c = SharedCluster.cluster
            c.createDatabase(DB)
            appProperties(c, DB, SECRET).forEach { (k, v) -> registry.add(k) { v } }
        }

        private fun of(access: Access, vararg endpoints: String) = endpoints.map { it to access }

        private val MATRIX: Map<String, Access> = (
            of(Access.PUBLIC, "POST /api/auth/login") +
                of(
                    Access.ANY,
                    "GET /api/auth/me", "POST /api/auth/change-password",
                    "GET /api/locations", "GET /api/locations/{id}",
                    "GET /api/skus", "GET /api/skus/{id}", "GET /api/skus/{id}/units",
                    "GET /api/suppliers", "GET /api/suppliers/{id}",
                    "GET /api/alerts",
                    "GET /api/documents", "GET /api/documents/{id}", "POST /api/documents/{id}/cancel",
                    "GET /api/expected-orders", "GET /api/expected-orders/{id}",
                    "GET /api/inventory/stock", "GET /api/inventory/lots", "GET /api/inventory/movements",
                    "POST /api/receipts", "POST /api/receipts/preview",
                    "POST /api/issues", "POST /api/issues/preview",
                    "POST /api/wastes", "POST /api/wastes/preview",
                    "GET /api/stocktakes/{id}", "POST /api/stocktakes/{id}/counts", "GET /api/stocktakes/{id}/counts",
                ) +
                of(
                    Access.MANAGER,
                    "POST /api/skus", "PUT /api/skus/{id}", "POST /api/skus/{id}/activate", "POST /api/skus/{id}/deactivate",
                    "POST /api/skus/{id}/units",
                    "POST /api/suppliers", "PUT /api/suppliers/{id}", "POST /api/suppliers/{id}/activate", "POST /api/suppliers/{id}/deactivate",
                    "POST /api/imports/skus", "POST /api/imports/skus/preview", "POST /api/imports/openings", "POST /api/imports/openings/preview",
                    "POST /api/openings",
                    "POST /api/reversals", "POST /api/reversals/{id}/approve",
                    "POST /api/stocktakes", "POST /api/stocktakes/{id}/approve",
                    "GET /api/replenishment/suggestions", "GET /api/replenishment/suggestions/{skuId}",
                    "POST /api/expected-orders", "POST /api/expected-orders/{id}/reschedule", "POST /api/expected-orders/{id}/close",
                    "GET /api/audit-logs",
                ) +
                of(
                    Access.OWNER,
                    "GET /api/users", "GET /api/users/{id}", "POST /api/users", "PATCH /api/users/{id}", "PUT /api/users/{id}/role",
                    "POST /api/users/{id}/activate", "POST /api/users/{id}/deactivate", "POST /api/users/{id}/reset-password",
                )
            ).toMap()
    }

    @Autowired
    @Qualifier("requestMappingHandlerMapping")
    private lateinit var mappings: RequestMappingHandlerMapping

    @LocalServerPort
    private var port: Int = 0
    private val f by lazy { ApiFixture(SharedCluster.cluster, DB, TestHttp(port)) }

    private fun call(endpoint: String, token: String?): HttpResponse<String> {
        val (method, pattern) = endpoint.split(' ')
        val path = pattern.replace(Regex("\\{[^}]+}"), "999999999")
        return f.http.send(method, path, if (method == "GET") null else "{}", token)
    }

    private fun assertProblem(r: HttpResponse<String>, status: Int, code: String, what: String) {
        assertEquals(status, r.statusCode(), "$what: ${r.body()}")
        assertContains(r.headers().firstValue("Content-Type").orElse(""), "application/problem+json")
        assertContains(r.body(), "\"code\":\"$code\"")
        assertContains(r.body(), "\"requestId\"")
    }

    @Test
    fun `every application endpoint is declared in the matrix`() {
        val registered = mappings.handlerMethods
            .filter { it.value.beanType.name.startsWith("com.smartinventory.") }
            .flatMap { (info, _) -> info.methodsCondition.methods.flatMap { m -> info.patternValues.map { "${m.name} $it" } } }
            .toSet()
        assertEquals(emptyList(), (registered - MATRIX.keys).sorted(), "endpoint chưa khai quyền")
        assertEquals(emptyList(), (MATRIX.keys - registered).sorted(), "ma trận khai endpoint không tồn tại")
    }

    @Test
    fun `without a token only login is reachable`() {
        for ((endpoint, access) in MATRIX) {
            val r = call(endpoint, null)
            if (access == Access.PUBLIC) {
                check(r.statusCode() != 401 && r.statusCode() != 403 && r.statusCode() < 500) { "$endpoint: ${r.statusCode()} ${r.body()}" }
            } else {
                assertProblem(r, 401, "UNAUTHENTICATED", endpoint)
            }
        }
    }

    @Test
    fun `each role gets 403 exactly on the endpoints it may not use`() {
        val wrong = ArrayList<String>()
        for (role in listOf("OWNER", "MANAGER", "STAFF")) {
            val token = f.token(role)
            for ((endpoint, access) in MATRIX) {
                val r = call(endpoint, token)
                if (role in access.roles) {
                    if (r.statusCode() == 401 || r.statusCode() == 403 || r.statusCode() >= 500) wrong.add("$role được phép $endpoint: ${r.statusCode()}")
                } else {
                    assertProblem(r, 403, "FORBIDDEN", "$role $endpoint")
                }
            }
        }
        assertEquals(emptyList(), wrong)
    }
}
