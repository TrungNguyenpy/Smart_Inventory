# Smart Inventory — 05. Hướng dẫn tích hợp đợt 3.1

Trạng thái: **build và 53 test đã qua trên Windows của chủ dự án (07/12/2026); backend chạy trên `smartinv_dev`.** Đợt 3.1 COMPLETED: chủ dự án nghiệm thu 07/12/2026, commit `03b3b2c`.

## 1. Gói bàn giao

File mới: `backend/` (Gradle Kotlin DSL, source, test, V3), `ops/*.ps1`, `.env.local.example`, `.gitattributes`, `tests/v3-linux-reference/`, `docs/05_batch_3_1_integration_guide.md`.
File cập nhật: `.gitignore`, `PROJECT_PROGRESS.md`, `docs/04_backend_technical_decisions.md`.
Không có V1/V2 trong gói. File cần xóa: `docs/drafts/V3__app_role_and_grants.sql.draft` (đã thành `V3__app_role_and_grants.sql` thật).
Không có `gradle-wrapper.jar`, `gradlew`, `gradlew.bat`: sinh trên Windows bằng `ops\New-GradleWrapper.ps1` (mục 3).

## 2. Chuẩn bị (PowerShell 5.1, thư mục gốc repo `D:\University\Project\Smart_Inventory`)

```powershell
# 2.1 Giải nén gói vào thư mục gốc repo (không ghi đè V1/V2 vì gói không chứa chúng)
Expand-Archive -Path .\phase03_batch31.zip -DestinationPath . -Force
git rm docs/drafts/V3__app_role_and_grants.sql.draft

# 2.2 Kiểm tra hash V1/V2 TRƯỚC khi áp .gitattributes
.\ops\Verify-MigrationHashes.ps1

# 2.3 Áp .gitattributes rồi chuẩn hóa; V1/V2 không được xuất hiện trong git status
git add .gitattributes
git add --renormalize .
git status --short
.\ops\Verify-MigrationHashes.ps1       # kiểm tra lại SAU khi áp
```

Nếu `Verify-MigrationHashes.ps1` báo SAI: dừng, không chạy Flyway, gửi kết quả cho tôi.

## 3. Gradle Wrapper (một lần)

```powershell
.\ops\New-GradleWrapper.ps1
cd backend; .\gradlew.bat --version; cd ..
```
Script tải `gradle-9.7.0-bin.zip`, kiểm tra SHA-256 `84fbba45...873ae` trước khi giải nén vào `%USERPROFILE%\tools` (không sửa PATH), sinh wrapper trong thư mục tạm, in SHA-256 của `gradle-wrapper.jar` sinh ra (chưa có giá trị chính thức đã xác minh: đối chiếu với https://gradle.org/release-checksums/ mục 9.7.0; nếu có thì chạy lại với `-ExpectedWrapperJarSha256 <sha256>`) rồi chép vào `backend/`. `gradle-wrapper.properties` có `distributionSha256Sum`. Phải commit cả 4 file: `gradlew`, `gradlew.bat`, `gradle/wrapper/gradle-wrapper.jar`, `gradle/wrapper/gradle-wrapper.properties` (`.gitignore` đã không loại jar).

## 4. Cấu hình và database development

```powershell
Copy-Item .env.local.example .env.local
# Điền SI_DB_FLYWAY_PASSWORD và SI_DB_APP_PASSWORD (>= 16 ký tự ASCII, khác nhau). Gợi ý sinh mật khẩu:
$b = New-Object byte[] 24; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b).Replace('+','A').Replace('/','B').Replace('=','')
# Kiểm tra SI_PG_ADMIN_USER (mặc định postgres) đúng với POSTGRES_USER của container smart-inv-pg
.\ops\Initialize-DevDatabase.ps1
```
Script không xóa/ghi đè database, không đụng `smartinv`, `smartinv_test`, `smartinv_upgrade`, không đổi mật khẩu role đã có, chỉ thu CONNECT/TEMPORARY của PUBLIC trên `smartinv_dev`.

## 5. Build và test

```powershell
.\ops\Test-Backend.ps1      # cần Docker Desktop chạy; lần đầu kéo image postgres:16
```
Chạy `gradlew clean build` (toàn bộ unit + integration test), kiểm tra hash V1/V2 trước và sau.

## 6. Chạy ứng dụng và kiểm tra

```powershell
.\ops\Start-Backend.ps1
# cửa sổ khác:
Invoke-RestMethod http://localhost:8080/actuator/health       # {"status":"UP"}
curl.exe -i http://localhost:8080/api/x                         # 401, application/problem+json
docker exec -i smart-inv-pg psql -U postgres -d smartinv_dev -c "SELECT version, installed_by, success FROM flyway_schema_history ORDER BY installed_rank"
```
Mong đợi: 3 dòng (1, 2, 3), `installed_by = smartinv_owner`, `success = t`. Khởi động lại ứng dụng: Flyway validate, không migrate lại.

## 7. Checklist nghiệm thu 3.1

| # | Điều kiện | Cách kiểm |
|---|---|---|
| 1 | `.\ops\Test-Backend.ps1` xanh, báo cáo liệt kê đủ lớp test | Mở `backend\build\reports\tests\test\index.html` |
| 2 | Hash V1/V2 khớp trước và sau tích hợp | `Verify-MigrationHashes.ps1` |
| 3 | Flyway migrate lần đầu trên `smartinv_dev` rồi validate lần sau | Mục 6 |
| 4 | Health chỉ trả `status`; đường khác trả 401 problem+json | Mục 6 |
| 5 | Ứng dụng kết nối bằng `smartinv_app`, Flyway bằng `smartinv_owner` | `RoleIsolationIT`, `ApplicationIT`, bảng `flyway_schema_history` |
| 6 | SI001 xuất hiện khi ghi trực tiếp sổ cái bằng `smartinv_app` | `RoleIsolationIT` |
| 7 | Không có bí mật trong git | `git grep -n -i "password" -- . ":!docs" ":!*.md"` chỉ ra tên biến, không ra giá trị |
| 8 | Không có dòng "Using generated security password" trong log khởi động | Quan sát log |

## 8. Đã chạy / chưa chạy (trung thực)

| Hạng mục | Trạng thái |
|---|---|
| `V3` và bộ SQL tham khảo (3 kịch bản × 60 ca smoke, 44 ca ma trận lỗi) | ĐÃ CHẠY bằng psql trên PostgreSQL 16.15 Linux, đều qua |
| V3 qua parser của Flyway | ĐÃ CHẠY (Testcontainers và `smartinv_dev`) |
| Biên dịch Kotlin, `gradlew clean build` | ĐÃ CHẠY, BUILD SUCCESSFUL |
| Unit test, integration test Testcontainers | ĐÃ CHẠY, 53 test, 0 fail |
| Script PowerShell (`preflight`, `New-GradleWrapper`, `Initialize-DevDatabase`, `Test-Backend`, `Start-Backend`) | ĐÃ CHẠY trên Windows PowerShell 5.1 |
| Boot 4.2.0 + Kotlin 2.4.21 + Gradle 9.7.0 | ĐÃ CHẠY thành công |
| SHA-256 `gradle-wrapper.jar` Gradle 9.7.0 | ĐÃ XÁC MINH khớp gradle.org/release-checksums |
| Khởi động lại backend, không lỗi checksum | ĐÃ CHẠY |

Ghi chú lịch sử: rủi ro biên dịch lần đầu (nơi dễ sai vì dựa vào tài liệu, chưa kiểm bằng compiler): tên artifact `spring-boot-starter-webmvc`, `spring-boot-starter-flyway`; gói `org.testcontainers.postgresql.PostgreSQLContainer` và `org.springframework.boot.test.web.server.LocalServerPort` (Boot 4/Testcontainers 2); chữ ký `handleExceptionInternal` trong `ApiExceptionHandler`; `@Immutable` entity qua `ddl-auto=validate` (kiểu `text` so với String). Nếu lỗi, gửi nguyên văn thông báo lỗi và tôi sửa theo từng điểm, không đổi kiến trúc.

## 9. Các điểm cố ý (đã chốt)

- `document_lines` chỉ SELECT, INSERT: phiếu DRAFT sai thì hủy và tạo lại; nghiệp vụ ghi sổ ngay tạo DRAFT, dòng phiếu và ghi sổ trong cùng một transaction.
- V3 thu CONNECT/TEMPORARY của PUBLIC chỉ trên database Smart Inventory.
- `expected_orders`: cột `expected_date` được cấp UPDATE; quy tắc OWNER/MANAGER, chỉ đơn `OPEN`, ghi audit ngày cũ/mới/người thực hiện, không đổi `ordered_qty`/`received_qty` do Backend đảm bảo ở đợt 3.5 (DB chỉ giới hạn theo cột).
- V3 không chạy lại được trên database đã áp V3 (kiểm tra "chưa có quyền cấp sẵn"); Flyway chỉ chạy một lần.
- Chưa có JWT, chưa có logic nghiệp vụ: thuộc 3.2 trở đi.
