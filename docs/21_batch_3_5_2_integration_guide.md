# Đợt 3.5.2: Replenishment Suggestions

Trạng thái: COMPLETED (chủ dự án nghiệm thu 13/12/2026; Test-All 756/756 PASS, 0 FAIL, 0 SKIP, runId 20261213-103840-35ee). Baseline mới: 756. Baseline trước đợt: commit `e0ced0d`, Test-All 719/719, CI xanh.

## 1. Nội dung
- `GET /api/replenishment/suggestions`, `GET /api/replenishment/suggestions/{skuId}` (OWNER, MANAGER; chỉ đọc).
- `GET /api/alerts` thêm `EXPIRY_RISK`, `REORDER`.
- Công thức, DTO, mã lỗi: `docs/04` mục 28. Không V4; V1/V2/V3 không đổi.

**Giả định nghiệp vụ (phương án B):** `REVERSAL` là sửa sai dữ liệu khi tính nhu cầu tiêu thụ, không phải trả hàng nhà cung cấp. Engine bỏ cả phiếu gốc đã đảo và phiếu đảo; sổ cái, số dư, `availableQty` và cảnh báo tồn thấp không đổi.

## 2. Thay đổi hành vi cần biết
- `type=REORDER` và `type=EXPIRY_RISK` của `/api/alerts` trước trả 422, nay hợp lệ (đã sửa `AlertQueryParserTest`, `AlertApiIT` và 1 ca trong `Alerts.Tests.ps1`).
- `AlertItem` thêm `wasteRiskQty`.
- STAFF không thấy `REORDER`.
- Đợt kiểm kê vẫn không đảo được (quy tắc cũ); test chỉ kiểm thiếu hụt kiểm kê không cộng vào C.

## 3. Tích hợp (PowerShell)
```powershell
cd D:\University\Project\Smart_Inventory
git status                                   # phải sạch, HEAD = e0ced0d
Expand-Archive -Force .\phase03_batch352.zip -DestinationPath .
git status                                   # chỉ các file ở mục 4
```
Đừng để file zip lọt vào commit.

## 4. File thay đổi
`backend/src/main/kotlin/com/smartinventory/`
- Mới: `inventory/ReplenishmentEngine.kt`, `ReplenishmentModel.kt`, `ReplenishmentService.kt`, `ReplenishmentController.kt`
- Sửa: `inventory/AlertModel.kt`, `AlertService.kt`, `AlertController.kt`, `config/SecurityConfig.kt`

`backend/src/main/resources/application.yml` (thêm `window-days: 28`)

`backend/src/test/kotlin/com/smartinventory/inventory/`
- Mới: `ReplenishmentEngineTest.kt`, `ReplenishmentQueryParserTest.kt`, `ReplenishmentApiIT.kt`
- Sửa: `AlertQueryParserTest.kt`, `AlertApiIT.kt`

`ops/`: mới `tests/Replenishment.Tests.ps1`; sửa `tests/Alerts.Tests.ps1`, `tests/Unit.Tests.ps1`, `Test-All.ps1` (`MinUnitTests` 541)

Tài liệu: `docs/03`, `docs/04`, `docs/20` (ghi CI xanh), `docs/21` (file này), `PROJECT_PROGRESS.md`

## 5. Nghiệm thu
```powershell
.\ops\Test-All.ps1
```
| Nhóm | Trước | Thêm | Kỳ vọng |
|---|---|---|---|
| Gradle | 509 | 32 (`ReplenishmentEngineTest` 17, `ReplenishmentQueryParserTest` 2, `ReplenishmentApiIT` 13) | 541 |
| Suite Unit | 515 | 32 | 547 |
| E2E | 204 | 5 (`Replenishment`) | 209 |
| Test-All | 719 | 37 | 756 |

| Yêu cầu test | Ở đâu (`Engine` = EngineTest, `IT` = ApiIT) |
|---|---|
| Nhập nhầm rồi đảo | IT `a mistaken receipt that was reversed...`, `receipt inside the window reversed today...` |
| Xuất nhầm, WASTE được đảo | IT `a mistaken issue or waste...` |
| Gốc trước W, đảo trong W | IT `original before the window...` |
| Gốc trong W, đảo hôm nay | IT hai ca đảo ở trên |
| Tồn dựng lại âm | Engine, IT `negative reconstructed stock...` |
| Không có hàng / có hàng không tiêu thụ | Engine, IT |
| D = 0, 6, 7, 13, 14 | Engine, IT |
| BA 4.5 | Engine, IT |
| U khác availableQty | Engine, IT, E2E |

## 6. Đã chạy và chưa chạy trong môi trường của Claude
ĐÃ CHẠY:
- `ReplenishmentEngineTest` 17/17, `ReplenishmentQueryParserTest` 2/2, `AlertQueryParserTest` 5/5, bằng Kotlin 2.0.21 đi kèm Gradle với stub thay JUnit/kotlin.test (không phải 2.4.21 của dự án).
- `ReplenishmentService` và `AlertService` thật (Spring thay bằng stub) chạy trên PostgreSQL 16 sau V1+V2+V3, role `smartinv_app`: BA 4.5 ra Q = 24000; ca đảo hai phía cửa sổ, đảo ISSUE/WASTE, tồn âm, đơn quá ngày, cảnh báo và phân trang ra đúng số mong đợi; danh sách dùng 8 truy vấn. 200 SKU x 10 lô: khoảng 0,8 giây. Dữ liệu seed chèn trực tiếp, bỏ qua trigger.
- Type-check `ReplenishmentApiIT`, `AlertApiIT` với stub (không chạy).

CHƯA CHẠY:
- Build Gradle, 13 test `ReplenishmentApiIT`, toàn bộ test cũ, CI.
- Mọi script PowerShell (kể cả cú pháp).
- `SecurityConfig` (403), `@Value`, proxy giao dịch của Spring: chỉ kiểm được khi chạy thật.

### Lần chạy của chủ dự án (13/12/2026, runId 20261213-102808-4f3a)
- 541 test Gradle, 539 pass, 2 fail; E2E chưa chạy.
- Cả hai là lỗi trong test của đợt này: `AlertApiIT` còn đòi `type=REORDER` trả 422; `ReplenishmentApiIT` đếm lệch 35% mà không gửi ghi chú (`NOTE_REQUIRED`).
- Patch 1 chỉ sửa hai file test và tài liệu này; mã chạy thật không đổi. CHƯA chạy lại.

### Kết quả cuối (runId 20261213-103840-35ee)
- Trước đó một lần (runId 20261213-103740-3c44) Gradle dừng ở `:clean` vì không xóa được `backend\build` (có tiến trình đang ghi); không test nào chạy. Lần sau không tái diễn.
- `Test-All.ps1` 756/756 PASS, 0 FAIL, 0 SKIP, mã thoát 0: Gradle 541 (gồm `ReplenishmentApiIT` 13/13), suite Unit 547, E2E `Replenishment` 5/5, `Invariants` 15/15, `Performance` 7/7.
- Danh sách "CHƯA CHẠY" ở trên là của môi trường Claude trước khi giao.

## 7. Checklist nghiệm thu
- [x] `Test-All.ps1` xanh, đúng số test.
- [x] CI xanh sau khi push (commit `a37acc6`).
- [x] Đồng ý: STAFF không thấy `REORDER`; không cần đặt thì Q = 0; thiếu d hoặc L thì không đề xuất số lượng.
- [x] Xác nhận để đánh dấu COMPLETED.
