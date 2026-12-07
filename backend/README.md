# Smart Inventory — Backend

Kotlin + Spring Boot + PostgreSQL 16 + Flyway. Đợt 3.1: khung dự án, cấu hình, Flyway, role database. Đợt 3.2.1: xác thực JWT, bootstrap OWNER, đăng nhập, đổi mật khẩu.

- Phiên bản ứng viên: Spring Boot 4.2.0, Gradle 9.7.0, JDK 21, Kotlin plugin 2.4.21 (chưa khóa, xem `docs/05_batch_3_1_integration_guide.md`).
- Package gốc `com.smartinventory`, tổ chức theo tính năng.
- Flyway chạy bằng `smartinv_owner`, ứng dụng chạy bằng `smartinv_app` (xem `application.yml`, `docs/04_backend_technical_decisions.md`).
- Không có bí mật trong mã nguồn: cấu hình nhạy cảm đến từ biến môi trường (`.env.local.example` ở thư mục gốc).

## Lệnh thường dùng (PowerShell, từ thư mục gốc repo)

```powershell
.\ops\New-GradleWrapper.ps1        # một lần: cài Gradle 9.7.0, sinh wrapper
.\ops\Initialize-DevDatabase.ps1   # tạo role + database smartinv_dev (chạy lại an toàn)
.\ops\Test-Backend.ps1             # clean build + toàn bộ test (cần Docker)
.\ops\Start-Backend.ps1            # chạy ứng dụng (cổng mặc định 8080; đổi bằng SERVER_PORT trong .env.local, ví dụ 8081)
.\ops\Verify-MigrationHashes.ps1   # kiểm tra V1/V2/V3 chưa bị sửa
```

## Cấu trúc

```
backend/
  build.gradle.kts, settings.gradle.kts, gradle.properties
  src/main/kotlin/com/smartinventory/
    SmartInventoryApplication.kt
    config/SecurityConfig.kt          # công khai: /actuator/health, POST /api/auth/login; còn lại cần JWT
    config/AppConfig.kt               # Clock, BCrypt
    security/                         # JwtService, BearerAuthenticationFilter, LoginThrottle, CurrentUserReader
    auth/                             # POST /api/auth/login, GET /api/auth/me, POST /api/auth/change-password
    user/                             # UserEntity, bootstrap OWNER, UserAdminLock (khóa tư vấn quản trị người dùng)
    audit/                            # AuditService (audit_log, bắt buộc trong transaction)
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

## Cấu hình bắt buộc từ đợt 3.2.1

| Biến | Ý nghĩa |
|---|---|
| `SI_JWT_SECRET` | Base64 của >= 32 byte ngẫu nhiên. Không có mặc định; thiếu thì ứng dụng không khởi động |
| `SI_BOOTSTRAP_OWNER_USERNAME`, `_PASSWORD`, `_FULL_NAME` | Chỉ cần khi bảng `app_users` trống. Sau khi OWNER được tạo, xóa 3 biến này |
| `SERVER_PORT` | Tùy chọn, mặc định 8080 |

JWT: HS256, 8 giờ, không refresh token. Giới hạn đã biết: không thu hồi từng token; đổi hoặc đặt lại mật khẩu không vô hiệu token đã cấp (khóa tài khoản để chặn ngay); không có đăng xuất phía server.
