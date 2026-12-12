# Smart Inventory — Giai đoạn 3.4 (Stocktake & Reversal): tài liệu nghiệm thu và bàn giao sang 3.5

Ngày: 12/12/2026. Trạng thái: **3.4.4 COMPLETED và toàn bộ giai đoạn 3.4 (Stocktake & Reversal) COMPLETED**, chủ dự án xác nhận 12/12/2026. Nghiệm thu: `.\ops\Test-All.ps1` **702/702 PASS**, 0 FAIL, 0 SKIP, mã thoát 0, runId 20261212-215341-b95b; Gradle 497, Unit 503/503, `Integration34` 5/5, `Performance` 7/7, `Invariants` 15/15; 676 test cũ vẫn PASS; hash V1/V2/V3 khớp (git blob `a86ffa03`, `10150924`, `7b464b3a`); không V4; CI xanh (build-and-test, 6 phút 44 giây). Baseline trước 3.4.4: commit `bbd654d`, Test-All 676/676. **Baseline mới: 702 test.** Commit nghiệm thu mã và test: `853f1ab`.

Phạm vi 3.4.4: chỉ test tích hợp, bất biến, hiệu năng smoke và tài liệu. Không đổi mã sản xuất, không V4, V1/V2/V3 không đổi, không thêm endpoint hoặc trường response.

## 1. Danh mục API giai đoạn 3.4
| Phương thức | Đường dẫn | Quyền | Đợt |
|---|---|---|---|
| POST | `/api/reversals` `{requestId, documentId, reason}` | OWNER, MANAGER | 3.4.1 |
| POST | `/api/reversals/{id}/approve` `{requestId, reason}` | OWNER, MANAGER, khác người yêu cầu | 3.4.1 |
| POST | `/api/documents/{id}/cancel` `{reason}` | người tạo, hoặc OWNER, MANAGER | 3.4.1 |
| GET | `/api/documents?type=STOCKTAKE\|REVERSAL`, `/api/inventory/movements?type=...` | đăng nhập | 3.4.1 |
| POST | `/api/stocktakes` `{requestId, reason, skuIds[]}` | OWNER, MANAGER | 3.4.2 |
| GET | `/api/stocktakes/{id}?counted&skuId&hasVariance&page&size` | đăng nhập | 3.4.2 |
| POST | `/api/stocktakes/{id}/counts` `{requestId, lotId, unitId, enteredQty, note?}` | đăng nhập (kể cả STAFF) | 3.4.2 |
| GET | `/api/stocktakes/{id}/counts?lotId&page&size` | đăng nhập | 3.4.2 |
| POST | `/api/stocktakes/{id}/approve` `{requestId, reason}` | OWNER, MANAGER, chưa từng đếm trong đợt | 3.4.3 |

Chi tiết DTO ở `docs/04` mục 23, 24, 25.

## 2. Ma trận phân quyền
| Thao tác | Không token | STAFF | MANAGER | OWNER |
|---|---|---|---|---|
| Yêu cầu đảo | 401 | 403 `FORBIDDEN` | 201 | 201 |
| Duyệt đảo | 401 | 403 `FORBIDDEN` | 200 nếu khác người yêu cầu; tự duyệt 403 `PERMISSION_DENIED` | như MANAGER |
| Hủy DRAFT | 401 | chỉ DRAFT do chính mình tạo; của người khác 403 `PERMISSION_DENIED` | 200 (kể cả của người khác) | 200 |
| Tạo kiểm kê | 401 | 403 `FORBIDDEN` | 201 | 201 |
| Xem kiểm kê, xem lịch sử đếm | 401 | 200 | 200 | 200 |
| Đếm | 401 | 201 | 201 | 201 |
| Duyệt kiểm kê | 401 | 403 `FORBIDDEN` | 200 nếu chưa từng đếm; đã đếm (kể cả số đếm bị ghi đè) 403 `PERMISSION_DENIED` | như MANAGER |
Quy tắc đặc biệt: người tạo đợt chưa từng đếm thì được duyệt; mất quyền hoặc bị khóa trong lúc chờ khóa → 403 `PERMISSION_DENIED` / 401 (đọc lại actor sau khi giữ khóa). `unitCost` không xuất hiện với STAFF ở mọi API 3.3/3.4 (kiểm trong `Phase34IntegrationIT` và E2E `Integration34`).

## 3. Chuyển trạng thái
Phiếu kiểm kê (STOCKTAKE): `DRAFT` --duyệt (200)--> `POSTED`; `DRAFT` --hủy--> `CANCELLED`. `POSTED`, `CANCELLED` là cuối: không đếm thêm (409 `STATE_CONFLICT`), không duyệt lại (409 `STATE_CONFLICT`), POSTED không đảo được (409 `REVERSAL_NOT_ALLOWED`).
Phiếu đảo (REVERSAL): `DRAFT` (yêu cầu) --duyệt--> `POSTED` (phiếu gốc chuyển `REVERSED`); `DRAFT` --hủy/từ chối--> `CANCELLED`. Phiếu gốc chỉ đảo được khi `POSTED` (OPENING, RECEIPT, ISSUE, WASTE); mỗi phiếu gốc tối đa một phiếu đảo DRAFT/POSTED.

## 4. Mã lỗi giai đoạn 3.4
| HTTP | code | Ý nghĩa |
|---|---|---|
| 401 | UNAUTHENTICATED | không token, tài khoản bị khóa |
| 403 | FORBIDDEN / PERMISSION_DENIED | thiếu vai trò ở tầng bảo mật / quy tắc nghiệp vụ (tự duyệt, người đã đếm, hủy DRAFT của người khác) |
| 404 | NOT_FOUND | id không phải phiếu loại tương ứng |
| 409 | STATE_CONFLICT | sai trạng thái |
| 409 | REVERSAL_NOT_ALLOWED, REVERSAL_PENDING | không đảo được / đã có yêu cầu đảo mở |
| 409 | INSUFFICIENT_STOCK | đảo nhập/tồn đầu khi lô không đủ |
| 409 | STOCKTAKE_CONFLICT | kiểm kê được duyệt sau phiếu gốc chặn đảo; SI005 còn lại từ DB; đợt cũ không xác minh được |
| 409 | STOCKTAKE_SKU_BUSY | SKU đã nằm trong đợt DRAFT khác |
| 409 | STOCKTAKE_INCOMPLETE, STOCKTAKE_RETROACTIVE, STOCKTAKE_HISTORY_NEGATIVE | rào chắn duyệt |
| 409 | IDEMPOTENCY_CONFLICT | `requestId` đã dùng cho nội dung, actor hoặc thao tác khác |
| 422 | VALIDATION_FAILED, EMPTY_SCOPE, LOT_NOT_IN_SCOPE, NOTE_REQUIRED | dữ liệu không hợp lệ |
| 503 | RETRY_LATER | deadlock hết 3 lượt thử |
| 500 | INTERNAL_ERROR | lỗi không lường trước (kiểm bằng ép audit lỗi, không rò chi tiết) |
Mọi lỗi theo RFC 9457 (`application/problem+json`, có `code`, `requestId`); không lộ SQL, tên bảng, stack trace hay tên lớp (quét trong test).

## 5. Quyết định đã áp dụng
- D6-D8 (đảo phiếu, hủy DRAFT, lý do bắt buộc): `docs/04` mục 23. Q1-Q8 (kiểm kê, phạm vi, ghi chú, đếm lại, đơn vị): mục 24. A1-A7 (duyệt, hồi tố, tồn lịch sử, `preQty`/`driftQty`): mục 25.
- 3.4.4 không thay đổi quyết định nào đã duyệt trước đó.

## 6. Giao dịch, idempotency, đồng thời
- Thứ tự khóa chung: khóa tư vấn `si-inv-req:<requestId>` → phiếu → SKU tăng dần `FOR NO KEY UPDATE` → đọc lại actor → idempotency → kiểm nghiệp vụ → ghi. Một transaction; deadlock thử lại tối đa 3 lượt rồi 503 `RETRY_LATER`.
- Idempotency: `requestId` thuộc đúng một (actor, thao tác, nội dung). Replay trả kết quả đã lưu với `Idempotent-Replayed: true`, được xét TRƯỚC kiểm tra trạng thái nên vẫn replay được sau khi phiếu đổi trạng thái. 8 thao tác ghi (nhập, xuất, hủy hàng, yêu cầu đảo, duyệt đảo, tạo kiểm kê, đếm, duyệt kiểm kê) dùng chéo `requestId` cho nhau → 409 `IDEMPOTENCY_CONFLICT`, không ghi gì (56 cặp có thứ tự trong `Phase34IntegrationIT`, 30 cặp trong E2E).
- Phạm vi bảo vệ (đính chính so với kế hoạch 3.4.4): trigger `trg_stocktake_line_guard` (V1/V2) trên `stocktake_lines` INSERT/UPDATE khóa SKU rồi ném SI005 nếu SKU đã nằm trong đợt DRAFT khác, nên DB CÓ chặn hai đợt DRAFT cùng SKU (kết quả `STOCKTAKE_CONFLICT` nếu lọt tới DB); backend kiểm trước dưới khóa SKU để trả `STOCKTAKE_SKU_BUSY` rõ ràng. Phần DB KHÔNG bảo vệ: xóa dòng, chuyển trạng thái, tồn lịch sử không âm (DB chỉ chặn tồn hiện tại âm bằng `ck_balance_non_negative`; backend `checkHistory` chặn lịch sử), idempotency chéo bảng đếm. `uq_documents_one_reversal` bảo đảm ≤ 1 phiếu đảo DRAFT/POSTED mỗi phiếu gốc ở mức DB.

## 7. Bất biến sổ cái (`LedgerInvariants` và suite `Invariants`)
Đã có từ trước: tồn = sổ cái, không âm (hiện tại, lịch sử), phiếu khớp biến động, audit POST/APPROVE/CANCEL đúng một, FEFO_OVERRIDE, tiêu thụ tổng, đảo = âm phiếu gốc, kiểm kê khớp điều chỉnh. Thêm ở 3.4.4:
1. Mỗi đợt STOCKTAKE dựng qua API có đúng một `STOCKTAKE_CREATE`; đợt POSTED có đúng một `APPROVE` kiểu STOCKTAKE.
2. Số đếm hiện tại của từng dòng (`counted_qty`, `system_qty`, `counted_at`, `counted_by`) bằng lần đếm mới nhất trong lịch sử; chưa có lịch sử thì chưa đếm.
3. Lịch sử đếm ↔ audit `STOCKTAKE_COUNT` khớp HAI CHIỀU, mỗi bản ghi đúng một bản ghi đối ứng, so `request_id`, người đếm, lô, SKU, số đếm, tồn hệ thống.
4. Mỗi phiếu gốc ≤ 1 phiếu đảo DRAFT/POSTED; không đảo phiếu đảo hay kiểm kê.
5. Không SKU nào nằm trong hai đợt kiểm kê DRAFT.
6. `v_daily_consumption` khớp từng (địa điểm, SKU, ngày) với tổng xuất ISSUE POSTED.
Phân biệt fixture SQL và dữ liệu API (Gradle): các helper dựng đợt kiểm kê bằng SQL (`ReversalKit.approvedStocktake`, `draftStocktake`) ghi tường minh phiếu vào bảng `test_sql_fixture_docs` (qua `LedgerInvariants.registerFixture`); các kiểm tra "đi qua API" bỏ qua đúng các phiếu đó. Bất biến `stocktake_fixture_registry_is_consistent` đảm bảo phiếu trong danh sách phải là STOCKTAKE và không có audit của API, nên không thể giấu một phiếu API bằng cách đăng ký. E2E không dựng kiểm kê bằng SQL nên áp dụng chặt cho mọi đợt, không có ngoại lệ.
Thứ tự: suite `Invariants` (Order 89) chạy sau `Performance` (88), tức sau mọi suite ghi kho kể cả dữ liệu smoke.

## 8. Test tích hợp 3.4.4
- Gradle (14 test mới): `Phase34IntegrationIT` 8 (luồng đầy đủ, vòng đời kiểm kê, hủy rồi tạo lại, ma trận quyền 8 endpoint, hợp đồng lỗi 19 mã, idempotency chéo 56 cặp, replay sau đổi trạng thái, `v_daily_consumption`); `Phase34ConcurrencyIT` 4; `Phase34RetryIT` 2.
- Đồng bộ tất định: giữ khóa DB thật, gửi từng request, thăm dò `pg_stat_activity` (`wait_event_type = 'Lock'`) cho tới khi request thật sự chờ khóa rồi mới gửi request tiếp theo; chỉ có chu kỳ thăm dò 5 ms (hạn 30 s), không có `sleep` cố định.
- E2E (12 ca mới): `Integration34` (Order 87) 5; `Performance` +4; `Invariants` +3.

## 9. Hiệu năng smoke (kết quả thật, 12/12/2026)
Ngưỡng (không hạ): đọc và tạo < 3 giây mỗi lần gọi; duyệt kiểm kê < 10 giây; áp cho đợt 360 dòng (60 SKU × 6 lô) và 2000 dòng (200 SKU × 10 lô, mức tối đa). Mọi thao tác đo là nghiệp vụ thật trên dữ liệu hợp lệ (tạo đợt thật; duyệt đợt DRAFT đã đếm đủ; không replay, không phiếu POSTED). Warm-up: tạo 1 lần tạo+hủy; đọc 3 lần; duyệt bằng một đợt nhỏ đã duyệt trước. Số lần đo: tạo 3, đọc 7, duyệt 1 (phiếu POSTED không duyệt lặp lại được). Nguồn: `ops/reports/20261212-215341-b95b/perf-smoke.json`.

Môi trường: Windows 10 (10.0.19045), PowerShell 5.1.19041, 16 CPU logic, PostgreSQL 16.16 (Docker, Debian). Backend và test chạy cùng máy.
Dữ liệu lúc đo xong: 2411 phiếu, 6275 biến động, 2586 lô, 2418 dòng lịch sử đếm, 5472 dòng audit. Thêm 1500 phiếu ISSUE qua API; lô có nhiều biến động nhất: 49.

| Đợt | Dòng | Biến động ghi | Điều chỉnh âm / dương | Tạo (ms) min / trung vị / max | Duyệt (ms) |
|---|---|---|---|---|---|
| 360 dòng (60 SKU × 6 lô) | 360 | 240 | 120 / 120 | 45 / 45 / 51 | 44 |
| 2000 dòng (200 SKU × 10 lô) | 2000 | 1334 | 667 / 667 | 456 / 621 / 786 | 142 |

Đọc (7 lần, ms, min / trung vị / max): 360 dòng: view trang 0 14/15/22, trang 3 16/17/19, `hasVariance` 16/17/25, lịch sử đếm (size=100) 10/12/21, lịch sử theo lô 5/6/6. 2000 dòng: view trang 0 17/19/23, trang 19 25/28/35, `hasVariance` 19/20/23, lịch sử đếm 11/11/15. Các endpoint đọc 3.3: tối đa 15 ms.
Nhận xét trung thực: mọi số đo thấp hơn ngưỡng hơn 10 lần. Duyệt chỉ đo 1 lần mỗi quy mô nên không có phân bố. Độ sâu lịch sử mỗi lô chỉ tới 49 biến động (1500 phiếu ISSUE rải trên 60 SKU, FEFO), nên bước kiểm tồn lịch sử chưa bị thử với lô có hàng nghìn biến động. Đây là smoke, không phải kiểm thử tải.

## 10. Rủi ro và giới hạn còn lại
- Phản hồi duyệt trả toàn bộ `adjustments` (tới 2000 dòng) không phân trang.
- Không có API loại dòng hoặc duyệt từng phần: thiếu dòng thì hủy và tạo đợt mới.
- Phiếu kiểm kê POSTED không đảo được; sửa sai bằng đợt kiểm kê mới. Đảo một phiếu cũ sau khi đã kiểm kê trên SKU đó bị chặn (`STOCKTAKE_CONFLICT`); đảo trước khi kiểm kê làm việc duyệt kiểm kê thành `STOCKTAKE_RETROACTIVE` (đếm lại).
- Truy vấn `decision`/`approval`/ghi chú đếm quét `audit_log`, chưa có index.
- Kiểm tra tồn lịch sử khi duyệt đọc toàn bộ biến động của các lô có điều chỉnh (độ sâu lô tăng thì chậm dần).
- Test đồng thời kiểm các tình huống chọn lọc, không phải kiểm thử tải hay hỗn loạn; chưa kiểm hai người cùng đếm một lô qua nhiều nút.
- Kiểm tra tồn lịch sử khi duyệt chưa được đo với lô có độ sâu hàng nghìn biến động (xem mục 9).
- Hiệu năng chỉ là smoke trên một máy (16 CPU, backend và DB cùng máy); chưa có số đo trên môi trường triển khai.

## 11. Bàn giao sang 3.5
- `v_daily_consumption`: chỉ ISSUE `POSTED`; ISSUE đã đảo bị loại, WASTE, kiểm kê, phiếu đảo không tính; nhóm theo (địa điểm, SKU, ngày theo múi giờ `Asia/Ho_Chi_Minh`); đơn vị gốc của SKU. Tốc độ tiêu thụ và ngày còn lại của 3.5 phải dựa trên view này và nêu rõ việc ngày có xuất bị đảo sẽ giảm về 0.
- Công thức đề xuất nhập (BA mục 4.5, ví dụ Q = 24.000, còn 3,5 ngày): 3.5 cần chốt một lần (cửa sổ tính tốc độ, xử lý ngày không xuất, H = `skus.shelf_life_days`, lô hết hạn có tính vào tồn khả dụng hay không); chưa có quyết định, không giả định.
- `audit_log` không có index: nếu 3.5 thêm API nhật ký (lọc theo thực thể, người, thời gian) cần đề xuất migration `V4` và xin duyệt; 3.4 không tạo V4.
- Đừng coi `stocktake_count_history.source = 'BACKFILL'` là lần đếm của người dùng.
- Tái dùng: `DeadlockRetry`, khóa tư vấn `si-inv-req:`, `LotAvailability.CAPS_SQL`, `LedgerInvariants`, mẫu đồng bộ tất định của `Phase34ConcurrencyIT`.
