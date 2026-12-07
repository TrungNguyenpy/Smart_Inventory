package com.smartinventory.catalog

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.Id
import jakarta.persistence.Table
import org.hibernate.annotations.Immutable

/**
 * Entity chỉ đọc cho bảng `locations` (smartinv_app chỉ có quyền SELECT).
 * Ở đợt 3.1 entity này còn một vai trò kỹ thuật: Hibernate `ddl-auto=validate` đối chiếu bảng với schema do Flyway tạo,
 * nên context chỉ khởi động được khi Flyway đã chạy xong trước Hibernate.
 */
@Entity
@Immutable
@Table(name = "locations")
class LocationEntity(
    @Id
    @Column(name = "id", nullable = false, updatable = false)
    val id: Long = 0,

    @Column(name = "code", nullable = false, updatable = false)
    val code: String = "",

    @Column(name = "name", nullable = false, updatable = false)
    val name: String = "",
)
