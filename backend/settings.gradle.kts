// Phiên bản plugin lấy từ gradle.properties tại đây (khối `plugins {}` trong build.gradle.kts không đọc được property của settings).
// Dùng providers.gradleProperty(...) thay cho `by settings` (cú pháp cũ bị Gradle 9.6 đánh dấu deprecated).
pluginManagement {
    val kotlinVersion = providers.gradleProperty("kotlinVersion").get()
    val springBootVersion = providers.gradleProperty("springBootVersion").get()
    plugins {
        kotlin("jvm") version kotlinVersion
        kotlin("plugin.spring") version kotlinVersion
        kotlin("plugin.jpa") version kotlinVersion
        id("org.springframework.boot") version springBootVersion
    }
}

rootProject.name = "smart-inventory-backend"
