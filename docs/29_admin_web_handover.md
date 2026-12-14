# Smart Inventory — 29. Bàn giao cho Admin Web (giai đoạn 04)

Ngày: 14/12/2026. Đọc cùng `docs/28` (hợp đồng API) và `docs/01` (nghiệp vụ, vai trò). Tài liệu này không thay đổi nghiệp vụ hay phạm vi.

## 1. Công nghệ và phong cách đã khóa
Next.js + TypeScript + Tailwind CSS. Giao diện phẳng, gọn kiểu Linear/Notion/Stripe: bảng chặt, lọc nhanh, ưu tiên bàn phím; tránh gradient nặng, glassmorphism, phát sáng, card phình to và trang trí thừa.

## 2. Chạy Backend khi phát triển web
Theo `backend/README.md`, dùng `ops\Start-Backend.ps1`. Cổng đặt bằng `SERVER_PORT` (máy chủ dự án dùng 8081). Kiểm tra: `GET /actuator/health` trả `UP`. Cần ít nhất 2 tài khoản MANAGER/OWNER để duyệt kiểm kê và đảo phiếu.

## 3. Cần chốt ngay đầu giai đoạn 04: CORS
Backend **chưa cấu hình CORS**, nên trình duyệt không gọi thẳng được từ origin khác.

| Phương án | Nội dung |
|---|---|
| A (đề xuất) | Next.js proxy `/api/*` sang Backend (rewrites hoặc route handler). Không sửa Backend |
| B | Thêm cấu hình CORS ở Backend: đợt sửa mã mới, kèm test |

Lưu ý với A: Backend thấy IP của máy chủ Next.js, nên giới hạn đăng nhập 30 lần sai theo IP tính chung cho mọi người dùng web. Giới hạn 5 lần theo (username, IP) vẫn đúng theo tài khoản.

## 4. Đăng nhập và phân quyền
- Token 8 giờ, không refresh, không API đăng xuất: đăng xuất là client xóa token; gặp 401 `UNAUTHENTICATED` thì về màn đăng nhập.
- Nơi lưu token chốt ở giai đoạn 04. Đề xuất cookie `httpOnly` do máy chủ Next.js giữ (hợp với phương án A).
- 429 `LOGIN_THROTTLED`: hiện đếm ngược theo `Retry-After`.
- Ẩn menu và nút theo `role` chỉ để tiện dùng; server vẫn là nơi quyết định.

| Khu vực | OWNER | MANAGER | STAFF |
|---|---|---|---|
| Người dùng | ✓ | | |
| Sửa danh mục, import, tồn đầu | ✓ | ✓ | |
| Nhập, xuất, hủy, đếm kiểm kê | ✓ | ✓ | ✓ |
| Chỉ định lô, ghi lùi ngày | ✓ | ✓ | |
| Tạo/duyệt kiểm kê, đảo phiếu | ✓ | ✓ | |
| Gợi ý nhập, tạo đơn đặt, nhật ký | ✓ | ✓ | |
| Xem tồn, cảnh báo, chứng từ, đơn đặt | ✓ | ✓ | ✓ |

## 5. Màn hình và API

| Màn hình | API chính |
|---|---|
| Tổng quan cảnh báo | `GET /api/alerts` |
| Tồn kho, lô, sổ cái | `/api/inventory/stock`, `/lots`, `/movements` |
| SKU, đơn vị, nhà cung cấp | `/api/skus`, `/api/suppliers` |
| Nhập / tồn đầu | `/api/receipts[/preview]`, `/api/openings` |
| Xuất / hủy | `/api/issues[/preview]`, `/api/wastes[/preview]` |
| Chứng từ, hàng chờ duyệt đảo | `/api/documents` (`type=REVERSAL&status=DRAFT`), `/api/reversals` |
| Kiểm kê | `/api/stocktakes`, `/api/documents?type=STOCKTAKE` |
| Gợi ý nhập (bảng diễn giải) | `/api/replenishment/suggestions[/{skuId}]` |
| Đơn đã đặt | `/api/expected-orders` |
| Nhật ký | `/api/audit-logs` |
| Import | `/api/imports/*` |
| Người dùng, đổi mật khẩu | `/api/users`, `/api/auth/change-password` |

## 6. Quy tắc bắt buộc khi ghi dữ liệu
1. **`requestId`:** sinh UUID khi người dùng xác nhận một ý định ghi; giữ nguyên khi gửi lại do mất mạng, timeout hoặc 503 `RETRY_LATER`; sinh mới khi nội dung đã sửa. Không sinh mới cho mỗi lần bấm nút.
2. Khóa nút khi đang gửi. 200 kèm `Idempotent-Replayed: true` là thành công.
3. Xem trước rồi mới ghi; luôn hiện quy đổi (ví dụ "12 thung = 144.000 ml"). Xem trước chỉ để tham khảo, kết quả ghi thật có thể khác.
4. 409 `CONFIRMATION_REQUIRED`: hiện `items`, chỉ gửi `confirmLargeQuantity: true` sau khi người dùng xác nhận.
5. Lỗi theo dòng: gắn `errors[].field` (`lines[0].enteredQty`) vào đúng ô.
6. Không tự tính tồn, FEFO hay gợi ý ở client; lấy từ API. Gợi ý nhập phải hiện các số `d, D, U, O, L, R, S, M, SS, ROP, Q_thô, Q` và cảnh báo.
7. Form sửa SKU và NCC dùng PUT thay toàn bộ: gửi lại mọi giá trị hiện có.
8. `unitCost` là `null` với STAFF: ẩn cột, đừng hiện 0.
9. Số lượng thập phân: giữ dạng chuỗi trong ô nhập, tránh làm tròn kiểu số thực của JavaScript.
10. Ghi kèm `requestId` của phản hồi lỗi vào màn báo lỗi để dò log.

## 7. Import CSV (quyết định H5)
H5: không sửa Backend; Admin Web chịu trách nhiệm cho người dùng xem lại file trước khi ghi.

- **API xem trước không trả nội dung dòng**, chỉ `rows`, `valid`, `errors`. Muốn hiện bảng để người dùng soát, web phải tự đọc file ở trình duyệt.
- Đọc đúng mã: BOM `FF FE` là UTF-16LE, `FE FF` là UTF-16BE, còn lại UTF-8. Phân cách `,`, `;` hoặc tab; có thể có ô trong ngoặc kép.
- Trình tự: chọn file → web đọc và hiện bảng → gọi API preview để lấy lỗi → người dùng xác nhận → ghi. Gửi **đúng file gốc**, không gửi nội dung web đã dựng lại.
- Cảnh báo rõ khi ô tên, nhóm hoặc NCC có `??` hoặc `?` nằm giữa chữ (dấu tiếng Việt đã mất do lưu "CSV (Comma delimited)"). Khuyên lưu "Unicode Text" hoặc "CSV UTF-8". Đây là cảnh báo, không tự sửa dữ liệu.
- Kiểm thử bằng một file mất dấu và các file trong `ops/samples/excel-check/`.
- Excel có thể đổi định dạng ngày: nhắc dùng `yyyy-MM-dd` hoặc `dd/MM/yyyy`.
- Nếu đã lỡ ghi tên sai: sửa `name` của SKU bằng PUT; `code` không sửa được.
- Giới hạn: 1 MB, 500 dòng SKU, 200 dòng tồn đầu. Ghi 500 SKU mất khoảng 3,3 giây trên máy chủ dự án, nên cần trạng thái đang xử lý.

## 8. Những điều API không có (tránh thiết kế nhầm)
- Không có tham số sắp xếp; thứ tự mỗi danh sách là cố định.
- Không có API danh sách nhóm (`category` là chữ tự do). Lọc theo nhóm: gõ tay hoặc gom từ `/api/skus`.
- Danh sách người dùng chỉ OWNER gọi được, nên MANAGER không có danh sách để chọn `actorId`/`createdBy`; lọc từ tên hiện sẵn trên từng dòng.
- Tồn kho mặc định chỉ hiện SKU còn tồn (`hasStock=true`).
- Không export, không thông báo đẩy, không realtime: làm mới bằng cách gọi lại.
- Không có API loại dòng hay duyệt một phần kiểm kê.
- `/api/openings` không có API xem trước riêng; quy đổi đơn vị lấy từ `factor` của `/api/skus/{id}/units`.

Nếu giai đoạn 04 cần thêm API, báo nguyên nhân và đề xuất trước khi sửa Backend, và cập nhật `RoleMatrixIT` cùng `docs/28`.
