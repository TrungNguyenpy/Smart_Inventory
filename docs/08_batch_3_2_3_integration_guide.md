# Smart Inventory — 08. Hướng dẫn tích hợp đợt 3.2.3 (Master Data)

Trạng thái: **COMPLETED** (chủ dự án nghiệm thu 08/12/2026 trên Windows: BUILD SUCCESSFUL, 150 test PASSED, API thật PASS). Các mục "CHƯA CHẠY" ở bảng mục 1 là trạng thái lúc bàn giao, đã được chủ dự án chạy xong. Nền: commit `cb001c1` (3.2.2 COMPLETED). Không có V4; V1/V2/V3 không đổi.

## 1. Đã chạy / chưa chạy

| Việc | Trạng thái |
|---|---|
| Kiểm cú pháp Kotlin bằng kotlinc (không có thư viện) | ĐÃ CHẠY: bắt và sửa một lỗi thật (tên hàm test chứa dấu `:`). Không bắt được lỗi kiểu hay API |
| `gradlew build` | CHƯA CHẠY |
| 131 test cũ | CHƯA CHẠY lại. Không sửa test cũ nào |
| 19 test mới: `SupplierApiIT` 6, `SkuApiIT` 10, `SkuPolicyTest` 3. Dự kiến tổng 150 | CHƯA CHẠY |
| API bằng `Invoke-RestMethod` | CHƯA CHẠY |

Điểm có rủi ro (nếu lỗi, gửi nguyên văn): Hibernate `validate` với entity mới (`suppliers`, `skus`, `sku_units`; nếu báo sai kiểu cột, nghi `manual_daily_usage` numeric hoặc các cột `int` nullable); `404`/`405` của đường không có handler; thứ tự `requestMatchers` trong `SecurityConfig`.

## 2. File trong gói `phase03_batch323.zip`

Mới (main, `catalog/`): `CatalogEntities.kt`, `CatalogRepositories.kt`, `CatalogDtos.kt`, `ChangeSet.kt`, `LocationController.kt`, `SupplierService.kt`, `SupplierController.kt`, `SkuService.kt`, `SkuController.kt`; `common/SqlSupport.kt`; `error/Problems.kt`.
Sửa (main): `audit/AuditService.kt` (thêm hằng), `config/SecurityConfig.kt` (quyền danh mục).
Mới (test): `catalog/SupplierApiIT.kt`, `catalog/SkuApiIT.kt`, `catalog/SkuPolicyTest.kt`, `support/ApiFixture.kt`.
Tài liệu: `docs/04_backend_technical_decisions.md` (mục 15), `PROJECT_PROGRESS.md`, `docs/08_batch_3_2_3_integration_guide.md`.

## 3. API và quy tắc

Bảng đầy đủ ở `docs/04` mục 15 (chủ dự án đối chiếu với kế hoạch đã duyệt). Tóm tắt: mọi vai trò đã đăng nhập ĐỌC được địa điểm, NCC, SKU, đơn vị (D5); OWNER và MANAGER tạo, sửa (`PUT`), khóa, mở NCC và SKU, và thêm đơn vị; địa điểm chỉ đọc. Tạo SKU sinh luôn đơn vị gốc `factor = 1` (D1). 401 khi chưa đăng nhập, 403 với STAFF khi ghi, 404 `NOT_FOUND`, 409 `SUPPLIER_NAME_TAKEN`, `SKU_CODE_TAKEN`, `UNIT_CODE_TAKEN`, 422 `VALIDATION_FAILED` kèm `errors` theo từng trường. Thao tác không đổi gì không ghi audit.

## 4. Tích hợp (PowerShell 5.1, thư mục gốc repo)

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
git status --short                      # phải sạch (trừ các file .zip) trước khi giải nén
Expand-Archive -Path .\phase03_batch323.zip -DestinationPath . -Force
git status --short                      # chỉ có file trong mục 2; không có V1/V2/V3 hay .env.local
.\ops\Verify-MigrationHashes.ps1
```
Chạy từng lệnh một (dán nhiều dòng một lúc làm PSReadLine báo lỗi hiển thị).

## 5. Build và test

```powershell
.\ops\Test-Backend.ps1
```
Mong đợi: BUILD SUCCESSFUL, 150 test (131 cũ + 19 mới), 0 fail, 0 skipped. Cần Docker Desktop. Nếu lỗi, gửi nguyên văn phần lỗi.

## 6. Thử API thật

Cửa sổ 1: `.\ops\Start-Backend.ps1`. Cửa sổ 2 (dán từng khối):

```powershell
$base = 'http://localhost:8081'
$sec = Read-Host 'Mat khau OWNER' -AsSecureString
$pw = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
$t = (Invoke-RestMethod -Method Post -Uri "$base/api/auth/login" -ContentType 'application/json' -Body (@{ username='owner'; password=$pw } | ConvertTo-Json)).accessToken
$h = @{ Authorization = "Bearer $t" }
function Api($m, $p, $b) { if ($b) { Invoke-RestMethod -Method $m -Uri "$base$p" -Headers $h -ContentType 'application/json' -Body ($b | ConvertTo-Json) } else { Invoke-RestMethod -Method $m -Uri "$base$p" -Headers $h } }
function Code($m, $p, $b) { try { Api $m $p $b | Out-Null; 200 } catch { $_.Exception.Response.StatusCode.value__ } }
```
```powershell
# 6.1 Địa điểm (chỉ đọc) và NCC
(Api GET '/api/locations').items
$s = Api POST '/api/suppliers' @{ name='Cong ty Sua Viet'; leadTimeDays=3 }
$s
Api PUT "/api/suppliers/$($s.id)" @{ name='Cong ty Sua Viet Nam'; leadTimeDays=2 }
Api POST "/api/suppliers/$($s.id)/deactivate"
Api POST "/api/suppliers/$($s.id)/activate"
```
```powershell
# 6.2 SKU: tạo, xem đơn vị gốc tự sinh (D1), thêm đơn vị, sửa
$k = Api POST '/api/skus' @{ code='sua-tuoi-1l'; name='Sua tuoi 1L'; category='Sua'; baseUnit='ml'; trackExpiry=$true; minStock=2000; supplierId=$s.id }
$k.code; $k.units                          # mã SKU chữ hoa; một đơn vị 'ml' factor 1
(Api POST "/api/skus/$($k.id)/units" @{ code='hop'; factor=1000 }).units
Api PUT "/api/skus/$($k.id)" @{ name='Sua tuoi 1L'; minStock=3000; reviewDays=7; safetyDays=2; expiryWarnDays=5; shelfLifeDays=10; supplierId=$s.id }
(Api GET '/api/skus?q=sua&size=10').items
```
```powershell
# 6.3 Lỗi mong đợi: 409 trùng mã, 422 đơn vị factor 1 và baseUnit sai, 409 đơn vị trùng đơn vị gốc
Code POST '/api/skus' @{ code='SUA-TUOI-1L'; name='Trung'; baseUnit='ml'; trackExpiry=$true }              # 409
Code POST '/api/skus' @{ code='X1'; name='Sai don vi'; baseUnit='kg'; trackExpiry=$true }                    # 422
Code POST "/api/skus/$($k.id)/units" @{ code='lit'; factor=1 }                                               # 422
Code POST "/api/skus/$($k.id)/units" @{ code='ml'; factor=5 }                                                # 409
Code POST "/api/skus/$($k.id)/deactivate"; Code POST "/api/skus/$($k.id)/deactivate"                         # 200 và 200 (lần hai không audit)
```
```powershell
# 6.4 Phân quyền: tạo STAFF và MANAGER (mật khẩu thử nghiệm >= 12 ký tự), rồi thử
Api POST '/api/users' @{ username='nv.kho'; fullName='Nhan vien kho'; role='STAFF'; password='Nhan-vien-kho-123' } | Out-Null
$ts = (Invoke-RestMethod -Method Post -Uri "$base/api/auth/login" -ContentType 'application/json' -Body (@{ username='nv.kho'; password='Nhan-vien-kho-123' } | ConvertTo-Json)).accessToken
$hs = @{ Authorization = "Bearer $ts" }
Invoke-RestMethod -Uri "$base/api/skus" -Headers $hs | Out-Null                       # STAFF đọc được (không lỗi)
try { Invoke-RestMethod -Method Post -Uri "$base/api/skus" -Headers $hs -ContentType 'application/json' -Body '{"code":"Z9","name":"x","baseUnit":"g","trackExpiry":false}' } catch { $_.Exception.Response.StatusCode.value__ }   # mong đợi 403
curl.exe -s -o NUL -w "%{http_code}`n" "$base/api/skus"                              # mong đợi 401
```
```powershell
# 6.5 Audit (không có mật khẩu hay hash) và dọn biến
docker exec smart-inv-pg psql -U postgres -d smartinv_dev -c "SELECT id, actor_id, action, entity_type, entity_id, detail FROM audit_log ORDER BY id DESC LIMIT 15"
docker exec smart-inv-pg psql -U postgres -d smartinv_dev -c "SELECT s.code, u.code AS unit, u.factor FROM skus s JOIN sku_units u ON u.sku_id = s.id ORDER BY s.code, u.factor"
$pw = $null; $t = $null; $ts = $null
```
Mong đợi 6.5: audit `SUPPLIER` (`CREATE`, `UPDATE`, `DEACTIVATE`, `ACTIVATE`), `SKU` (`CREATE`, `ADD_UNIT`, `UPDATE`, `DEACTIVATE` một dòng), `USER/CREATE`; SKU `SUA-TUOI-1L` có đơn vị `ml` (1) và `hop` (1000).

## 7. Checklist nghiệm thu 3.2.3

- [x] Bảng API ở `docs/04` mục 15 và các mặc định cuối mục khớp kế hoạch đã duyệt (chủ dự án đã duyệt 08/12/2026).
- [x] Hash V1/V2/V3 khớp trước và sau khi tích hợp.
- [x] `Test-Backend.ps1`: BUILD SUCCESSFUL, 150 test, 0 fail, 0 skipped; 131 test cũ vẫn có mặt.
- [x] Địa điểm chỉ đọc; NCC: tạo, sửa, khóa, mở đúng; trùng tên 409.
- [x] SKU: tạo sinh đơn vị gốc `factor = 1`; mã chuẩn hóa chữ hoa; trùng mã 409; `PUT` không đổi mã, đơn vị gốc, cờ hạn (phần `PUT` chỉ có test tự động).
- [x] Đơn vị: `factor` >= 2; trùng mã (kể cả đơn vị gốc) 409.
- [x] NCC không hoạt động không gán mới cho SKU (422); SKU đang giữ NCC đã khóa vẫn sửa được. (chỉ có test tự động)
- [x] STAFF đọc được, ghi bị 403; không token bị 401; MANAGER và OWNER ghi được.
- [x] Audit đúng một dòng cho mỗi thay đổi thật; thao tác lặp hoặc không đổi không tạo dòng mới.
- [x] Tạo song song cùng mã SKU chỉ ra một SKU, một đơn vị gốc, một dòng audit. (chỉ có test tự động)
- [x] Chủ dự án xác nhận kết quả thực tế (đã xác nhận 08/12/2026).
