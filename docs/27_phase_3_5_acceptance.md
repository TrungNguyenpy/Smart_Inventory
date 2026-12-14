# Smart Inventory — 27. Giai đoạn 3.5 (Inventory Intelligence): nghiệm thu và đóng Backend

Ngày: 14/12/2026. Trạng thái: **giai đoạn 3.5 COMPLETED và giai đoạn 03 Backend COMPLETED**, chủ dự án xác nhận 14/12/2026 ("Nghiệm thu 3.5.5b, đóng Backend"). Baseline: **859 test**.

## 1. Kết quả theo đợt (chủ dự án chạy `ops\Test-All.ps1` trên Windows 10)

| Đợt | Nội dung | Test-All | runId | Commit |
|---|---|---|---|---|
| 3.5.1 | Cảnh báo tồn và hạn | 719/719 | 20261212-232137-0731 | `e0ced0d` |
| 3.5.2 | Gợi ý nhập | 756/756 | 20261213-103840-35ee | `a37acc6` |
| 3.5.3a | Đơn đã đặt, migration V4 | 788/788 (787/787 trước khi khóa hash V4) | 20261213-151757-7185 (lần 787) | `5af69e8` |
| 3.5.3b | Gắn đơn vào phiếu nhập | 808/808 | 20261213-160841-259e | `4ea7516` |
| 3.5.4a | Nhật ký chỉ đọc | 824/824 | 20261213-163535-c6ba | `25b3b39` |
| 3.5.4b | Import CSV | 846/846 | 20261213-202910-9e74 | `4145aaf` |
| 3.5.5a | Tích hợp, ma trận quyền, hiệu năng, Unicode Text | 859/859 | 20261214-112251-41c8 | `4d71ad3` |

Lần cuối (859): Gradle 622, suite Unit 628, E2E 231 (Imports 7/7, Invariants 16/16, Performance 9/9). Suite tùy chọn `ExcelCsv` với file Unicode Text do Excel thật lưu: 12/12 (runId 20261214-114957-5ab5).

## 2. Phạm vi đã giao

| Nhóm | Endpoint |
|---|---|
| Cảnh báo | `GET /api/alerts` |
| Gợi ý nhập | `GET /api/replenishment/suggestions[/{skuId}]` |
| Đơn đã đặt | `/api/expected-orders` (5), `lines[].expectedOrderId` ở API nhập |
| Nhật ký | `GET /api/audit-logs` |
| Import | `/api/imports/skus[/preview]`, `/api/imports/openings[/preview]` |

Migration: chỉ thêm V4 (đã khóa, git blob `e91508715ea20a53c86057c37601cb718744d527`). V1, V2, V3 không đổi.

## 3. Quyết định đã áp dụng
QĐ1-QĐ10 và phương án B (lịch sử đã hiệu chỉnh): `docs/04` mục 27-28. D1-D6: mục 29. E1-E4: mục 30. F1-F7, G1-G3, H4: mục 31. H1-H3: mục 32.
H5 (14/12/2026): file mất dấu thành `?` không chặn ở Backend; Admin Web cảnh báo (`docs/29` mục 7).

## 4. Bất biến và kiểm soát
- Tồn chỉ đổi qua `stock_movements`; `LedgerInvariants` và suite `Invariants` chạy sau mọi suite ghi kho.
- 3.5 thêm: `received_qty` của đơn đặt bằng tổng phiếu nhập đã ghi sổ còn hiệu lực gắn với đơn.
- `requestId` dùng chung khóa giữa phiếu kho và đơn đặt, chặn dùng chéo hai chiều.
- `RoleMatrixIT` kiểm 60 endpoint theo 4 mức quyền; thêm endpoint không khai quyền thì test đỏ.

## 5. Hiệu năng smoke (một máy, backend và DB cùng máy)
- API đọc của 3.5: tối đa 56 ms với 484 SKU, 5.539 dòng audit (lần chạy 856).
- Import 500 SKU: xem trước 22 ms (ngưỡng 3 giây), ghi 3.349 ms (ngưỡng 30 giây).
- Đây là smoke, không phải kiểm thử tải.

## 6. Giới hạn còn lại
- Danh sách gợi ý nhập lọc, sắp, phân trang trong bộ nhớ; `GET /api/alerts` không lọc `type` chạy engine cho mọi SKU. Phù hợp vài trăm SKU.
- `audit_log` chưa có index. Đo 100.004 dòng trong môi trường của trợ lý: truy vấn lọc 31-64 ms. Chậm thì trình V5.
- Gợi ý nhập chỉ đúng khi phiếu xuất được ghi đều; không có dự báo mùa vụ (V2).
- File CSV mất dấu thành `?` vẫn được ghi (H5).
- `AuditFailureRollbackIT` từng lỗi một lần (`docs/23`), đã thêm thông tin chẩn đoán, chưa tái diễn, chưa rõ nguyên nhân.
- Các giới hạn của 3.4 (`docs/19` mục 10) vẫn còn.
- Chưa có: triển khai môi trường thật, sao lưu/khôi phục, CORS, API export.
- Tài liệu API (`docs/28`) viết tay, có thể lệch mã khi API thay đổi.

## 7. Đối chiếu BA V1 (`docs/01` mục 1)

| Mục BA V1 | API | Test chính (Gradle) |
|---|---|---|
| SKU: đơn vị gốc, quy đổi, nhóm, tồn tối thiểu, cờ hạn | `/api/skus` | `SkuApiIT`, `SkuPolicyTest` |
| NCC tối giản; NCC mặc định, quy cách, MOQ | `/api/suppliers`, trường của SKU | `SupplierApiIT`, `ReplenishmentEngineTest` |
| Lô, hạn dùng, FEFO | `/api/inventory/lots`, `/api/issues` | `OutboundApiIT`, `LotPolicyTest` |
| Tồn đầu, nhập, xuất, hủy | `/api/openings`, `/receipts`, `/issues`, `/wastes` | `InboundApiIT`, `OutboundApiIT`, `WasteApiIT` |
| Kiểm kê | `/api/stocktakes` | `StocktakeApiIT`, `StocktakeApprovalIT` |
| Đảo phiếu | `/api/reversals` | `ReversalApiIT`, `ReversalLifecycleIT` |
| Sổ cái bất biến, `request_id` | `/api/inventory/movements`, mọi API ghi phiếu | `LedgerInvariants`, `*IdempotencyIT`, `RoleIsolationIT` |
| Cảnh báo sắp hết, sắp hết hạn, hết hạn | `/api/alerts` (phần hiển thị web: giai đoạn 04) | `AlertApiIT` |
| Gợi ý nhập có diễn giải | `/api/replenishment/suggestions` | `ReplenishmentApiIT`, `ReplenishmentEngineTest` |
| Ghi nhận đã đặt hàng | `/api/expected-orders` | `ExpectedOrderApiIT`, `ExpectedOrderReceiptIT` |
| Đăng nhập, phân quyền, nhật ký | `/api/auth`, `/users`, `/audit-logs` | `AuthenticationIT`, `RoleMatrixIT`, `AuditLogApiIT` |
| Import CSV danh mục và tồn đầu | `/api/imports/*` | `ImportApiIT`, `ImportParserTest` |

Kết quả đối chiếu: **không thấy mục V1 nào thiếu ở tầng Backend.** Đây là đối chiếu theo danh sách mục 1 và tên test, không phải rà từng câu của BA. Cột `source_type`, `source_ref` chừa cho QR_Order đã có trong schema; V1 không làm API tích hợp. Hạng mục V2 không được triển khai.

## 8. Checklist nghiệm thu 3.5.5b
- [x] Đọc `docs/27`, `docs/28`, `docs/29`; không thấy điểm sai với cách hệ thống đang chạy.
- [x] Đồng ý giới hạn ở mục 6.
- [x] Đồng ý đóng giai đoạn 3.5 và giai đoạn 03 Backend.
- [x] CI xanh cho commit tài liệu `25578d1` và commit đóng giai đoạn `6c30e25` (chủ dự án xác nhận 14/12/2026, CI #26 và #27).

3.5.5b không đổi mã, test hay migration, nên không cần chạy lại `Test-All`.
