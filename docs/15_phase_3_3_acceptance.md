# Giai đoạn 3.3: tài liệu nghiệm thu (đợt 3.3.4 Integration & Acceptance)

Trạng thái: 3.3.4 COMPLETED và giai đoạn 3.3 (Inventory Transactions) COMPLETED, chủ dự án xác nhận 11/12/2026. Baseline mới: Test-All 565 test. Chưa bắt đầu 3.4.
Phạm vi 3.3.4: chỉ test và tài liệu. Không endpoint mới, không đổi nghiệp vụ, không V4, V1/V2/V3 không đổi, không tác động `smartinv_dev`, `.env.local`, tài khoản thật. Mã sản xuất không đổi.

## 1. Tích hợp (đã chạy / chưa chạy)
```powershell
cd D:\University\Project\Smart_Inventory
git status                                   # sạch trước khi giải nén
Expand-Archive -Force .\phase03_batch334.zip -DestinationPath .
git status                                   # chỉ các file trong danh sách của đợt
.\ops\Test-All.ps1                           # lệnh nghiệm thu duy nhất
```
Kết quả (chủ dự án chạy trên Windows 10, 11/12/2026): `Test-All.ps1` 565/565 PASS, 0 FAIL, 0 SKIP, mã thoát 0 (runId 20261211-223912-0a08). Gradle 401; Unit 407/407; `Integration` 5/5; `Performance` 3/3; `Invariants` 9/9; 539 test cũ vẫn PASS; `LastOwner` và `Cleanup` PASS. Lần chạy đầu có 1 test đỏ (lỗi của test, đã sửa, mã sản xuất không đổi).

## 2. Test mới của 3.3.4 (26) và tổng kỳ vọng
| Loại | Tên | Số test |
|---|---|---|
| IT (db `si_p33`) | `Phase33IntegrationIT`: vòng đời; tồn lịch sử với ghi lùi; audit; ma trận vai trò; hợp đồng lỗi; idempotency chéo 4 loại; tranh chấp hỗn hợp | 7 |
| IT (db `si_p33_retry`) | `Phase33RetryIT`: mô phỏng deadlock có kiểm soát (retry thành công; hết lượt 503) | 2 |
| Hỗ trợ (không phải test) | `LedgerInvariants.kt` (8 bất biến SQL dùng chung cho IT) | 0 |
| E2E, Order 86 | `Integration`: vòng đời, audit, vai trò và hợp đồng lỗi, idempotency chéo, tranh chấp hỗn hợp | 5 |
| E2E, Order 88 | `Performance`: nạp dữ liệu qua API, đo (warm-up), ghi số đo | 3 |
| E2E, Order 89 | `Invariants`: bất biến toàn cục (chạy sau mọi suite ghi kho, trước `LastOwner` Order 90) | 9 |
Gradle: 392 + 9 = 401 (`MinUnitTests` 401). Suite Unit: 398 + 9 = 407. Tổng `Test-All`: 539 + 9 + 17 = **565** (thực tế 565/565 PASS).

## 3. Bất biến sổ cái đã khóa bằng test
Mỗi bất biến là một truy vấn đếm vi phạm (kỳ vọng 0), có bản Kotlin (`LedgerInvariants`) và bản SQL trong `Invariants.Tests.ps1`:
1. Tồn hiện tại = tổng `qty_delta` theo lô và địa điểm.
2. Không có tồn âm hiện tại.
3. Tồn lịch sử không âm theo từng lô theo thứ tự (`occurred_at`, `id`): tổng chạy không bao giờ < 0.
4. Biến động mỗi phiếu đã ghi khớp tổng `base_qty` các dòng.
5. Mỗi phiếu POSTED/REVERSED có đúng một audit `POST`; không audit `POST` mồ côi; khóa idempotency trỏ đúng phiếu.
6. `FEFO_OVERRIDE` chỉ là audit bổ sung (luôn đi cùng phiếu có audit `POST`); replay không tạo audit mới; WASTE không bao giờ có `FEFO_OVERRIDE`.
7. `v_daily_consumption` = tổng xuất của phiếu ISSUE đã ghi (hủy không tính).
8. Tổng `/api/inventory/stock` qua API (mọi trang) = tổng `stock_balances`.
Dữ liệu smoke được nạp bằng API (trigger, `post_document`, idempotency đều chạy), không tắt constraint; suite `Invariants` chạy SAU `Performance` nên bao gồm cả biến động của dữ liệu smoke.

## 4. Hợp đồng lỗi (RFC 9457) đã khóa
Mọi lỗi là `application/problem+json` có `type`, `title`, `status`, `code`, `requestId`. `errors[]` (`field`, `message`) CHỈ có ở 422 `VALIDATION_FAILED`; lỗi 401/403/404/405/409 không có `errors[]`. Không lộ stack trace, SQL hay tên bảng.
| Mã `code` | HTTP | Gặp ở |
|---|---|---|
| `UNAUTHENTICATED` | 401 | thiếu hoặc sai token |
| `FORBIDDEN` | 403 | vai trò không đủ quyền (vd STAFF gọi `/api/openings`) |
| `PERMISSION_DENIED` | 403 | DB từ chối quyền (SI002) |
| `NOT_FOUND`, `METHOD_NOT_ALLOWED`, `BAD_REQUEST`, `NOT_ACCEPTABLE`, `UNSUPPORTED_MEDIA_TYPE` | 404, 405, 400, 406, 415 | lỗi MVC chuẩn |
| `VALIDATION_FAILED` (có `errors[]`) | 422 | body, tham số, phân trang không hợp lệ |
| `INSUFFICIENT_STOCK`, `INSUFFICIENT_STOCK_AT_TIME` | 409 | thiếu tồn hiện tại / tại thời điểm ghi lùi |
| `LOT_EXPIRED`, `SKU_INACTIVE`, `LOT_CONFLICT` | 409 hoặc 422 theo từng endpoint (đã khóa ở 3.3.1-3.3.3) | quy tắc lô, SKU |
| `IDEMPOTENCY_CONFLICT` | 409 | cùng `requestId` khác actor, loại phiếu hoặc nội dung |
| `STATE_CONFLICT`, `STOCKTAKE_CONFLICT` | 409 | SI001, SI005 (chủ yếu dùng ở 3.4) |
| `INVALID_TIME`, `INVALID_DATA` | 422 | SI003, SI004 |
| `RETRY_LATER` + `Retry-After: 1` | 503 | hết 3 lượt retry deadlock; không ghi gì |
| `INTERNAL_ERROR` | 500 | lỗi không dự kiến (không được xuất hiện trong test) |
503 được kiểm bằng mô phỏng có kiểm soát (`Phase33RetryIT`): `TxRunner` thay thế ném SQLSTATE 40P01 SAU KHI khối nghiệp vụ đã ghi, trong transaction, nên rollback phải xóa sạch; hai lần lỗi rồi thành công cho đúng một phiếu, một audit `POST`, một khóa idempotency; ba lần lỗi cho 503, không phiếu, không biến động, không audit, gửi lại cùng `requestId` thành công và ghi đúng một lần.

## 5. Catalog API nhóm kho (chính thức)
| Method và đường dẫn | Vai trò | Ghi chú |
|---|---|---|
| `POST /api/receipts/preview`, `POST /api/receipts` | OWNER, MANAGER, STAFF | 201 + `Location`; replay 200 + `Idempotent-Replayed: true` |
| `POST /api/openings` | OWNER, MANAGER | STAFF 403 `FORBIDDEN` |
| `POST /api/issues/preview`, `POST /api/issues` | mọi vai trò | chỉ định lô (FEFO override): OWNER, MANAGER + lý do; audit `FEFO_OVERRIDE` |
| `POST /api/wastes/preview`, `POST /api/wastes` | mọi vai trò | bắt buộc `reason`, chỉ định lô; hủy không tính tiêu thụ |
| `GET /api/documents`, `GET /api/documents/{id}` | mọi vai trò | không giá nhập (chi tiết: OWNER, MANAGER) |
| `GET /api/inventory/stock`, `/lots`, `/movements` | mọi vai trò | `unitCost` của lô chỉ OWNER, MANAGER; `movements` cần điều kiện lọc |

## 6. Smoke hiệu năng
Phương pháp: nạp qua API (60 SKU; 6 phiếu nhập x 60 dòng = 360 lô; 400 phiếu ISSUE và 100 phiếu WASTE, mỗi loạt 20 yêu cầu song song, STAFF), sau đó mỗi endpoint đọc được gọi 3 lần warm-up rồi đo 7 lần; ngưỡng 3 giây cho MỖI lần đo (dùng giá trị lớn nhất). Số đo (min, median, max từng endpoint), quy mô dữ liệu và môi trường chạy (OS, PowerShell, số CPU logic, `version()` của PostgreSQL) được ghi vào `perf-smoke.json` trong thư mục báo cáo của lần chạy và in ra console.
Giới hạn trung thực: đây là smoke quy mô nhỏ (khoảng 500 phiếu, khoảng 360 lô), KHÔNG phải kiểm thử tải; kết quả phụ thuộc máy chạy. Kết quả thực tế (runId 20261211-223912-0a08; Windows 10 build 19045, PowerShell 5.1, 16 CPU logic, PostgreSQL 16.16 trong Docker). Quy mô: 60 SKU, 460 lô, 656 phiếu, 1036 biến động. Đơn vị ms (7 lần đo sau warm-up):
| Endpoint | min | median | max |
|---|---|---|---|
| `documents` (size=100) | 7 | 8 | 11 |
| `documents` type=ISSUE page 2 | 8 | 9 | 12 |
| `documents` skuId | 5 | 6 | 9 |
| `inventory/stock` (size=100) | 10 | 10 | 14 |
| `inventory/stock` q | 8 | 10 | 16 |
| `inventory/lots` (size=100) | 7 | 7 | 8 |
| `inventory/lots` skuId | 5 | 5 | 5 |
| `inventory/movements` skuId | 4 | 5 | 6 |
Mọi endpoint xa ngưỡng 3000 ms. Số đo ở quy mô nhỏ nên KHÔNG ngoại suy cho dữ liệu thật hay tải đồng thời; chưa cần index. Không thêm index (không V4).

## 7. Giới hạn ghi nhận cho 3.4 và 3.5 (không sửa ở 3.3.4)
1. Tồn lịch sử khi ĐẢO PHIẾU: đảo một phiếu nhập hoặc phiếu cũ phải kiểm tra tổng chạy không âm tại mọi mốc sau đó (cùng bất biến 3 ở mục 3), không chỉ tồn hiện tại. 3.3 đã có `LotAvailability.CAPS_SQL` cho trường hợp ghi lùi; 3.4 cần tái dùng hoặc mở rộng cho đảo.
2. KIỂM KÊ: phiếu STOCKTAKE ghi chênh lệch tại một thời điểm; điều chỉnh âm phải kiểm tra tồn lịch sử sau thời điểm đó; ghi hồi tố làm đổi cap của các phiếu xuất sau đó.
3. HỦY PHIẾU DRAFT: chưa có phiếu DRAFT nào ở 3.3 (mọi phiếu tạo và ghi sổ trong một transaction); endpoint thuộc 3.4, cần quy tắc ai hủy được (câu hỏi 6 ở `docs/03`).
4. Mở rộng `DocumentListParser.TYPES` với `STOCKTAKE`, `REVERSAL` (dùng chung cho `movements`) khi 3.4 tạo các loại phiếu này; bất biến 4 và 5 đã gom `REVERSED` nhưng truy vấn mới phải xét thêm loại phiếu đảo (có thể không có dòng phiếu cho điều chỉnh).
5. Không có index trên `documents(occurred_at, created_by, doc_type)`; phân trang OFFSET; `movements` bắt buộc điều kiện lọc. Cân nhắc index bằng V4 chỉ khi smoke hoặc dữ liệu thật cho thấy cần, và phải được duyệt.
6. Chỉ tồn hiện tại ở `/api/inventory/*` (chưa có tồn tại thời điểm quá khứ); `belowMin` chưa dùng dự báo (3.5).
7. Retry deadlock chỉ phủ RECEIPT, OPENING, ISSUE, WASTE; kiểm kê và đảo phiếu của 3.4 phải dùng cùng `DeadlockRetry` và thứ tự khóa SKU tăng dần.
8. (3.5) Cảnh báo và gợi ý nhập: tiêu thụ `d` chỉ lấy ISSUE (hủy không tính, đã khóa bằng test); gợi ý cần công thức giải thích được bằng số liệu; `belowMin` hiện chỉ dùng tồn khả dụng và `minStock`, chưa dùng dự báo tiêu thụ.
9. (3.5) Import CSV và đơn đã đặt phải đi qua cùng `post_document`, idempotency và `DeadlockRetry`; mọi đợt ghi kho mới phải giữ `Invariants` xanh.
10. (3.5) Smoke hiệu năng chỉ ở quy mô nhỏ (656 phiếu); báo cáo gợi ý và cảnh báo cần đo lại ở quy mô lớn hơn trước khi kết luận về index (V4 chỉ khi được duyệt).
11. Suite `Invariants` kiểm TOÀN BỘ database thử nghiệm của lần chạy: nếu sau này một suite khác ghi dữ liệu cố ý sai quy ước (ví dụ test trực tiếp qua SQL), cần chạy riêng hoặc cô lập.

## 8. Danh sách file của đợt
Mới: `backend/src/test/kotlin/com/smartinventory/inventory/{LedgerInvariants,Phase33IntegrationIT,Phase33RetryIT}.kt`; `ops/tests/{Integration,Performance,Invariants}.Tests.ps1`; `docs/15_phase_3_3_acceptance.md`.
Sửa: `ops/Test-All.ps1` (`MinUnitTests` 392 -> 401), `ops/tests/Unit.Tests.ps1` (thêm 2 lớp bắt buộc), `docs/03_backend_handover.md`, `docs/04_backend_technical_decisions.md` (mục 22), `PROJECT_PROGRESS.md`.
Không sửa: mã nguồn sản xuất, V1/V2/V3, mọi test đã nghiệm thu (539 test được giữ nguyên).
