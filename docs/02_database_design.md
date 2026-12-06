# Smart Inventory — 02. Database Design

Trạng thái: COMPLETED, nghiệm thu 06/12/2026 trên Docker local. PostgreSQL 16.
- `V1__init.sql`: ĐÃ KHÓA (blob `a86ffa03609b45e5a71440424e30c97ee38fc534`), không sửa.
- `V2__fix_approval_rules.sql`: ĐÃ KHÓA (blob `10150924f917100f107022daafa7743c64ca266e`), không sửa. Sửa quy tắc duyệt, thêm lịch sử đếm và `record_stocktake_count`.
- Thay đổi schema tiếp theo chỉ qua `V3__...` trở đi.

## Quy tắc duyệt
| Phiếu | Quyền duyệt | Không được duyệt |
|---|---|---|
| Kiểm kê | MANAGER, OWNER | bất kỳ ai có trong `stocktake_count_history` của đợt |
| Đảo phiếu | MANAGER, OWNER | người yêu cầu đảo (`documents.created_by` của phiếu REVERSAL) |

V1 chặn thừa người tạo đợt kiểm kê và người tạo/ghi sổ phiếu gốc; V2 bỏ hai điều kiện này.

## Bảng
| Bảng | Vai trò |
|---|---|
| app_users, locations, suppliers | danh mục nền |
| skus, sku_units, lots | SKU, hệ số nguyên, lô. SKU không theo hạn dùng lô có expiry_date NULL |
| documents, document_lines | phiếu; reversal là phiếu DRAFT chờ duyệt |
| stocktake_lines | kết quả đếm hiện tại |
| stocktake_count_history | mọi lần đếm, chỉ ghi thêm (V2) |
| stocktake_unverifiable | đợt DRAFT có từ trước V2, bị chặn (V2) |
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
- Quyền tạo/sửa danh mục, hủy phiếu DRAFT, quyền lập yêu cầu đảo.
- Ghi chú bắt buộc khi kiểm kê lệch > 10% hoặc cả lô; cảnh báo sai đơn vị.
- Tính payload_hash; công thức gợi ý nhập.
- Ghi audit cho thao tác ngoài ghi sổ.
- Gán `created_by`, `p_actor` (ghi sổ và đếm) từ người đăng nhập, không nhận từ client.
- Quyền ai được đếm: `record_stocktake_count` chỉ kiểm tra người dùng đang hoạt động.
- Từ chối `entered_qty` quá 6 chữ số thập phân: cột numeric(18,6) tự làm tròn khi chèn.

## Ghi nhận đếm (V2)
`record_stocktake_count(doc, lot, actor, qty, request_id, note)` trả về id dòng.
- Khóa `request_id`, rồi phiếu (FOR SHARE), rồi SKU; phần phiếu và SKU cùng thứ tự với `post_document`.
- Luôn chụp lại `system_qty`, `counted_at`, kể cả khi số không đổi; ghi một dòng lịch sử trong cùng transaction.
- Nội dung idempotency là (phiếu, lô, người đếm, số đếm). Cùng `request_id`, cùng nội dung: trả kết quả cũ, không chụp lại. Khác nội dung (kể cả khác SKU hay khác phiếu): SI409. Mỗi lần đếm mới dùng `request_id` mới.
- `note` KHÔNG thuộc nội dung idempotency: gửi lại với ghi chú khác vẫn trả kết quả cũ và không đổi ghi chú. Muốn đổi ghi chú thì sửa trực tiếp `stocktake_lines.note` hoặc đếm lại với `request_id` mới. `note` NULL giữ ghi chú cũ.
- Hai request song song cùng `request_id` xếp hàng bằng khóa tư vấn theo `request_id`, nên bên sau nhận kết quả cũ hoặc SI409, không bao giờ 23505 (đã kiểm chứng: trước khi thêm khóa, trường hợp khác SKU nhận 23505).
- Ghi trực tiếp `stocktake_lines` chỉ còn: tạo dòng chưa đếm, sửa ghi chú, đặt `counted_qty = NULL`, xóa dòng chưa từng đếm.

### Vì sao chọn function kèm trigger chặn
| Phương án | Nhận xét |
|---|---|
| Chỉ trigger | Không phân biệt được "đếm lại cùng số" với UPDATE khác ghi lại cùng giá trị (ORM thường ghi đủ cột) |
| Function + trigger chặn ghi trực tiếp (chọn) | Ý định đếm rõ ràng; đường ghi thẳng bị từ chối; không cần đổi role |
| Function SECURITY DEFINER + thu quyền bảng | Chặn chắc hơn, nhưng phụ thuộc cấu hình role chưa chốt (câu hỏi 4 của giai đoạn 03) |

## Dữ liệu có từ trước V2
- Backfill mỗi dòng đã đếm thành một bản ghi `BACKFILL` (người đếm cuối). Không sửa dữ liệu cũ.
- Người đếm đã bị ghi đè trước V2 KHÔNG khôi phục được. Đợt đã ghi sổ giữ nguyên, không kiểm chứng lại được.
- Mọi đợt kiểm kê DRAFT lúc áp V2 bị chặn đếm và duyệt (SI005). Xử lý: hủy (`status = 'CANCELLED'`), tạo đợt mới, đếm lại. Khi áp bằng psql, V2 in WARNING liệt kê id.
- V2 phải chạy trong một transaction; thiếu thì dừng ngay ở `LOCK TABLE`. Nên dừng ứng dụng khi áp.

## Giới hạn
- Chủ sở hữu bảng có thể tắt trigger. Ứng dụng nên chạy bằng role không sở hữu schema (cấu hình ở giai đoạn 03).
- Role ứng dụng vẫn cần quyền ghi bảng vì `post_document` không phải SECURITY DEFINER; tách role không chặn được mọi câu SQL cố ý.
- Cờ `smartinv.posting` chỉ chống ghi nhầm, không chống người cố ý có quyền SQL.
- Idempotency bao `post_document` và `record_stocktake_count`, không bao bước tạo phiếu DRAFT.
- Cờ `smartinv.counting` cùng mức bảo vệ như cờ ghi sổ.
- Quy tắc tính theo từng đợt: hủy đợt rồi mở đợt mới thì người đếm đợt cũ, nếu không đếm đợt mới, được duyệt.
- Người đếm nhiều SKU trong một transaction, hoặc sửa ghi chú trực tiếp đúng lúc đang đếm, có thể gặp deadlock (40P01): gọi theo thứ tự SKU id và retry.
- Đặt `counted_qty = NULL` làm dòng bị bỏ qua khi duyệt; DB không giới hạn ai được làm.
- Khóa ở mức SKU; chưa đo hiệu năng.

## Chưa kiểm thử
- Flyway (V1, V2 chỉ áp bằng psql).
- Kotlin/Spring Boot: chưa có code.
- Tranh chấp: deadlock nhiều SKU, tải cao, hai người cùng đếm một lô.
- Quy tắc chưa có test riêng: quyền OPENING; phiếu WASTE; cập nhật `expected_orders.received_qty`; đảo phiếu làm âm tồn; duy nhất `source_ref`; một yêu cầu đảo cho mỗi phiếu; một SKU trong hai đợt kiểm kê mở; CANCELLED; guard của SKU và lô.
- Nâng cấp schema trên dữ liệu thật, sao lưu và phục hồi.

## Kịch bản test
`tests/01_rules.sql`: quy tắc. `tests/02_concurrency.sql` (dblink, hai phiên thật):
1. Hai người cùng xuất 5 l khi không đủ cho cả hai: B chờ, rồi bị chặn.
2. Cùng request_id song song: một biến động.
3. Hai request_id cùng ghi một phiếu: lần hai bị từ chối.

4. Đếm đang mở, người đếm xin duyệt: duyệt chờ rồi bị từ chối.
5. Duyệt đang mở, có người đếm: đếm chờ rồi bị từ chối.
6. Ghi sổ đang mở, đếm cùng SKU: đếm chờ và chụp tồn mới.
7. Đếm đang mở, ghi sổ cùng SKU: ghi sổ chờ; duyệt sau đó yêu cầu đếm lại.
8. Cùng `request_id` khác SKU gửi song song: bên sau chờ rồi nhận SI409.
9. Cùng `request_id` cùng nội dung gửi song song (khác ghi chú): nhận cùng dòng, ghi chú không đổi.

`tests/03_upgrade_seed.sql` và `04_upgrade_verify.sql`: nâng cấp DB V1 đã có dữ liệu.
So với bản trước, các lệnh INSERT số đếm trong `01_rules.sql` được đổi sang `record_stocktake_count`; các khẳng định cũ giữ nguyên, kiểm thêm thông báo lỗi.

Kết quả 06/12/2026, môi trường Linux của Claude (PostgreSQL 16, psql): 3 lần liên tiếp, mỗi lần 66 PASS quy tắc và 24 PASS tranh chấp; test nâng cấp qua; áp V2 không có transaction bị từ chối.
Kết quả nghiệm thu 06/12/2026 trên Docker local Windows (chủ dự án xác nhận): ALL RULE, CONCURRENCY, UPGRADE TESTS PASSED.

## Chạy trên Docker local (PowerShell, tại gốc repo)
Giả định user DB là `postgres`. Chủ dự án đã chạy thành công trên Docker local Windows (06/12/2026). Lệnh chỉ xóa và tạo lại hai DB `smartinv_test`, `smartinv_upgrade`.
```powershell
function Run { docker @args; if ($LASTEXITCODE -ne 0) { throw "Lệnh docker lỗi" } }
$c = "smart-inv-pg"
$m = "backend/src/main/resources/db/migration"
Run exec $c rm -rf /tmp/si
Run exec $c mkdir -p /tmp/si
foreach ($f in "$m/V1__init.sql","$m/V2__fix_approval_rules.sql","tests/01_rules.sql","tests/02_concurrency.sql","tests/03_upgrade_seed.sql","tests/04_upgrade_verify.sql") { Run cp $f "${c}:/tmp/si/" }
function Sql($db, $file) { Run exec -e PGCLIENTENCODING=UTF8 $c psql -U postgres -d $db -v ON_ERROR_STOP=1 -f "/tmp/si/$file" }
function New-Db($db) { Run exec $c dropdb -U postgres --if-exists $db; Run exec $c createdb -U postgres -E UTF8 -T template0 $db }

# 1. DB trống
New-Db smartinv_test
Sql smartinv_test V1__init.sql
Run exec -e PGCLIENTENCODING=UTF8 $c psql -U postgres -d smartinv_test -v ON_ERROR_STOP=1 --single-transaction -f /tmp/si/V2__fix_approval_rules.sql
Sql smartinv_test 01_rules.sql
Run exec -e PGCLIENTENCODING=UTF8 $c psql -U postgres -d smartinv_test -v ON_ERROR_STOP=1 -v "conn=dbname=smartinv_test user=postgres" -f /tmp/si/02_concurrency.sql

# 2. DB đã có dữ liệu V1
New-Db smartinv_upgrade
Sql smartinv_upgrade V1__init.sql
Sql smartinv_upgrade 03_upgrade_seed.sql
Run exec -e PGCLIENTENCODING=UTF8 $c psql -U postgres -d smartinv_upgrade -v ON_ERROR_STOP=1 --single-transaction -f /tmp/si/V2__fix_approval_rules.sql
Sql smartinv_upgrade 04_upgrade_verify.sql
```
Mong đợi: `ALL RULE TESTS PASSED`, `ALL CONCURRENCY TESTS PASSED`, `ALL UPGRADE TESTS PASSED`. WARNING về đợt DRAFT số 2 là chủ ý.
