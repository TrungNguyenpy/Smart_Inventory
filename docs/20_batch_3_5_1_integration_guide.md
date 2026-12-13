# Đợt 3.5.1: Inventory Alerts

Trạng thái: COMPLETED (chủ dự án nghiệm thu 12/12/2026; Test-All 719/719 PASS, runId 20261212-232137-0731). Baseline trước đợt: commit `946b4b0`, Test-All 702/702; baseline mới: 719.

## 1. Nội dung
`GET /api/alerts`: hết hàng, tồn thấp, hết hạn, cận hạn. Chỉ đọc, mọi vai trò. Định nghĩa, tham số, DTO, mã lỗi: `docs/04` mục 27.
Không V4; V1/V2/V3 không đổi; không đổi hành vi API cũ.

## 2. Tích hợp (PowerShell, Windows 10)
```powershell
cd D:\University\Project\Smart_Inventory
git status                                   # phải sạch, HEAD = 946b4b0
Expand-Archive -Force .\phase03_batch351.zip -DestinationPath .
git status                                   # chỉ các file ở mục 3
```
Đừng để file zip lọt vào commit.

## 3. File thay đổi
Mới (main), trong `backend/src/main/kotlin/com/smartinventory/inventory/`: `AlertModel.kt`, `AlertService.kt`, `AlertController.kt`.
Sửa (main, chỉ đổi phạm vi truy cập): `InventoryQueryModel.kt`, `InventoryQueryService.kt`.
Mới (test): `AlertQueryParserTest.kt`, `AlertApiIT.kt`, `ops/tests/Alerts.Tests.ps1`.
Sửa (ops): `ops/Test-All.ps1` (`MinUnitTests` 497 -> 509), `ops/tests/Unit.Tests.ps1` (2 lớp bắt buộc mới).
Tài liệu: `docs/04_backend_technical_decisions.md` (mục 27), `docs/03_backend_handover.md` (dòng trạng thái), `PROJECT_PROGRESS.md`, file này.

## 4. Nghiệm thu
```powershell
.\ops\Test-All.ps1
```
Dự kiến (chưa phải kết quả chạy): 719 test, 0 FAIL, 0 SKIP, mã thoát 0, hash V1/V2/V3 khớp.

| Nhóm | Trước | Thêm | Sau |
|---|---|---|---|
| Gradle | 497 | 12 (`AlertQueryParserTest` 5, `AlertApiIT` 7) | 509 |
| Suite Unit | 503 | 12 | 515 |
| E2E | 199 | 5 (`Alerts`, Order 85) | 204 |
| Test-All | 702 | 17 | 719 |

Gọi thử khi Backend đang chạy (thay `$token`, cổng):
```powershell
Invoke-RestMethod -Uri "http://localhost:8081/api/alerts?type=OUT_OF_STOCK,LOW_STOCK" -Headers @{ Authorization = "Bearer $token" }
```

## 5. Đã chạy và chưa chạy trong môi trường của Claude
ĐÃ CHẠY:
- `AlertQueryParserTest` 5/5, bằng trình biên dịch Kotlin 2.0.21 đi kèm Gradle, với stub thay JUnit/kotlin.test/Spring (không phải bản 2.4.21 của dự án).
- Type-check `AlertModel`, `AlertService`, `AlertController`, `AlertApiIT` với stub cho Spring (kiểm kiểu, không chạy IT).
- Câu SQL do `AlertService` sinh ra, chạy trên PostgreSQL 16 sau V1+V2+V3, role `smartinv_app`: 10 SKU ở các ranh giới cho đúng 9 cảnh báo mong đợi; tập thiếu hàng khớp `below_min`. Dữ liệu seed chèn trực tiếp, bỏ qua trigger; COUNT và trang chạy không kèm bộ lọc.

CHƯA CHẠY:
- Build Gradle (máy chủ Gradle/Maven bị chặn), 7 test `AlertApiIT`, toàn bộ test cũ.
- Mọi script PowerShell, kể cả `Alerts.Tests.ps1` (chưa kiểm cả cú pháp: không có PowerShell, việc tải về bị bộ kiểm tra an toàn chặn).
- Bộ lọc `type/skuId/category` trên DB thật, hiệu năng với dữ liệu lớn, CI.

### Lần chạy của chủ dự án và patch 1 (12/12/2026)
- Lần 1: `compileTestKotlin` hỏng do không đọc được file trong `backend\build\kotlin` (không có lỗi biên dịch); lần chạy sau biên dịch được.
- Lần 2 (runId 20261212-230157-913f): 509 test Gradle, 502 pass, 7 fail. Cả 7 test `AlertApiIT` nhận 500. E2E chưa chạy.
- Nguyên nhân: `AlertService.list` có tham số mặc định `today = inventory.today()`; hàm `$default` đọc field `inventory` trực tiếp trên proxy CGLIB (null). Kiểm tra bằng stub không có proxy nên không lộ.
- Patch 1: lấy `today` trong thân hàm (chỉ sửa `AlertService.kt`). Đã xác nhận bằng bytecode là không còn `$default`; câu SQL có đủ bộ lọc chạy đúng trên PostgreSQL 16. CHƯA chạy lại Gradle và Test-All.

### Kết quả cuối (runId 20261212-232137-0731)
`Test-All.ps1` 719/719 PASS, 0 FAIL, 0 SKIP, mã thoát 0: Gradle 509 (gồm 7 test `AlertApiIT`), suite Unit 515, E2E `Alerts` 5/5, `Invariants` 15/15, `Performance` 7/7. Danh sách "CHƯA CHẠY" ở trên là của môi trường Claude trước khi giao. Vẫn chưa đo hiệu năng riêng cho `/api/alerts` với dữ liệu lớn.
Trong đợt còn một lần build thành công nhưng không chạy test (runId 20261212-231107-8eb4); lần sau không tái diễn, nguyên nhân chưa xác định.

## 6. Checklist nghiệm thu
- [x] `Test-All.ps1` xanh, đúng số test.
- [x] CI xanh sau khi push (commit `e0ced0d`, job `build-and-test` thành công, 7 phút 37 giây; chủ dự án xác nhận).
- [x] Đồng ý diễn giải "đã từng nhập" (`docs/04` mục 27.2).
- [x] Xác nhận để đánh dấu COMPLETED.

Ghi chú: kế hoạch dành số `docs/20`, `docs/21` cho tài liệu đóng giai đoạn 3.5.5; `docs/20` nay là file này, tài liệu 3.5.5 sẽ lấy số tiếp theo.
