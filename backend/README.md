# Smart Inventory — Backend

Kotlin + Spring Boot + PostgreSQL 16 + Flyway. Đợt 3.1: khung dự án, cấu hình, Flyway, role database.

- Phiên bản ứng viên: Spring Boot 4.2.0, Gradle 9.7.0, JDK 21, Kotlin plugin 2.4.21 (chưa khóa, xem `docs/05_batch_3_1_integration_guide.md`).
- Package gốc `com.smartinventory`, tổ chức theo tính năng.
- Flyway chạy bằng `smartinv_owner`, ứng dụng chạy bằng `smartinv_app` (xem `application.yml`, `docs/04_backend_technical_decisions.md`).
- Không có bí mật trong mã nguồn: cấu hình nhạy cảm đến từ biến môi trường (`.env.local.example` ở thư mục gốc).

## Lệnh thường dùng (PowerShell, từ thư mục gốc repo)

```powershell
.\ops\New-GradleWrapper.ps1        # một lần: cài Gradle 9.7.0, sinh wrapper
.\ops\Initialize-DevDatabase.ps1   # tạo role + database smartinv_dev (chạy lại an toàn)
.\ops\Test-Backend.ps1             # clean build + toàn bộ test (cần Docker)
.\ops\Start-Backend.ps1            # chạy ứng dụng trên http://localhost:8080
.\ops\Verify-MigrationHashes.ps1   # kiểm tra V1/V2 chưa bị sửa
```

## Cấu trúc

```
backend/
  build.gradle.kts, settings.gradle.kts, gradle.properties
  src/main/kotlin/com/smartinventory/
    SmartInventoryApplication.kt
    config/SecurityConfig.kt          # chỉ /actuator/health công khai; không người dùng mặc định
    error/ApiExceptionHandler.kt      # RFC 9457 (application/problem+json) + thuộc tính code
    error/SqlErrorMapper.kt           # SQLSTATE -> HTTP theo docs/03
    error/ProblemSupport.kt           # ghi problem+json ở tầng Security
    catalog/LocationEntity.kt         # entity chỉ đọc; Hibernate validate chạy sau Flyway
  src/main/resources/application.yml
  src/main/resources/db/migration/    # V1, V2 (đã khóa, KHÔNG sửa), V3 (role + GRANT)
  src/test/kotlin/...                 # unit test + integration test Testcontainers PostgreSQL 16
```

## Test

Mọi test (kể cả integration) nằm trong task `test`, nên `gradlew clean build` chạy hết. Integration test cần Docker.
Mỗi test class dùng database riêng; các test thay đổi role cấp cluster dùng container riêng.
