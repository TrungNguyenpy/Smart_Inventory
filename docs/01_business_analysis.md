# Smart Inventory — 01. Business Analysis

Trạng thái: ĐÃ DUYỆT (05/12/2026). Quy tắc duyệt ở mục 2 được chủ dự án đính chính 05/12/2026 và chốt 06/12/2026.
Bài toán: kho nguyên liệu F&B, chạy độc lập, sau này nối được dữ liệu bán hàng từ QR_Order.

## 1. Ranh giới V1

### Làm ngay
- SKU: đơn vị gốc (g, ml, cái), đơn vị quy đổi, nhóm, tồn tối thiểu, cờ theo dõi lô/hạn.
- Nhà cung cấp tối giản: tên, lead time; mỗi SKU có một NCC mặc định, quy cách đặt, MOQ.
- Lô và hạn dùng, xuất theo FEFO.
- Phiếu: tồn đầu kỳ, nhập, xuất, hủy hàng, kiểm kê, đảo phiếu.
- Sổ cái `stock_movements` bất biến, idempotency bằng `request_id`.
- Cảnh báo sắp hết, sắp hết hạn, đã hết hạn (hiển thị trong web).
- Gợi ý nhập có bảng diễn giải công thức.
- Ghi nhận "đã đặt hàng" tối giản: SKU, số lượng, ngày dự kiến về, trạng thái mở/đóng.
- Đăng nhập, phân quyền, nhật ký thao tác, import CSV danh mục và tồn đầu.

### Cắt sang V2
- Công thức món (BOM) và tự trừ kho từ QR_Order.
- Quy trình mua hàng đầy đủ (duyệt PO, gửi NCC, công nợ).
- Đa kho, điều chuyển; bán thành phẩm và sản xuất.
- Giá vốn kế toán, báo cáo giá trị tồn.
- Hạn sau khi mở nắp, quét mã vạch, mobile, thông báo email/Zalo, offline.
- Dự báo theo mùa/ngày lễ, tồn an toàn theo độ lệch chuẩn.

### Chừa sẵn cho QR_Order
Phiếu có `source_type` (MANUAL, QR_ORDER) và `source_ref`; cặp này là duy nhất khi nguồn ngoài. V1 không làm API tích hợp.

Một doanh nghiệp, không multi-tenant. Giao diện một kho; schema có `location_id`.

## 2. Vai trò và quyền tối thiểu

| Hành động | OWNER | MANAGER | STAFF |
|---|---|---|---|
| Quản lý người dùng, vai trò | ✓ | | |
| Cấu hình tham số gợi ý nhập | ✓ | ✓ | |
| Tạo/sửa SKU, đơn vị, NCC | ✓ | ✓ | |
| Nhập, xuất, hủy hàng | ✓ | ✓ | ✓ |
| Ghi lùi ngày (≤ 48 giờ) | ✓ | ✓ | |
| Ghi đè FEFO (có lý do) | ✓ | ✓ | |
| Đếm kiểm kê | ✓ | ✓ | ✓ |
| Duyệt kiểm kê (chưa từng đếm trong đợt) | ✓ | ✓ | |
| Lập yêu cầu đảo phiếu | ✓ | ✓ | |
| Duyệt đảo phiếu (không phải người yêu cầu) | ✓ | ✓ | |
| Ghi nhận đặt hàng | ✓ | ✓ | |
| Xem tồn, cảnh báo | ✓ | ✓ | ✓ |
| Xem giá nhập, nhật ký | ✓ | ✓ | |

Không ai được sửa hoặc xóa dòng sổ cái.

### Quy tắc duyệt (kiểm kê và đảo phiếu)
- Người duyệt là MANAGER trở lên, bắt buộc có lý do.
- Kiểm kê: ai đã từng trực tiếp đếm trong đợt đều không được duyệt đợt đó, kể cả khi kết quả đã bị ghi đè. Người tạo đợt được duyệt nếu có quyền và chưa từng trực tiếp đếm trong đợt.
- Đảo phiếu: người duyệt không được là người yêu cầu đảo. Không cấm thêm người tạo hoặc ghi sổ phiếu gốc.
- Hệ quả: cần ít nhất 2 tài khoản MANAGER/OWNER.

## 3. Luồng nghiệp vụ

Vòng đời phiếu: `DRAFT → POSTED → REVERSED`, hoặc `DRAFT → CANCELLED`. Chỉ POSTED sinh biến động. Phiếu đã ghi sổ không sửa. Kiểm kê và yêu cầu đảo ở DRAFT nghĩa là đang chờ duyệt.

### 3.1 Nhập hàng
Chọn SKU → số lượng + đơn vị → lô, hạn, giá → xem trước quy đổi → ghi sổ.
- Sai đơn vị: luôn hiện "12 thùng = 144.000 ml". Yêu cầu xác nhận khi số lượng > 3 lần trung vị các lần nhập trước (cần ≥ 3 lần).
- Đã ghi sổ mới phát hiện sai: đảo phiếu, lập phiếu mới.
- Quy đổi ra số lẻ của đơn vị gốc: từ chối, không làm tròn.
- Hệ số quy đổi không sửa; quy cách mới là đơn vị mới. Dòng phiếu chụp lại hệ số.
- Không tự quy đổi khối lượng ↔ thể tích.
- Hàng nhận đã hết hạn: chặn. Cận hạn: cảnh báo.

### 3.2 Xuất
"Xuất" = lấy khỏi kho cấp cho bar/bếp, và được coi là đã tiêu thụ. Phân bổ lô FEFO; một SKU có thể tách nhiều dòng lô.
- Thiếu tồn: từ chối cả phiếu. Không ghi một phần.
- Hai người cùng xuất: một transaction, khóa theo SKU với thứ tự id cố định; DB có `CHECK (quantity >= 0)`.
- Gửi lại: cùng `request_id`, cùng nội dung → trả kết quả cũ; khác nội dung → lỗi 409.
- Số dư theo lô là bảng tổng hợp, chỉ đổi qua dòng sổ cái.

### 3.3 Hủy hàng
Bắt buộc lý do. Chọn đích danh lô. STAFF ghi sổ ngay, không cần duyệt. Không tính vào `d`.

### 3.4 Đảo phiếu
Yêu cầu đảo → người khác duyệt → sinh biến động ngược. Mỗi phiếu đảo tối đa một lần; không đảo phiếu đảo.
- Chặn nếu đảo làm âm tồn lô (phiếu nhập đã bị dùng bớt).
- Đảo phiếu xuất: trả về đúng lô cũ, kể cả lô đã hết hạn.
- Chặn nếu SKU đã có kiểm kê được duyệt với thời điểm đếm sau khi phiếu gốc ghi sổ: kiểm kê đã phản ánh thực tế, đảo nữa sẽ điều chỉnh hai lần. Sửa sai bằng đợt kiểm kê mới.

### 3.5 Kiểm kê
Tạo đợt → đếm theo lô → xem lệch → duyệt → sinh biến động điều chỉnh.
- Không đóng băng kho. Mỗi dòng chụp tồn hệ thống tại lúc lưu: `lệch = đếm − tồn_lúc_đếm`; khi duyệt cộng `lệch` vào tồn hiện tại.
- Nếu làm âm tồn: chặn, đếm lại.
- Sau khi đếm mà có phiếu ghi lùi về trước thời điểm đếm, hoặc đảo một phiếu có trước lúc đếm: chặn duyệt, đếm lại.
- Dòng chưa đếm ≠ đếm được 0.
- Lệch > 10% hoặc cả lô: yêu cầu ghi chú.
- Một SKU không nằm trong hai đợt đang mở.

### 3.6 Cận hạn và hết hạn
- Hạn dùng tính đến hết ngày ghi trên lô, múi giờ Asia/Ho_Chi_Minh.
- Cận hạn: còn ≤ số ngày cảnh báo của SKU (mặc định 7), hoặc dự kiến không dùng kịp (mục 4.3).
- Hết hạn: không cho xuất, không tính vào tồn khả dụng, chỉ được hủy.

### 3.7 Thời gian và ghi lùi ngày
- `occurred_at`: lúc việc xảy ra, dùng để tính `d`.
- `created_at`: giờ hệ thống, client không đặt được, không sửa được.
- `occurred_at` không ở tương lai, không cũ quá 48 giờ.
- Cũ hơn 5 phút so với giờ hệ thống được coi là ghi lùi: cần MANAGER trở lên.
- `occurred_at` phải sau thời điểm đếm của kiểm kê đã duyệt gần nhất của SKU đó (mốc là lúc đếm, không phải lúc bấm duyệt).
- Tồn không được âm tại thời điểm ghi.

## 4. Gợi ý nhập hàng

### 4.1 Ký hiệu
| Ký hiệu | Nghĩa | Mặc định |
|---|---|---|
| W | các ngày trọn vẹn trước hôm nay | 28 ngày |
| D | số ngày hợp lệ trong W | |
| C | tổng xuất trong D ngày đó, theo `occurred_at`, bỏ phiếu đã đảo | |
| d | tiêu thụ trung bình/ngày = C / D | |
| L | lead time (ngày) | theo SKU/NCC |
| R | chu kỳ đặt hàng | 7 ngày |
| S | số ngày tồn an toàn | 2 ngày |
| M | tồn tối thiểu đặt tay | 0 |
| O | đã đặt, chưa về | |

Không tính vào C: hủy hàng, chênh lệch kiểm kê, phiếu đảo.

### 4.2 Ngày hết hàng
1. Không có tồn khả dụng suốt cả ngày: loại.
2. Cạn giữa chừng: tính `d_tạm` từ các ngày không cạn; chỉ giữ ngày cạn nếu lượng xuất ≥ `d_tạm`.
3. Còn hàng nhưng không xuất: tính là 0.
4. Ngày trước lần nhập đầu tiên: không tính.

### 4.3 Tồn khả dụng theo hạn (U) — trừ theo FEFO
1. Chỉ lấy lô còn tồn và chưa hết hạn.
2. Sắp theo `(hạn dùng, thời điểm tạo lô, id lô)` tăng dần; lô không hạn xếp cuối.
3. `k_i = hạn_i − hôm_nay + 1` (hết hạn hôm nay thì k = 1).
4. Đặt `U_0 = 0`. Lần lượt từng lô:
   - `dùng_i = min(q_i, max(0, d × k_i − U_{i−1}))`
   - `U_i = U_{i−1} + dùng_i`
   - `nguy_cơ_bỏ_i = q_i − dùng_i`
5. `U` = giá trị `U_i` cuối cùng. Lô không hạn: `dùng_i = q_i`.

Không làm tròn `d` giữa chừng, chỉ làm tròn khi hiển thị. Khi d = 0 hoặc chưa có d: U = tổng tồn còn hạn, không ước tính lượng bỏ.

### 4.4 Công thức (tên hiển thị trên UI dùng đúng các ký hiệu này)
- `SS = max(M, d × S)` — định nghĩa một lần, dùng chung cho ROP và Q
- `ROP = d × L + SS`
- `IP = U + O`
- Cần đặt khi `IP ≤ ROP` và `ROP > 0`
- `Q_thô = max(0, d × (L + R) + SS − IP)`
- `Q`: làm tròn `Q_thô` lên theo quy cách đặt, rồi bảo đảm ≥ MOQ (khi Q_thô > 0)
- `Q_max = max(0, d × (L + H) − IP)`, H = số ngày sử dụng điển hình khi nhận. Q > Q_max thì cảnh báo, không tự cắt.
- `Ngày còn lại = U / d`

### 4.5 Ví dụ (sữa tươi, ml)
C = 48.000, D = 24 → d = 2.000. L = 2, R = 7, S = 2, M = 0, O = 0, H = 30.

| Lô | q | k | d × k − U trước | dùng | nguy cơ bỏ | U sau |
|---|---|---|---|---|---|---|
| A | 3.000 | 1 | 2.000 | 2.000 | 1.000 | 2.000 |
| B | 5.000 | 20 | 38.000 | 5.000 | 0 | 7.000 |

- U = 7.000; SS = max(0, 4.000) = 4.000; ROP = 4.000 + 4.000 = 8.000; IP = 7.000 → cần đặt
- Q_thô = 18.000 + 4.000 − 7.000 = 15.000 → 2 thùng × 12.000 = 24.000
- Q_max = 64.000 − 7.000 = 57.000 → không cảnh báo
- Ngày còn lại = 3,5

### 4.6 Trường hợp biên
| Tình huống | Xử lý |
|---|---|
| D < 7 | Dùng `d` ước lượng tay nếu có (gắn nhãn); không có thì chỉ cảnh báo khi U ≤ M |
| 7 ≤ D < 14 | Tính, nhãn "độ tin cậy thấp" |
| D = 0 | Như D < 7; hiện "đang hết hàng" nếu U = 0 |
| d = 0 | Ngày còn lại = "không tiêu thụ"; chỉ bổ sung đến M |
| L = 0 | Hợp lệ: ROP = SS. R ≥ 1 |
| L chưa cấu hình | Không đề xuất số lượng, báo thiếu cấu hình |
| Không có H | Bỏ qua Q_max, ghi rõ |
| Đơn đặt quá ngày dự kiến | Vẫn tính vào O, cảnh báo |
| Nhập hàng của đơn đã đặt | Giảm O trong cùng transaction |
| Ngày xuất đột biến | Không tự loại; hiện trong diễn giải |

Màn hình gợi ý hiện: d, D, số ngày bị loại, U, O, L, R, S, M, SS, ROP, Q_thô, Q, cảnh báo.

## 5. Quyết định đã chốt

1. Ghi nhận tiêu thụ bằng phiếu xuất; không suy `d` từ chênh lệch kiểm kê.
2. Một kho trên giao diện, schema có `location_id`.
3. Theo dõi lô/hạn bật theo SKU; đã có biến động thì không đổi.
4. Hàng hết hạn chỉ được hủy.
5. Duyệt kiểm kê và đảo phiếu (mục 2).
6. Lưu giá nhập theo lô, chưa tính giá vốn.
7. Có ghi nhận "đã đặt hàng" tối giản.
8. W = 28, R = 7, S = 2, cảnh báo hạn 7 ngày.
9. Ghi lùi ngày (mục 3.7).
10. Một doanh nghiệp.

## Rủi ro cần biết
Gợi ý nhập chỉ đúng khi phiếu xuất được ghi đều. V1 hiện tỷ lệ thiếu hụt kiểm kê cạnh gợi ý.
