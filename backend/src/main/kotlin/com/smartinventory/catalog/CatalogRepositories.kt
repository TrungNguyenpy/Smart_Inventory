package com.smartinventory.catalog

import org.springframework.data.jpa.repository.JpaRepository

interface SupplierRepository : JpaRepository<SupplierEntity, Long> {
    fun findByName(name: String): SupplierEntity?
}

interface SkuRepository : JpaRepository<SkuEntity, Long> {
    fun findByCode(code: String): SkuEntity?
}

interface SkuUnitRepository : JpaRepository<SkuUnitEntity, Long>
