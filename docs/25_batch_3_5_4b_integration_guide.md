# Đợt 3.5.4b: import CSV danh mục và tồn đầu

Ngày: 13/12/2026. Trạng thái: **COMPLETED** (chủ dự án nghiệm thu 13/12/2026). Baseline trước đợt: Test-All 824 (commit `25b3b39`). Không migration, không đổi dependency.

## 1. API

Chỉ OWNER, MANAGER (STAFF 403, không token 401). Upload `multipart/form-data`, trường `file`, tối đa 1 MB.

| Endpoint | Trường thêm | Kết quả |
|---|---|---|
| `POST /api/imports/skus/preview` | | 200 `ImportResult`, không ghi gì |
| `POST /api/imports/skus` | | 201 `ImportResult`; lỗi thì không ghi gì |
| `POST /api/imports/openings/preview` | `occurredAt` (tùy chọn) | 200 `ImportResult` |
| `POST /api/imports/openings` | `requestId` (bắt buộc), `occurredAt`, `note` | 201 + `Location`; gửi lại 200 + `Idempotent-Replayed: true` |

```json
{ "rows": 2, "valid": false,
  "errors": [ { "row": 3, "field": "skuCode", "message": "SKU không tồn tại" } ],
  "created": 0, "documentId": null }
```

- `row` là số dòng như trên Excel (tiêu đề là 1). `field` là tên cột, hoặc `file`.
- `created`: số SKU đã tạo, hoặc số dòng của phiếu tồn đầu.
- Mỗi cặp (dòng, cột) chỉ báo một lỗi. Một số lỗi chỉ hiện sau khi lỗi trước đó đã được sửa.

Lỗi khi ghi (RFC 9457, `errors[]` có thêm `row`):

| Mã | Khi nào |
|---|---|
| 409 `SKU_CODE_TAKEN` | mọi lỗi đều là mã SKU đã tồn tại (ví dụ gửi lại file danh mục) |
| 409 `OPENING_EXISTS` | mọi lỗi đều là SKU đã có tồn đầu |
| 409 `IDEMPOTENCY_CONFLICT` | `requestId` đã dùng cho nội dung hoặc người khác |
| 422 `VALIDATION_FAILED` | có dòng sai, hoặc file sai (trường `file`) |
| 413 `FILE_TOO_LARGE` | file trên 1 MB (file rất lớn, trên khoảng 2 MB, máy chủ có thể ngắt kết nối thay vì trả 413) |

## 2. Định dạng file

- UTF-8, có hoặc không BOM (Excel: lưu kiểu "CSV UTF-8"), hoặc UTF-16 có BOM (Excel: "Unicode Text", đuôi `.txt`; thêm ở 3.5.5a, H4). Dấu phân cách `,`, `;` hoặc tab, tự nhận theo dòng tiêu đề.\n- Không dùng "CSV (Comma delimited)" cho dữ liệu tiếng Việt: kiểu này có thể thay chữ có dấu bằng `?`.
- Excel đổi ngày theo vùng của máy: trước khi lưu, đặt định dạng cột `expiryDate` là `yyyy-mm-dd` (Ctrl+1 > Custom).
- Tên cột khớp không phân biệt hoa thường; cột lạ hoặc lặp thì từ chối cả file; cột không bắt buộc được phép bỏ. Dòng trống và cột trống ở cuối được bỏ qua.
- Số thập phân dùng dấu chấm, không có dấu phân cách nghìn. Ngày `yyyy-MM-dd` hoặc `dd/MM/yyyy` (đủ hai chữ số ngày, tháng).
- Ô chữ bắt đầu bằng `= + - @` là lỗi.

### Danh mục (tối đa 500 dòng)

Bắt buộc: `code`, `name`, `baseUnit` (`g`, `ml`, `piece`), `trackExpiry` (`true`/`false`).
Tùy chọn: `category`, `minStock`, `supplierName`, `leadTimeDays`, `reviewDays`, `safetyDays`, `expiryWarnDays`, `shelfLifeDays`, `manualDailyUsage`, `orderPackQty`, `moqQty`, `unit1Code`, `unit1Factor`, `unit2Code`, `unit2Factor`.

- Quy tắc và giá trị mặc định giống `POST /api/skus` và `POST /api/skus/{id}/units`. `minStock`, `orderPackQty`, `moqQty` tính theo đơn vị gốc.
- `supplierName` phải khớp đúng tên nhà cung cấp đang hoạt động.

```csv
code,name,baseUnit,trackExpiry,minStock,unit1Code,unit1Factor
SUA-TUOI,Sữa tươi,ml,true,24000,thung,12000
DUONG,Đường cát,g,false,5000,,
```

### Tồn đầu (tối đa 200 dòng, một phiếu OPENING)

Bắt buộc: `skuCode`, `unitCode`, `quantity`. Tùy chọn: `lotCode`, `expiryDate`, `unitCost`.

- `unitCode` để trống là lỗi (G2).
- Quy tắc ghi sổ như `POST /api/openings`: hạn dùng, lô bất biến, mã lô tự sinh khi để trống, không làm tròn.
- SKU đã có phiếu tồn đầu chưa bị đảo thì bị từ chối (G1). Muốn nhập lại: đảo phiếu cũ rồi import với `requestId` mới.
- Dùng lại `requestId` của phiếu đã đảo sẽ trả lại phiếu cũ, không ghi phiếu mới.

```csv
skuCode,unitCode,quantity,lotCode,expiryDate,unitCost
SUA-TUOI,thung,2,L1,31/12/2027,
DUONG,g,5000,,,
```

### Gọi thử bằng PowerShell

```powershell
curl.exe -H "Authorization: Bearer $token" -F "file=@tondau.csv" http://localhost:8080/api/imports/openings/preview
curl.exe -H "Authorization: Bearer $token" -F "file=@tondau.csv" -F "requestId=$([guid]::NewGuid())" http://localhost:8080/api/imports/openings
```

Giữ lại `requestId` khi gửi lại sau lỗi mạng.

## 3. Thay đổi ở code đã nghiệm thu

Hành vi của các API cũ không đổi.

- `SkuService`: tách phần kiểm tra SKU mới thành `violationsForNew`, kiểm đơn vị thành `SkuPolicy.unitViolations`, để import dùng chung.
- `InboundService`: thêm `submitChecked` (bước kiểm thêm, chạy sau idempotency và trước khi ghi). `submit` gọi qua hàm này.
- `InboundRequestParser`: mở `parseOccurredAt`, thêm `isValidLotCode`.
- `SecurityConfig`: quy tắc cho `/api/imports/**`. `ApiExceptionHandler`: mã cho 413. `application.yml`: giới hạn multipart.

`POST /api/openings` vẫn cho ghi tồn đầu nhiều lần cho một SKU (D7 đợt 3.3.1). G1 chỉ áp cho import.

## 4. Tích hợp

Giải nén `phase03_batch354b.zip` đè lên thư mục gốc repo (đang ở `25b3b39`, không có thay đổi chưa commit), rồi `git status`.

## 5. Chạy và kiểm thử (PowerShell)

```powershell
.\ops\Test-All.ps1
```

Kết quả nghiệm thu 846 PASS (baseline mới): Gradle 613, suite Unit 619, E2E 227 (suite mới `Imports`, 6 ca). Đóng IDE trong lúc chạy (xem vấn đề mở ở mục 3.5.3b của `PROJECT_PROGRESS.md`).

## 6. Đã chạy và chưa chạy

Đã chạy trong môi trường của trợ lý (không có Docker, Gradle, PowerShell):

- Biên dịch bằng kotlinc 2.0.21 với stub Spring, JPA và multipart; kiểm kiểu `ImportApiIT`.
- `ImportParserTest` 9/9 (bằng bộ chạy tự viết).
- Service import thật trên PostgreSQL 16, qua lớp JDBC thay Spring và JPA: 80/80 kiểm tra, gồm gửi lại, đảo rồi nhập lại, rollback và 20 lượt 6 import song song.

Chủ dự án chạy trên Windows: `.\ops\Test-All.ps1` 846/846 PASS, 0 FAIL, 0 SKIP, exit code 0 (runId 20261213-202910-9e74). Gồm Gradle 613, suite Unit 619, `Imports` 6/6, `Audit` 17/17, Migration 4/4, Performance 7/7, Invariants 15/15, Cleanup 2/2. `ImportApiIT`, upload multipart, Spring Security, repository JPA và lỗi 413 đã được kiểm trong lần chạy này.

**Đã kiểm sau ở 3.5.5a** (`docs/26`): file lưu từ Excel thật ("Unicode Text") và hiệu năng import 500 SKU.

## 7. Checklist nghiệm thu

- [x] `.\ops\Test-All.ps1` 846/846 PASS.
- [x] Chủ dự án xác nhận COMPLETED.
- [ ] Commit, push, CI xanh.
