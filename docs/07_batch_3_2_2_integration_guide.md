# Smart Inventory — 07. Hướng dẫn tích hợp đợt 3.2.2 (User Management & Authorization)

Trạng thái: **COMPLETED**: chủ dự án nghiệm thu 08/12/2026 trên Windows (131 test PASSED, API thật PASS). Mục 1 giữ nguyên trạng thái lúc bàn giao làm lịch sử. Nền: commit `9ae2a3d` (3.2.1 COMPLETED). Không có V4; V1/V2/V3 không đổi.

## 1. Đã chạy / chưa chạy

| Việc | Trạng thái |
|---|---|
| Kiểm cú pháp Kotlin bằng kotlinc (không có thư viện) | ĐÃ CHẠY: đã bắt và sửa một lỗi cú pháp thật (chuỗi `/**` trong chú thích mở chú thích lồng). Không bắt được lỗi kiểu hay API |
| `gradlew build` | CHƯA CHẠY |
| 115 test cũ (53 + 62) | CHƯA CHẠY lại. Không sửa test cũ nào |
| 16 test mới: `UserManagementIT` 12, `LastOwnerRaceIT` 2, `UserAdminServiceTest` 2. Dự kiến tổng 131 | Lần chạy đầu trên Windows (08/12/2026): 130 PASSED, 1 FAILED (`UserManagementIT > invalid create body`, lỗi do test: Bean Validation chặn trường trống trước service). Đã sửa test, chờ chạy lại |
| API bằng `Invoke-RestMethod` | CHƯA CHẠY |

Điểm có rủi ro biên dịch (nếu lỗi, gửi nguyên văn): `JdbcClient.StatementSpec` (tên kiểu trong hàm `bind`), `@RequestParam` Boolean/Int mặc định, và kiểu suy luận của `params + mapOf(...)` trong `UserAdminService.list`.

## 2. File trong gói `phase03_batch322.zip`

Mới (main): `common/PageResponse.kt`, `user/UserAdminController.kt`, `user/UserAdminService.kt`, `user/UserDtos.kt`.
Sửa (main): `audit/AuditService.kt` (thêm hằng hành động), `config/SecurityConfig.kt` (`/api/users` chỉ OWNER).
Mới (test): `user/UserManagementIT.kt`, `user/LastOwnerRaceIT.kt`, `user/UserAdminServiceTest.kt`.
Tài liệu: `docs/04_backend_technical_decisions.md` (mục 14), `PROJECT_PROGRESS.md`, `docs/07_batch_3_2_2_integration_guide.md`.

## 3. API và quy tắc

Bảng đầy đủ ở `docs/04` mục 14 (chủ dự án đối chiếu với kế hoạch đã duyệt). Tóm tắt: chỉ OWNER; 401 khi chưa đăng nhập, 403 với STAFF/MANAGER; 422 `VALIDATION_FAILED` kèm `errors`; 404 `NOT_FOUND`; 409 `USERNAME_TAKEN`, `LAST_OWNER`.

Mọi thao tác ghi: khóa tư vấn, đọc lại actor (còn là OWNER đang hoạt động), đọc đối tượng, kiểm tra OWNER cuối cùng, ghi, audit, trong một transaction. Thao tác lặp là no-op và không audit lần hai. Giới hạn kế thừa từ 3.2.1: token đã cấp không bị thu hồi khi đổi mật khẩu (khóa tài khoản có hiệu lực ngay vì role và is_active đọc mỗi request).

## 4. Tích hợp (PowerShell 5.1, thư mục gốc repo)

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
git status --short                      # phải sạch trước khi giải nén
Expand-Archive -Path .\phase03_batch322.zip -DestinationPath . -Force
git status --short                      # chỉ có file trong mục 2; không có V1/V2/V3 hay .env.local
.\ops\Verify-MigrationHashes.ps1
```

## 5. Build và test

```powershell
.\ops\Test-Backend.ps1
```
Mong đợi: BUILD SUCCESSFUL, 131 test (115 cũ + 16 mới), 0 fail, 0 skipped. Cần Docker Desktop. Nếu lỗi, gửi nguyên văn phần lỗi.

## 6. Thử API thật

`.env.local` giữ nguyên (không cần biến bootstrap vì đã có OWNER). Cửa sổ 1: `.\ops\Start-Backend.ps1`. Cửa sổ 2:

```powershell
$base = 'http://localhost:8081'
$sec = Read-Host 'Mat khau OWNER' -AsSecureString
$pw = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
$t = (Invoke-RestMethod -Method Post -Uri "$base/api/auth/login" -ContentType 'application/json' -Body (@{ username='owner'; password=$pw } | ConvertTo-Json)).accessToken
$h = @{ Authorization = "Bearer $t" }
function Api($m, $p, $b) { if ($b) { Invoke-RestMethod -Method $m -Uri "$base$p" -Headers $h -ContentType 'application/json' -Body ($b | ConvertTo-Json) } else { Invoke-RestMethod -Method $m -Uri "$base$p" -Headers $h } }

# 6.1 Danh sách và tạo người dùng (mật khẩu thử nghiệm dài >= 12 ký tự)
(Api GET '/api/users?size=10').items
$u = Api POST '/api/users' @{ username='nhanvien01'; fullName='Nhan vien 01'; role='STAFF'; password='Nhan-vien-Test-123' }
$u

# 6.2 Đổi tên, đổi vai trò, khóa, mở lại, đặt lại mật khẩu
Api PATCH "/api/users/$($u.id)" @{ fullName='Nhan vien Mot' }
Api PUT "/api/users/$($u.id)/role" @{ role='MANAGER' }
Api POST "/api/users/$($u.id)/deactivate"
Api POST "/api/users/$($u.id)/deactivate"        # lần hai: no-op
Api POST "/api/users/$($u.id)/activate"
Api POST "/api/users/$($u.id)/reset-password" @{ newPassword='Mat-khau-moi-456789' }

# 6.3 OWNER cuối cùng: chỉ còn một OWNER thì phải bị từ chối (xem mã 409 LAST_OWNER)
$me = Invoke-RestMethod -Uri "$base/api/auth/me" -Headers $h
try { Api PUT "/api/users/$($me.id)/role" @{ role='MANAGER' } } catch { $_.Exception.Response.StatusCode.value__ }   # mong đợi 409
try { Api POST "/api/users/$($me.id)/deactivate" } catch { $_.Exception.Response.StatusCode.value__ }                 # mong đợi 409

# 6.4 STAFF/MANAGER bị 403 (dùng tài khoản nhanvien01 sau khi đặt lại mật khẩu)
$t2 = (Invoke-RestMethod -Method Post -Uri "$base/api/auth/login" -ContentType 'application/json' -Body (@{ username='nhanvien01'; password='Mat-khau-moi-456789' } | ConvertTo-Json)).accessToken
try { Invoke-RestMethod -Uri "$base/api/users" -Headers @{ Authorization = "Bearer $t2" } } catch { $_.Exception.Response.StatusCode.value__ }   # mong đợi 403
curl.exe -s -o NUL -w "%{http_code}`n" "$base/api/users"                                                                  # mong đợi 401

# 6.5 Audit (không có mật khẩu hay hash)
docker exec smart-inv-pg psql -U postgres -d smartinv_dev -c "SELECT id, actor_id, action, entity_id, detail FROM audit_log ORDER BY id"
$pw = $null; $t = $null; $t2 = $null
```
Mong đợi 6.5: `CREATE`, `UPDATE`, `CHANGE_ROLE`, `DEACTIVATE` (một dòng, không phải hai), `ACTIVATE`, `RESET_PASSWORD`; không có `LAST_OWNER` (bị từ chối nên không ghi).

## 7. Checklist nghiệm thu 3.2.2 (chủ dự án xác nhận 08/12/2026)

- [x] Bảng API ở `docs/04` mục 14 và bốn quyết định (PATCH chỉ họ tên, PUT /role, tự reset bị 422, reset tài khoản bị khóa được phép) đã duyệt.
- [x] Hash V1/V2/V3 khớp trước và sau khi tích hợp.
- [x] `Test-Backend.ps1`: BUILD SUCCESSFUL, 131 test, 0 fail, 0 skipped; 115 test cũ vẫn có mặt.
- [x] Tạo, danh sách, xem, đổi tên, đổi vai trò, khóa, mở lại, đặt lại mật khẩu chạy đúng.
- [x] OWNER cuối cùng bị từ chối (409) khi tự hạ quyền hoặc tự khóa.
- [x] Khóa tài khoản làm token cũ bị 401 ngay, mở lại thành công; đổi vai trò có hiệu lực ngay trên token cũ.
- [x] STAFF/MANAGER bị 403, không token bị 401 trên các đường `/api/users`.
- [x] Audit đúng một dòng cho mỗi thay đổi thật, không trùng, không có mật khẩu hay hash.
- [x] `LastOwnerRaceIT` qua.
- [x] Chủ dự án xác nhận kết quả thực tế: COMPLETED.
