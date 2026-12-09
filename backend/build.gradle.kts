import org.springframework.boot.gradle.plugin.SpringBootPlugin

plugins {
    kotlin("jvm")
    kotlin("plugin.spring")
    kotlin("plugin.jpa")
    id("org.springframework.boot")
}

group = "com.smartinventory"
version = "0.1.0-SNAPSHOT"

repositories {
    mavenCentral()
}

kotlin {
    jvmToolchain(21)
}

allOpen {
    annotation("jakarta.persistence.Entity")
}

dependencies {
    // Phiên bản các thư viện do BOM của Spring Boot quản lý, không khai báo số phiên bản ở đây.
    implementation(platform(SpringBootPlugin.BOM_COORDINATES))

    implementation("org.springframework.boot:spring-boot-starter-webmvc")
    implementation("org.springframework.boot:spring-boot-starter-security")
    implementation("org.springframework.boot:spring-boot-starter-actuator")
    implementation("org.springframework.boot:spring-boot-starter-data-jpa")
    implementation("org.springframework.boot:spring-boot-starter-validation")
    implementation("org.springframework.boot:spring-boot-starter-flyway")
    implementation("org.flywaydb:flyway-database-postgresql")
    implementation("org.jetbrains.kotlin:kotlin-reflect")
    implementation("org.postgresql:postgresql")
    // JWT HS256 (đợt 3.2.1). Phiên bản do BOM Spring Boot quản lý, không khai báo số phiên bản.
    implementation("org.springframework.security:spring-security-oauth2-jose")

    testImplementation("org.springframework.boot:spring-boot-starter-test")
    testImplementation("org.jetbrains.kotlin:kotlin-test-junit5")
    testImplementation("org.testcontainers:testcontainers-junit-jupiter")
    testImplementation("org.testcontainers:testcontainers-postgresql")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

// Chỉ định lớp main một cách tường minh để bootJar không phụ thuộc vào việc quét thư mục classes
// (lần chạy `gradlew clean build` đôi khi báo "Main class name has not been configured and it could not be resolved").
springBoot {
    mainClass.set("com.smartinventory.SmartInventoryApplicationKt")
}

tasks.withType<Test> {
    useJUnitPlatform()
    // Toàn bộ test (kể cả integration test dùng Testcontainers) chạy trong task `test`,
    // nên `gradlew clean build` luôn chạy hết. Cần Docker đang chạy.
    testLogging {
        events("passed", "skipped", "failed")
        showStandardStreams = false
    }
}
