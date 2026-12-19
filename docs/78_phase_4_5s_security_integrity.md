# Phase 4.5S: hoàn thiện bảo mật và toàn vẹn dữ liệu (S1, S2, S3)

Ngày: 19/12/2026. Trạng thái: **4.5S COMPLETED local 19/12/2026** (chủ dự án nghiệm thu 17:29). `CI` và `Web CI`: PASS trên commit tài liệu `7dd2f88` theo xác nhận của chủ dự án 19/12/2026 (chưa có run ID).
Gốc: `origin/main` `8d1a177`. Nghiệm thu: `Test-Full` PASS 1978/1978, FAIL 0, SKIP 0; Backend 872/872; Admin Web 1106/1106 (Web RunId `20261219-172004-c33c`, `ops/reports/full-20261219-171212/summary.json`); baseline Backend 872, Web 851 unit / 239 E2E (852 mục Web-Unit gồm 1 mục kiểm lệnh chạy). Commit nghiệm thu: ghi sau khi chủ dự án merge và cung cấp.
Không đổi migration V1-V4, allowlist, proxy, dependency, CI. Không xóa, skip hay làm yếu test.

## S1. Backend từ chối `unitCost` của STAFF
- **Hiện trạng trước đó:** Backend chỉ từ chối STAFF gửi giá khi dùng lại lô CÓ SẴN; với lô MỚI, STAFF ghi được giá. Có test (`staff may set cost on a brand new lot...`) khẳng định đúng hành vi này.
- **Sửa:** `InboundService.requireNoStaffCost`: STAFF gửi `unitCost` ở bất kỳ dòng nào (kể cả 0) -> 422 `UNIT_COST_NOT_ALLOWED`, field `lines[i].unitCost`. Dùng vai trò ĐỌC LẠI trong transaction, chạy SAU idempotency và TRƯỚC mọi đọc/ghi kho: gửi lại một request đã thành công chỉ trả kết quả cũ (không phiếu trùng, kể cả khi tài khoản bị hạ sau đó); request bị từ chối không để lại phiếu, lô hay khóa idempotency.
- **Phạm vi đường ghi:** `unitCost` chỉ nhận ở nhập kho, tồn đầu (`/api/openings`, chỉ OWNER/MANAGER), import tồn đầu (qua cùng `InboundService`) và nhập theo đơn đặt. Tất cả qua một chốt. Preview vẫn bỏ qua `unitCost`.
- **Test đổi (có chủ đích, vì test cũ mã hóa lỗi S1):** `staff may set cost on a brand new lot...` -> `staff cannot send cost on a brand new lot and nothing is written`; `an actor demoted while waiting loses cost visibility...` -> hai test (hạ quyền khi chờ khóa: gửi giá bị 422 và không ghi; không gửi giá vẫn 201 và không thấy giá). Thêm: giá 0 và dòng không mã lô, OWNER/MANAGER vẫn nhập có giá, gửi lại bị từ chối không tạo phiếu, replay sau khi hạ quyền trả kết quả cũ. Pester: thêm 1 ca `Receipts` (STAFF lô mới 422).

## S2. Xóa giá khỏi nháp khi hạ quyền
- `SessionProvider` gọi `stripPrices(userId)` mỗi khi phiên cho thấy vai trò STAFF (lúc đổi vai trò hoặc lúc tải đầu), ở mọi trang. `stripPrices` giữ `requestId`, dòng hàng, `unresolved`; thân đã gửi có giá bị gỡ giá và đánh dấu `redacted` (không gửi lại được); không tự sửa rồi gửi lại với requestId cũ.
- Hai chỗ gọi `stripPrices` đã có trong form Nhập kho/Tồn đầu được GIỮ NGUYÊN (đã nghiệm thu, có test riêng, idempotent): đây là lớp phòng thủ thứ hai, không phải đường chính.
- Test: `tests/unit/session-strip-prices.test.tsx` (5 test).

## S3. Ngăn tràn tổng tồn SKU
- **Nguy cơ (xác minh bằng mã):** `InventoryQueryService.STOCK_CTE` (dùng chung với `AlertService`) ép `sum(quantity)` của mỗi SKU về bigint trên MỌI SKU trước khi lọc/phân trang. Một SKU có tổng > Long.MAX làm hỏng danh sách tồn và cảnh báo của tất cả SKU. Backend trước đó chỉ giới hạn từng dòng 63 bit.
- **Sửa:** `SkuTotalGuard.requireRoom` (tính bằng BigInteger/numeric). Gọi SAU khi đã giữ khóa SKU `FOR NO KEY UPDATE` (cùng khóa `post_document`) và TRƯỚC khi ghi, ở mọi đường tăng tồn: nhập kho và tồn đầu (kể cả import, nhập theo đơn), duyệt đảo phiếu xuất/hủy (mức tăng = -sum(qty_delta) phiếu gốc), duyệt kiểm kê (mức tăng ròng = sum(counted - system_qty) theo SKU, đúng công thức `post_document`). Tổng đúng bằng Long.MAX hợp lệ; vượt -> 422 `STOCK_TOTAL_OVERFLOW` (không ghi gì), `items[]` có `skuId, skuCode, currentQty, addQty, maxQty` (chuỗi).
- **Đồng thời:** mọi bên ghi cùng SKU phải qua khóa trên nên tổng đọc ra là tổng thật; hai lệnh song song không cùng "vừa đủ chỗ". Giảm tồn (xuất, hủy, đảo nhập) không cần kiểm.
- **Test:** `StockOverflowIT` (7 test): đúng Long.MAX hợp lệ rồi +1 bị từ chối; vượt qua nhiều phiếu, mọi vai trò; SKU khác, danh sách tồn và cảnh báo vẫn đọc được; 8 phiếu song song (đúng 7 thành công, 1 bị từ chối); tồn đầu; duyệt đảo phiếu xuất; duyệt kiểm kê.
- **Không làm (cần quyết định):** không thêm ràng buộc ở tầng DB vì cần migration mới (V1-V4 khóa). Dữ liệu CÓ SẴN đã vượt Long.MAX (nếu có) không được tự sửa; kiểm tra bằng câu truy vấn ở mục "Kiểm tra dữ liệu có sẵn" bên dưới.

## Lịch sử chạy thật
1. Lần đầu: `Test-Full` FAIL vì `gradlew clean build` không có kết quả test (compile main xong, không thấy task test); chạy `gradlew test` trực tiếp thì chạy đủ. Nguyên nhân chưa xác định, không nằm trong patch; lần chạy sau đủ test. Đây là lỗi môi trường, không phải mã.
2. `gradlew test` hai lớp mới: 19/20 PASS; 1 FAIL ở `StockOverflowIT` (test kiểm kê).
3. **fix1** (test): lần đếm lô thứ hai lệch 50% nên Backend bắt buộc `note` (`NOTE_REQUIRED`, 422); test chưa gửi `note` nên chưa tới bước duyệt. Lỗi ở test, không ở mã sản phẩm.
4. **fix2** (test): ca Pester S1 gọi `Get-Actor 'OWNER'` nhưng harness chỉ có `MANAGER` và `STAFF`. Bỏ dòng OWNER (OWNER đã phủ ở `InboundGuardsIT`, `StockOverflowIT`). Lỗi ở test.
5. Lần chạy xanh: `full-20261219-171212`.

## Kết quả nghiệm thu
Backend 872/872 (S1 + S3: `InboundGuardsIT` 13 test, `StockOverflowIT` 7 test, 1 ca Pester mới). Web: 851 unit (5 mới ở `session-strip-prices`), 239 E2E, không đổi.

## Còn lại / giới hạn
- `CI` và `Web CI` PASS trên `7dd2f88` theo xác nhận chủ dự án; chưa có run ID.
- Không có E2E riêng cho S2 (unit test dùng `SessionProvider` thật và sessionStorage thật).
- S3 chỉ được bảo vệ ở tầng ứng dụng; ràng buộc tầng DB cần migration mới (V1-V4 khóa), chưa làm, cần quyết định riêng.
- Câu SQL kiểm tra dữ liệu có sẵn (bên dưới) chưa được ghi nhận kết quả; không tự coi là rỗng.
- Checklist kiểm tay của 4.5 vẫn chưa ghi nhận.
- `Web-Unit` 852 mục = 851 unit + 1 mục kiểm lệnh chạy; Web-E2E 242 mục = 239 E2E + 3 mục khung.

## Kiểm tra dữ liệu có sẵn (chạy một lần trên database thật, chỉ đọc)
```sql
SELECT sku_id, sum(quantity) AS total FROM stock_balances GROUP BY sku_id HAVING sum(quantity) > 9223372036854775807;
```
Kết quả phải rỗng. Nếu có dòng: báo lại, không tự sửa (cần quyết định riêng; có thể cần migration mới).
