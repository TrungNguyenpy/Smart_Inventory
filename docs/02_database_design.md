# Smart Inventory — 02. Database Design

Trạng thái: CHỜ NGHIỆM THU. Migration: `backend/src/main/resources/db/migration/V1__init.sql` (PostgreSQL 16).

## Bảng
| Bảng | Vai trò |
|---|---|
| app_users, locations, suppliers | danh mục nền |
| skus, sku_units, lots | SKU, hệ số nguyên, lô. SKU không theo hạn dùng lô có expiry_date NULL |
| documents, document_lines | phiếu; reversal là phiếu DRAFT chờ duyệt |
| stocktake_lines | đếm; DB tự chụp system_qty, counted_at |
| stock_movements | sổ cái bất biến |
| stock_balances | số dư theo (kho, lô), chỉ trigger được đổi, CHECK >= 0 |
| idempotency_keys, expected_orders, audit_log | hỗ trợ |
| v_daily_consumption | đầu vào tính d (giờ Việt Nam) |

Số lượng là BIGINT theo đơn vị gốc. `entered_qty × factor = base_qty` được CHECK.

## Ghi sổ
Backend chỉ ghi sổ qua `post_document(doc, actor, request_id, payload_hash)`:
1. Giữ request_id (request song song phải chờ).
2. Khóa phiếu, rồi khóa SKU theo thứ tự id.
3. Kiểm tra quyền, thời gian, hạn, kiểm kê.
4. Chuyển POSTED, chèn biến động; trigger cập nhật số dư.

Isolation: READ COMMITTED. Khóa ở mức SKU (đơn giản, đủ cho quy mô F&B).

Mã lỗi: SI001 bất biến/trạng thái, SI002 quyền, SI003 thời gian, SI004 dữ liệu, SI005 kiểm kê, SI409 idempotency, 23514 vi phạm CHECK (xuất âm: ck_balance_non_negative). Backend nên retry khi gặp 40P01.

## Backend phải tự lo (DB không chặn)
- Phân bổ FEFO và quyền ghi đè FEFO.
- Quyền tạo/sửa danh mục, quyền lập yêu cầu đảo.
- Ghi chú bắt buộc khi kiểm kê lệch > 10%; cảnh báo sai đơn vị.
- Tính payload_hash; công thức gợi ý nhập.
- Ghi audit cho thao tác ngoài ghi sổ.

## Giới hạn
- Chủ sở hữu bảng có thể tắt trigger. Ứng dụng nên chạy bằng role không sở hữu schema (cấu hình ở giai đoạn 03).
- Cờ `smartinv.posting` chỉ chống ghi nhầm, không chống người cố ý có quyền SQL.

## Kịch bản test
`tests/01_rules.sql`: quy tắc. `tests/02_concurrency.sql` (dblink, hai phiên thật):
1. Hai người cùng xuất 5 l khi không đủ cho cả hai: B chờ, rồi bị chặn.
2. Cùng request_id song song: một biến động.
3. Hai request_id cùng ghi một phiếu: lần hai bị từ chối.

Chưa có test: deadlock nhiều SKU, tải cao, ghi sổ đua với đếm kiểm kê.

## Chạy trên Windows (PowerShell, tại thư mục smart-inventory)
```powershell
$env:PGPASSWORD = "<mat_khau_postgres>"
$env:PGCLIENTENCODING = "UTF8"
$env:Path += ";C:\Program Files\PostgreSQL\16\bin"
dropdb -h localhost -U postgres --if-exists smartinv_test
createdb -h localhost -U postgres -E UTF8 -T template0 smartinv_test
psql -h localhost -U postgres -d smartinv_test -v ON_ERROR_STOP=1 -f backend/src/main/resources/db/migration/V1__init.sql
psql -h localhost -U postgres -d smartinv_test -f tests/01_rules.sql
psql -h localhost -U postgres -d smartinv_test -v "conn=host=localhost dbname=smartinv_test user=postgres password=$env:PGPASSWORD" -f tests/02_concurrency.sql
```
Kết quả mong đợi: `ALL RULE TESTS PASSED` và `ALL CONCURRENCY TESTS PASSED`. Dòng NOTICE báo vi phạm `ck_balance_non_negative` là chủ ý.
