// Phiên bản plugin lấy từ gradle.properties tại đây (khối `plugins {}` trong build.gradle.kts không đọc được `settings`).
pluginManagement {
    val kotlinVersion: String by settings
    val springBootVersion: String by settings
    plugins {
        kotlin("jvm") version kotlinVersion
        kotlin("plugin.spring") version kotlinVersion
        kotlin("plugin.jpa") version kotlinVersion
        id("org.springframework.boot") version springBootVersion
    }
}

rootProject.name = "smart-inventory-backend"
