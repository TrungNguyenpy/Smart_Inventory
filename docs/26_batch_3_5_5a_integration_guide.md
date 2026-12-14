# Đợt 3.5.5a: Kiểm thử tích hợp 3.5

Trạng thái: **COMPLETED** (chủ dự án nghiệm thu 14/12/2026). Kiểm thử, công cụ, tài liệu, và một thay đổi mã production được duyệt riêng (H4: `CsvReader` nhận "Unicode Text" của Excel, `docs/04` mục 31.5). Không sửa V1-V4, không có V5, không thêm thư viện.

## 1. Đã thêm

| Hạng mục | File | Nội dung |
|---|---|---|
| Ma trận quyền | `security/RoleMatrixIT.kt` (3 test) | 60 endpoint: danh sách phải khớp ứng dụng; không token; OWNER, MANAGER, STAFF |
| Luồng tích hợp | `inventory/Phase35IntegrationIT.kt` (1 test) | Import, đơn đã đặt, nhập gắn đơn, xuất, hủy, cảnh báo, gợi ý, đảo, giá nhập, nhật ký, bất biến |
| Idempotency chéo | `inventory/ExpectedOrderIdempotencyIT.kt` (+3 test) | Import tồn đầu hai chiều với 9 nghiệp vụ kho và đơn đã đặt, kể cả đồng thời |
| Bất biến | `LedgerInvariants.kt`, `Invariants.Tests.ps1` | `received_qty` = tổng dòng phiếu nhập còn hiệu lực gắn đơn |
| Hiệu năng | `Performance.Tests.ps1` (+2 case) | Đọc cảnh báo, gợi ý, đơn, nhật ký < 3 giây; import 500 SKU: xem trước < 3 giây, ghi < 30 giây (H2) |
| Test chập chờn | `AuditFailureRollbackIT.kt` | Kiểm context đã nạp đủ thành phần trước khi đăng nhập (H3); không bỏ kiểm tra cũ |
| CSV từ Excel | `ops/tests/ExcelCsv.Tests.ps1`, `ops/samples/excel-check/` | Suite tùy chọn, chỉ chạy khi đặt `SI_EXCEL_DIR` |

`support/Multipart.kt` là hàm gửi file dùng chung cho test. `TestKit.ps1`: `Invoke-Upload` thêm tham số `-Bytes`. `MinUnitTests` 613 -> 622. H4 thêm 2 test `ImportParserTest` và 1 case E2E `Imports`.

## 2. Lệnh nghiệm thu

```powershell
.\ops\Test-All.ps1
```

Kết quả nghiệm thu: **859/859 PASS** (Gradle 622, suite Unit 628, E2E 231; runId 20261214-112251-41c8).
Số đo hiệu năng in ra màn hình và nằm trong `ops\reports\<runId>\perf-smoke.json` (khóa `phase35`).

## 3. Kiểm file lưu từ Excel

Chạy sau khi `Test-All.ps1` đã PASS (dùng lại bản build). Môi trường dùng một lần: không đụng `smartinv_dev`, không cần tài khoản thật.

1. `New-Item -ItemType Directory C:\temp\excel-check -Force`
2. Mở `ops\samples\excel-check\skus.csv` bằng Excel. **File > Save As**, chọn **Unicode Text (*.txt)**, đặt tên `C:\temp\excel-check\skus.txt`. Nếu Excel hỏi giữ định dạng, chọn **Yes**; đóng file, chọn **Don't Save**.
3. Làm tương tự với `openings.csv`, đặt tên `openings.txt`. Excel có "CSV UTF-8" thì dùng cũng được (đuôi `.csv`); suite ưu tiên `.txt`.
4. Chạy:

```powershell
$env:SI_EXCEL_DIR = 'C:\temp\excel-check'
.\ops\Test-All.ps1 -Suite ExcelCsv -SkipBuild
Remove-Item Env:SI_EXCEL_DIR
```

Suite kiểm cả việc tên tiếng Việt được lưu đúng. Kết quả 14/12/2026: 12/12 PASS (runId 20261214-114957-5ab5).

**Ngày hạn:** khi mở file CSV, Excel đổi `2027-12-31` sang định dạng ngày của máy, và import từ chối. Trước khi lưu: chọn cả cột `expiryDate`, **Ctrl+1 > Custom**, gõ `yyyy-mm-dd`. Hệ thống cố ý không đoán thứ tự ngày/tháng.

## 4. Môi trường đã kiểm

- Chủ dự án (Windows 10): toàn bộ Gradle, E2E, PowerShell, hiệu năng và file lưu từ Excel thật.
- Trợ lý: chỉ biên dịch kiểu bằng stub, chạy `ImportParserTest` (11/11) và câu SQL bất biến trên PostgreSQL 16.

## 5. Checklist nghiệm thu

- [x] `Test-All.ps1` PASS 100%, 0 FAIL, 0 SKIP.
- [x] 846 test cũ vẫn còn.
- [x] Số đo đọc 3.5 và import 500 SKU trong ngưỡng.
- [x] Suite `ExcelCsv` PASS.
- [x] Đã push `main` (commit `4d71ad3`).
- [x] Chủ dự án xác nhận nghiệm thu.
