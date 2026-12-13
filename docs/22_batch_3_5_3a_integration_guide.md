# Đợt 3.5.3a: Expected Orders Foundation & V4

Trạng thái: **COMPLETED** (chủ dự án nghiệm thu 13/12/2026; Test-All 787/787 PASS, 0 FAIL, 0 SKIP, runId 20261213-151757-7185). Nền: commit `a37acc6`, Test-All 756/756, CI xanh.

## 1. Tích hợp (Windows, PowerShell)

Giải nén `phase03_batch353a.zip` đè lên thư mục gốc repo, rồi chạy **một lệnh**:

```powershell
.\ops\Test-All.ps1
```

Sau nghiệm thu, backend chạy trên `smartinv_dev` sẽ áp V4 vào database đó; từ đây không được sửa file V4.

Kỳ vọng (tính từ số test thêm, chưa chạy): Gradle 566, suite Unit 572, E2E 215, **Test-All 787**, 0 FAIL, 0 SKIP.

## 2. Migration V4 (`V4__expected_orders_idempotency.sql`)

```sql
-- V4: idempotency cho tạo đơn đã đặt (QĐ2). Không sửa V1/V2/V3.
-- NULL cho dòng có sẵn (nâng cấp từ V3).
ALTER TABLE expected_orders
  ADD COLUMN request_id   uuid,
  ADD COLUMN payload_hash text,
  ADD CONSTRAINT ck_expected_orders_request
    CHECK ((request_id IS NULL) = (payload_hash IS NULL)),
  ADD CONSTRAINT uq_expected_orders_request UNIQUE (request_id);
```

Không cần GRANT mới. `smartinv_app` không sửa được `request_id`, `payload_hash`. Hash V4 đã khóa: git blob `e91508715ea20a53c86057c37601cb718744d527`, SHA-256 `1e902bf41676400c119e1b8126e0cd4ba8b7c055e805c043340abf9a751a587f`.

## 3. API

| Method | Đường dẫn | Vai trò | Kết quả |
|---|---|---|---|
| POST | `/api/expected-orders` | OWNER, MANAGER | 201 + `Location`; gửi lại: 200 + `Idempotent-Replayed: true` |
| GET | `/api/expected-orders` | mọi vai trò | trang `{items,page,size,totalItems}` |
| GET | `/api/expected-orders/{id}` | mọi vai trò | 200 |
| POST | `/api/expected-orders/{id}/reschedule` | OWNER, MANAGER | 200; cùng ngày: không ghi, `Idempotent-Replayed: true` |
| POST | `/api/expected-orders/{id}/close` | OWNER, MANAGER | 200; đã CLOSED: không ghi, `Idempotent-Replayed: true` |

Body tạo: `{ "requestId": "<uuid>", "skuId": 1, "unitId": 2, "enteredQty": 1.5, "expectedDate": "2026-12-20" }`.
Body dời ngày: `{ "expectedDate": "2026-12-27" }`. Đóng đơn không có body.

Lọc danh sách: `status` (`OPEN`, `CLOSED`, nhiều giá trị cách nhau dấu phẩy), `skuId`, `overdue` (`true`/`false`; `false` gồm cả đơn CLOSED), `page` (từ 0), `size` (1-100).
Sắp xếp: OPEN trước, rồi `expectedDate`, `id`.

DTO:

```json
{ "id": 1, "sku": { "id": 1, "code": "SUA", "name": "Sữa", "baseUnit": "ml", "active": true },
  "orderedQty": 18000, "receivedQty": 0, "remainingQty": 18000, "expectedDate": "2026-12-20",
  "status": "OPEN", "overdue": false, "createdBy": { "id": 2, "fullName": "..." }, "createdAt": "..." }
```

Số lượng theo đơn vị gốc. `remainingQty = max(0, orderedQty - receivedQty)`, đơn CLOSED không còn tính vào O. `overdue` = OPEN, còn thiếu, `expectedDate` trước hôm nay (giờ Việt Nam). Không có giá.

## 4. Mã lỗi (RFC 9457, có `requestId`)

| HTTP | code | Khi nào |
|---|---|---|
| 401 | `UNAUTHENTICATED` | không token; tài khoản bị khóa trong lúc chờ khóa |
| 403 | `FORBIDDEN` | STAFF gọi POST |
| 403 | `PERMISSION_DENIED` | bị hạ quyền trong lúc chờ khóa |
| 404 | `NOT_FOUND` | không có đơn |
| 409 | `IDEMPOTENCY_CONFLICT` | `requestId` đã dùng cho nội dung, người hoặc nghiệp vụ khác |
| 409 | `STATE_CONFLICT` | dời ngày đơn CLOSED |
| 422 | `VALIDATION_FAILED` | thiếu/sai trường, SKU không tồn tại, đơn vị không thuộc SKU, số lượng quy đổi lẻ, ngày trước hôm nay |
| 422 | `SKU_INACTIVE` | tạo đơn cho SKU đã vô hiệu |

## 5. Hành vi chính

- Tạo đơn, trong một transaction: khóa `si-inv-req:{requestId}` (cùng khóa với mọi nghiệp vụ kho) → đọc lại actor → gửi lại theo `request_id` → kiểm chéo `idempotency_keys`, `stocktake_count_history` → kiểm dữ liệu → chèn + audit. Gửi lại được xét trước kiểm ngày và SKU.
- Chiều ngược lại: `IdempotencyService.find()` kiểm thêm `expected_orders` (thay đổi duy nhất vào mã đã nghiệm thu, ngoài một dòng quyền trong `SecurityConfig`).
- Dời ngày, đóng: khóa dòng đơn → đọc lại actor → xét trạng thái mới nhất.
- Audit: `EXPECTED_ORDER_CREATE`, `EXPECTED_ORDER_RESCHEDULE` (`from`, `to`), `EXPECTED_ORDER_CLOSE`.
- Không sinh `stock_movements`, không đổi `stock_balances`.
- Giới hạn: chặn trùng `requestId` giữa các bảng là ở tầng ứng dụng (khóa tư vấn), database chỉ đảm bảo duy nhất trong `expected_orders`.

## 6. File thay đổi

Mới: `V4__expected_orders_idempotency.sql`; `inventory/ExpectedOrderModel.kt`, `ExpectedOrderService.kt`, `ExpectedOrderController.kt`;
test `ExpectedOrderParserTest`, `ExpectedOrderApiIT`, `ExpectedOrderIdempotencyIT`, `db/ExpectedOrderMigrationIT`; `ops/tests/ExpectedOrders.Tests.ps1`; `docs/22`.

Sửa: `inventory/InboundGuards.kt`, `config/SecurityConfig.kt`; `db/FlywayMigrationIT.kt`, `db/MigrationLockTest.kt`, `web/ApplicationIT.kt` (3 → 4 phiên bản);
`ops/Test-All.ps1` (`MinUnitTests` 541 → 566), `ops/tests/Unit.Tests.ps1`, `ops/tests/Audit.Tests.ps1` (thêm V4);
`docs/03`, `docs/04`, `docs/21` (ghi CI xanh), `PROJECT_PROGRESS.md`.

## 7. Test thêm: 25 Gradle, 6 E2E

| Lớp | Số test |
|---|---|
| `ExpectedOrderParserTest` | 6 |
| `ExpectedOrderMigrationIT` | 2 |
| `ExpectedOrderApiIT` | 14 |
| `ExpectedOrderIdempotencyIT` (9 loại nghiệp vụ, hai chiều và đồng thời) | 3 |
| E2E `ExpectedOrders` | 6 |

## 8. Đã chạy và chưa chạy

Đã chạy (PostgreSQL 16, không phải qua Flyway/Spring):
- SQL V1→V3, chèn đơn, rồi V4 bằng `psql`: đơn cũ giữ nguyên, hai cột NULL.
- `ExpectedOrderService`, `IdempotencyService`, `ActorGuard`, `ReplenishmentService` thật qua harness JDBC, vai trò `smartinv_app`: 69/69 kiểm tra, gồm gửi lại, đua 4 lệnh cùng `requestId` 20 vòng, chờ khóa rồi hạ quyền/đóng đơn, O trong gợi ý nhập.
- `ExpectedOrderParserTest` 6/6 (Kotlin 2.0.21 với stub).
- Ba lớp IT mới biên dịch được với stub.

Lần chạy đầu của chủ dự án (13/12/2026, runId 20261213-151118-d8c8): Gradle 566 test, 564 pass, 2 fail; E2E chưa chạy. Cả 2 lỗi ở `ExpectedOrderMigrationIT`: seed của test thiếu `skus.track_expiry` (lỗi test, không phải lỗi migration hay backend). 17 test IT mới còn lại và 6 test parser PASS.

Patch 1: thêm `track_expiry` vào seed. Sau khi sửa, `ExpectedOrderMigrationIT` 2/2 trên PostgreSQL 16 (SQL thật, Flyway giả lập bằng `psql`).

Lần chạy sau patch 1 (chủ dự án, runId 20261213-151757-7185): **787/787 PASS**, gồm Unit 572, E2E `ExpectedOrders` 6/6, `Invariants` 15/15.

## 9. Nghiệm thu

- [x] `.\ops\Test-All.ps1` 787/787 PASS; chủ dự án xác nhận 13/12/2026.
- [x] Khóa hash V4 (`MigrationLockTest`, `Verify-MigrationHashes.ps1`, `Migration.Tests.ps1`, `preflight.ps1`).
- [x] `.\ops\Test-All.ps1` sau khi khóa hash: 788/788 PASS (runId 20261213-154607-98aa; `MinUnitTests` 567).
- [x] Commit `5af69e8`, push, CI xanh.

Chưa làm (3.5.3b): `expectedOrderId` trong API nhập kho.
