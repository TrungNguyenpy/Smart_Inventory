# Smart Inventory — 06. Hướng dẫn tích hợp đợt 3.2.1 (Foundation Cleanup & Authentication)

Trạng thái: **COMPLETED**: chủ dự án nghiệm thu 07/12/2026 trên Windows (115 test PASSED, API thật PASS). Các mục "CHƯA CHẠY" bên dưới là trạng thái lúc bàn giao, giữ lại làm lịch sử.

## 1. Đã chạy / chưa chạy

| Việc | Trạng thái |
|---|---|
| Kiểm cú pháp Kotlin bằng kotlinc 2.2.21 (không có thư viện) | ĐÃ CHẠY: không có lỗi cú pháp. Không bắt được lỗi kiểu, lỗi API Spring/Nimbus |
| `gradlew build` + 115 test | ĐÃ CHẠY trên Windows (chủ dự án, 07/12/2026): BUILD SUCCESSFUL, 115 test PASSED. Còn lại: thử API thủ công (mục 7) và nghiệm thu |
| 53 test cũ | CHƯA CHẠY sau thay đổi. Sửa test cũ: `SqlErrorMapperTest` (hằng HTTP 422), `ApplicationIT` (thêm JWT secret + bootstrap). Không xóa, không `@Disabled` test nào |
| 62 test mới (13 `JwtServiceTest`, 6 `LoginThrottleTest`, 2 `BearerTokenParsingTest`, 7 `CredentialsTest`, 3 `MiniJsonTest`, 2 `ApiExceptionTest`, 14 `AuthenticationIT`, 7 `OwnerBootstrapIT`, 7 `UserAdminLockIT`, 1 `AuditFailureRollbackIT`) | CHƯA CHẠY. Dự kiến tổng 115 test, 0 bị bỏ qua |
| Hash V1/V2 | Đã kiểm tra bằng `git hash-object` trên bản clone từ GitHub (khớp). V3: blob `7b464b3a8e8ee97f0228614b964a44a7bf6d4651`, SHA-256 `bdc95680fbc71c1d8d8f2047442bffbce9c5411d78af15f13d4a9e7aa30cb1ba` tính trên Linux; CHỜ chủ dự án đối chiếu trên Windows |
| `ops\*.ps1`, lệnh PowerShell trong tài liệu này | CHƯA CHẠY trên Windows |
| API bằng `curl.exe` / `Invoke-RestMethod` | CHƯA CHẠY |

Các điểm có rủi ro biên dịch cao nhất (nếu build lỗi, gửi nguyên văn lỗi cho mình; đây là các chỗ nghi ngờ trước):
1. `settings.gradle.kts`: `providers.gradleProperty(...)` trong `pluginManagement`. Nếu Gradle báo không thấy `providers`, thay bằng `settings.providers.gradleProperty(...)`.
2. `build.gradle.kts`: ĐÃ XẢY RA và đã sửa: `com.nimbusds:nimbus-jose-jwt` không có phiên bản trong BOM; đã chuyển sang `org.springframework.security:spring-security-oauth2-jose`.
3. `HttpStatus.UNPROCESSABLE_CONTENT` (tên thay cho hằng deprecated). Nếu không tồn tại ở Spring Framework của Boot 4.2.0, báo lại.
4. `ApiExceptionHandler.handleMethodArgumentNotValid` (override): chữ ký theo Spring Framework 6/7.
5. `spring-boot-starter-validation` (tên starter trong Boot 4).
6. Entity JPA khai báo thuộc tính trong thân lớp để annotation chắc chắn áp lên field, vì đã bỏ cờ `-Xannotation-default-target=param-property` (`LocationEntity` vẫn đặt annotation trên tham số constructor; nếu Hibernate `validate` báo thiếu cột của `locations` sau khi bỏ cờ, hãy báo lại).

## 2. Nội dung gói `phase03_batch321.zip`

File mới (backend/src/main/kotlin/com/smartinventory/): `audit/AuditService.kt`, `audit/MiniJson.kt`, `auth/AuthController.kt`, `auth/AuthDtos.kt`, `auth/AuthService.kt`, `config/AppConfig.kt`, `error/ApiException.kt`, `security/AuthenticatedUser.kt`, `security/BearerAuthenticationFilter.kt`, `security/CurrentUserReader.kt`, `security/JwtService.kt`, `security/LoginThrottle.kt`, `security/SecurityProperties.kt`, `user/BootstrapProperties.kt`, `user/Credentials.kt`, `user/OwnerBootstrapRunner.kt`, `user/OwnerBootstrapService.kt`, `user/Role.kt`, `user/UserAdminLock.kt`, `user/UserEntity.kt`, `user/UserRepository.kt`.
File test mới: xem bảng mục 1 và `support/AppTestSupport.kt`.
File sửa: `backend/build.gradle.kts`, `backend/settings.gradle.kts`, `backend/README.md`, `backend/src/main/resources/application.yml`, `SmartInventoryApplication.kt`, `config/SecurityConfig.kt`, `error/ApiExceptionHandler.kt`, `error/SqlErrorMapper.kt`, `SqlErrorMapperTest.kt`, `ApplicationIT.kt`, `.env.local.example`, `.gitattributes`, `PROJECT_PROGRESS.md`, `docs/04_backend_technical_decisions.md`, `docs/06_batch_3_2_1_integration_guide.md`, `ops/Start-Backend.ps1`, `ops/Test-Backend.ps1`, `ops/Verify-MigrationHashes.ps1`.
Không có V1/V2/V3, không có `.env.local`, không có `gradle-wrapper`.

## 3. Thiết kế tóm tắt

- **Token:** JWT HS256, claim `sub` (id), `iss`, `iat`, `exp` (8 giờ). Từ chối `alg=none`, HS384/512, sai issuer, hết hạn, `sub` không phải số dương. Không có role trong token.
- **Mỗi request đã có Bearer token:** `BearerAuthenticationFilter` giải mã, rồi `CurrentUserReader` đọc `id, username, full_name, role` từ `app_users WHERE is_active` (không đọc `password_hash`). Khóa tài khoản hoặc đổi role có hiệu lực ngay. Tài khoản bị khóa, token hết hạn hoặc sai: 401 `UNAUTHENTICATED`.
- **Login:** `POST /api/auth/login`. Sai mật khẩu, không có user, user bị khóa: cùng một 401 `INVALID_CREDENTIALS`; luôn chạy một lần BCrypt (hash giả khi không có user). Quá 5 lần sai trong 15 phút theo (username, IP) hoặc 30 lần theo IP: 429 `LOGIN_THROTTLED` + `Retry-After`.
- **Đổi mật khẩu:** `POST /api/auth/change-password` (mọi vai trò): cần mật khẩu hiện tại (sai: 422 `INVALID_CURRENT_PASSWORD`, tính vào bộ đếm thất bại), mật khẩu mới theo chính sách 12-72 byte. Cập nhật bằng JPA và ghi audit bằng JdbcClient trong cùng transaction; audit lỗi thì mật khẩu không đổi (có test `AuditFailureRollbackIT`).
- **Bootstrap OWNER:** `OwnerBootstrapRunner` (sau Flyway và Hibernate). Một transaction: khóa tư vấn dùng chung với quản trị người dùng, đếm mọi dòng `app_users`, nếu trống thì tạo OWNER (BCrypt) và ghi audit `USER/BOOTSTRAP`. DB trống mà thiếu cấu hình: ứng dụng dừng, thông báo nêu tên biến, không in giá trị.
- **`UserAdminLock`:** `acquire()` và `acquireAndRequireOwner(actorId)` (lấy khóa rồi đọc lại actor: không hoạt động 401, không phải OWNER 403). 3.2.2 bắt buộc dùng theo thứ tự: khóa, kiểm tra lại actor, đọc đối tượng, kiểm tra quy tắc, ghi, audit. Có test actor bị hạ quyền trong lúc chờ khóa.
- **Giới hạn đã ghi:** không thu hồi từng token; đổi mật khẩu không vô hiệu token cũ (tối đa 8 giờ; khóa tài khoản để chặn ngay); không đăng xuất phía server; bộ đếm đăng nhập trong bộ nhớ (mất khi restart, mỗi instance đếm riêng).
- **Thư viện:** không thêm thư viện JSON (audit dùng `MiniJson`); DTO là lớp thường có giá trị mặc định nên không cần `jackson-module-kotlin`.

## 4. Tích hợp (PowerShell 5.1, thư mục gốc repo `D:\University\Project\Smart_Inventory`)

```powershell
# 4.1 Kiểm tra repo sạch và đang ở main
git status --short
git switch main

# 4.2 Hash V3 (so với 7b464b3a8e8ee97f0228614b964a44a7bf6d4651) và V1/V2; gửi mình kết quả
git hash-object backend/src/main/resources/db/migration/V3__app_role_and_grants.sql
.\ops\Verify-MigrationHashes.ps1

# 4.3 Giải nén gói (không ghi đè .env.local vì gói không chứa file này)
Expand-Archive -Path .\phase03_batch321.zip -DestinationPath . -Force
git status --short

# 4.4 Kiểm tra lại hash sau khi giải nén (V1/V2/V3 không được thay đổi)
.\ops\Verify-MigrationHashes.ps1
```
Nếu 4.2 cho hash V3 khác giá trị trên, dừng và gửi kết quả; script mới sẽ báo SAI cho V3 cho đến khi hai bên thống nhất.

## 5. Cấu hình .env.local (không gửi nội dung cho mình)

```powershell
# JWT secret ngẫu nhiên 256 bit, ghi thẳng vào .env.local (không in ra màn hình)
$b = New-Object byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
Add-Content -Path .\.env.local -Value ("SI_JWT_SECRET=" + [Convert]::ToBase64String($b))

# Cổng nếu 8080 bị chiếm
Add-Content -Path .\.env.local -Value "SERVER_PORT=8081"

# OWNER đầu tiên (chỉ cần nếu smartinv_dev chưa có người dùng nào). Dùng tên không dấu.
Add-Content -Path .\.env.local -Value "SI_BOOTSTRAP_OWNER_USERNAME=owner"
Add-Content -Path .\.env.local -Value "SI_BOOTSTRAP_OWNER_FULL_NAME=Chu cua hang"
code .\.env.local    # tự điền SI_BOOTSTRAP_OWNER_PASSWORD= (12-72 ký tự); mật khẩu chỉ nằm trong file này
```
Dòng `SERVER_PORT` trùng nhau nếu bạn đã thêm trước đó: giữ một dòng.

## 6. Build và test

```powershell
.\ops\Test-Backend.ps1
```
Mong đợi: BUILD SUCCESSFUL; 115 test (53 cũ + 62 mới), 0 fail, 0 skipped. Báo cáo: `backend\build\reports\tests\test\index.html`. Cần Docker Desktop đang chạy. Nếu lỗi biên dịch hoặc test fail, gửi nguyên văn phần lỗi (không có bí mật trong output test).

## 7. Chạy ứng dụng và thử API

```powershell
.\ops\Start-Backend.ps1      # cửa sổ 1; thấy log "Đã tạo tài khoản OWNER đầu tiên..." ở lần đầu
```
Cửa sổ PowerShell thứ hai:
```powershell
$base = 'http://localhost:8081'     # theo SERVER_PORT
$sec = Read-Host 'Mat khau OWNER' -AsSecureString
$pw = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))

# 7.1 Đăng nhập, lấy token (không in token ra màn hình)
$r = Invoke-RestMethod -Method Post -Uri "$base/api/auth/login" -ContentType 'application/json' -Body (@{ username = 'owner'; password = $pw } | ConvertTo-Json)
$token = $r.accessToken
$r.user; $r.expiresAt

# 7.2 Người dùng hiện tại
Invoke-RestMethod -Uri "$base/api/auth/me" -Headers @{ Authorization = "Bearer $token" }

# 7.3 Kiểm tra mã trạng thái bằng curl.exe (-i hiện header)
curl.exe -i -s "$base/api/auth/me"                                   # 401, application/problem+json, có requestId
curl.exe -i -s -H "Authorization: Bearer abc.def.ghi" "$base/api/auth/me"   # 401
curl.exe -i -s "$base/actuator/health"                               # 200 {"status":"UP"}
$f = New-TemporaryFile; Set-Content -Path $f -Value '{"username":"owner","password":"sai-mat-khau-0000"}' -Encoding ASCII
curl.exe -i -s -H "Content-Type: application/json" --data "@$f" "$base/api/auth/login"   # 401 INVALID_CREDENTIALS
Remove-Item $f
# Gõ sai 5 lần liên tiếp: lần thứ 6 trả 429 và header Retry-After (sau đó đợi 15 phút hoặc khởi động lại ứng dụng)

# 7.4 Đổi mật khẩu (tự thay mật khẩu mới; cần mật khẩu hiện tại)
$new = Read-Host 'Mat khau moi (>= 12 ky tu)' -AsSecureString
$newPlain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($new))
Invoke-RestMethod -Method Post -Uri "$base/api/auth/change-password" -Headers @{ Authorization = "Bearer $token" } -ContentType 'application/json' -Body (@{ currentPassword = $pw; newPassword = $newPlain } | ConvertTo-Json)
$pw = $null; $newPlain = $null; $token = $null

# 7.5 Database (không có password_hash)
docker exec smart-inv-pg psql -U postgres -d smartinv_dev -c "SELECT id, username, role, is_active FROM app_users"
docker exec smart-inv-pg psql -U postgres -d smartinv_dev -c "SELECT id, actor_id, action, entity_type, entity_id, detail FROM audit_log ORDER BY id"
```
Mong đợi 7.5: một OWNER; audit có `BOOTSTRAP` và `CHANGE_PASSWORD`, `detail` không chứa mật khẩu hay hash.

## 8. Sau khi dùng bootstrap

1. Dừng ứng dụng (Ctrl+C).
2. Xóa ba dòng `SI_BOOTSTRAP_OWNER_*` khỏi `.env.local`.
3. Chạy lại `.\ops\Start-Backend.ps1`: ứng dụng khởi động bình thường, không tạo thêm OWNER, không đổi mật khẩu.
4. Kiểm tra lại số dòng `app_users` (lệnh 7.5): vẫn một OWNER.

## 9. Checklist nghiệm thu 3.2.1

- [ ] Hash V1, V2 khớp; V3 chủ dự án đã đối chiếu và xác nhận hash khóa.
- [ ] `Verify-MigrationHashes.ps1` khớp V1, V2, V3 trước và sau khi tích hợp.
- [ ] `Test-Backend.ps1`: BUILD SUCCESSFUL, tổng 115 test, 0 fail, 0 skipped; 53 test cũ vẫn có mặt (kể cả `SqlErrorMapperTest`, `ApplicationIT`).
- [ ] Không còn cảnh báo biên dịch cũ (`by settings`, `-Xannotation-default-target`, `UNPROCESSABLE_ENTITY`).
- [ ] Ứng dụng không khởi động khi thiếu `SI_JWT_SECRET`; không khởi động khi DB trống mà thiếu cấu hình bootstrap (thử trên một database trống khác, không đụng `smartinv_dev`).
- [ ] Login, `/me`, 401 (không token, token sai), 429 sau 5 lần sai, đổi mật khẩu chạy đúng (mục 7).
- [ ] Khóa tài khoản (UPDATE `is_active=false` bằng `psql`) làm token cũ bị 401 ngay.
- [ ] Khởi động lại sau khi xóa biến bootstrap: không thêm OWNER.
- [ ] Health UP; `requestId` giữa header, body và log nhất quán.
- [ ] Không có mật khẩu, JWT hay secret trong log ứng dụng.
- [ ] Chủ dự án xác nhận kết quả thực tế (chỉ khi đó mới ghi COMPLETED trong `PROJECT_PROGRESS.md`).
