# Smart Inventory — 30. Giai đoạn 04 Admin Web: quyết định và lộ trình

Ngày duyệt: 14/12/2026. Đọc cùng `docs/28` (hợp đồng API) và `docs/29` (bàn giao). Tài liệu này không đổi nghiệp vụ, API hay phạm vi V1.

## 1. Quyết định đã duyệt

| # | Quyết định |
|---|---|
| C1 | Next.js Route Handler làm proxy. Không sửa CORS Backend. Giữ multipart, status, Content-Type, header cần thiết. Chỉ chuyển tiếp đến Backend đã cấu hình |
| C2 | JWT trong cookie `httpOnly`, `SameSite=Lax`, `Secure` khi HTTPS. Kiểm `Origin` cho request ghi. Không trả `accessToken` về trình duyệt, không lưu JWT trong localStorage/sessionStorage |
| C3 | Chấp nhận giới hạn đăng nhập hiện tại trong local/LAN được kiểm soát (mục 4) |
| C4 | Next.js 16 App Router, TypeScript, Tailwind CSS, npm; khóa bằng `package-lock.json` |
| C5 | TanStack Query, TanStack Table **8.21.3**, Radix UI, Vitest, Playwright. Không thêm dependency lớn khi chưa cần |
| C6 | Tiếng Việt, theme sáng, desktop-first, responsive; màn kiểm kê dùng thuận tiện trên tablet |
| C7 | Hết phiên: giữ nháp và `requestId` trong sessionStorage, gắn với tài khoản tạo; không khôi phục cho tài khoản khác; không lưu mật khẩu hay JWT |
| C8 | Không bắt buộc kiểm kê mù. Giữ quyền xem tồn hệ thống theo BA và Backend; có thể thêm nút ẩn/hiện khi đếm (không phải phân quyền) |
| C9 | Bàn giao ZIP theo đợt, chỉ file mới hoặc thay đổi |
| Khác | Node.js 24 LTS khóa đúng bản vá (`24.24.0`). Không dùng `--force`, `--legacy-peer-deps`. Script và workflow mới, không sửa `ops/Test-All.ps1` và `ci.yml` |

Yêu cầu UI/UX: dashboard chuyên nghiệp, nhất quán; sidebar, header, breadcrumb, bảng, bộ lọc, form dùng chung; đủ loading, skeleton, rỗng, lỗi, xác nhận; không dữ liệu giả trong runtime, không trang demo; mọi chức năng gọi API thật; không tính lại công thức nghiệp vụ; hiển thị RFC 9457, `requestId`, lỗi theo trường; xóa cache người dùng khi đăng xuất hoặc đổi tài khoản.

## 2. Lộ trình

4.1 Foundation; 4.2 Tra cứu; 4.3 Danh mục; 4.4 Ghi kho; 4.5 Kiểm kê và đảo phiếu; 4.6 Gợi ý nhập, đơn đã đặt, nhật ký; 4.7 Import CSV và đóng giai đoạn.

| Đợt | Nội dung | Tiêu chí nghiệm thu |
|---|---|---|
| 4.1a | Khung dự án, công cụ, design token, component cơ bản, định dạng vi-VN, CI tĩnh | `npm ci`, lint, typecheck, test, build qua trên Windows |
| 4.1b | Proxy, phiên, CSRF, đăng nhập/xuất, đổi mật khẩu | Ba vai trò đăng nhập được; JavaScript không đọc được token; sai Origin bị 403; 429 có đếm ngược |
| 4.1c | App shell, menu theo vai trò, loading/lỗi, bảng và bộ lọc, nháp và `requestId` | Desktop và tablet dùng được; hết phiên đăng nhập lại đúng; đổi tài khoản không còn dữ liệu cũ |
| 4.1d | Playwright, `ops/Test-Web.ps1`, `ops/Test-Full.ps1`, CI E2E, tài liệu | `Test-Full.ps1` PASS, CI xanh |

## 3. Yêu cầu ghi nhận cho các đợt sau (chưa triển khai)

### 4.1b
- Proxy chỉ cho phép đúng cặp (method, đường dẫn) theo `docs/28`. `POST /api/auth/login` bị chặn ở proxy, chỉ đi qua route đăng nhập của web. Không mở `/actuator`.
- Đích lấy từ biến môi trường phía server; chặn `..`, `/` mã hóa; không theo redirect.
- Header gửi đi: `Accept`, `Content-Type`, `X-Request-Id`, `Authorization` từ cookie. Header trả về: `Content-Type`, `Location` (chỉ đường dẫn), `Retry-After`, `Idempotent-Replayed`, `X-Request-Id`; `Cache-Control: no-store`.
- Body chuyển nguyên byte; giới hạn kích thước khớp Backend; có timeout. Lỗi do web sinh theo RFC 9457: `BACKEND_UNAVAILABLE`, `BACKEND_TIMEOUT`, `ORIGIN_NOT_ALLOWED`.
- `Origin` phải thuộc danh sách cấu hình `APP_ORIGINS`; không suy từ header `Host`.
- Token không được xuất hiện trong response, log, HTML hay state phía client.
- `X-Request-Id` là mã dò log (correlation ID). `requestId` trong body là khóa idempotency. Hai thứ không dùng thay nhau.
- Request ghi kèm ID người dùng; lệch với token thì 409 `SESSION_CHANGED`.

### 4.1c
- Menu hiện đủ theo vai trò; mục chưa triển khai bị disabled và có chú thích.
- Đổi tài khoản: hủy query đang chạy, bỏ response của phiên cũ, xóa cache, báo các tab khác.
- `requestId`: payload không đổi thì giữ; đổi sau khi bị Backend từ chối thì sinh mới; đổi khi chưa rõ kết quả thì cảnh báo, yêu cầu kiểm tra Chứng từ. `CONFIRMATION_REQUIRED`: giữ `requestId`, gửi lại với `confirmLargeQuantity: true`.
- Bảng và bộ lọc chỉ kiểm bằng unit test; dùng dữ liệu thật từ 4.2.

### Chốt khi nghiệm thu 4.1c (14/12/2026)
- Hết phiên thì giữ nháp; đăng xuất chủ động thì xóa nháp của tài khoản đó trên tab đang đăng xuất, có hỏi trước.
- Màn "Người dùng" thuộc đợt 4.3.
- Hộp đăng nhập lại chỉ nhận đúng tài khoản cũ.

### 4.4 trở đi
- Ô nhập số theo vi-VN (dấu phẩy thập phân) phải đổi sang dạng Backend nhận, giữ dạng chuỗi, không qua số thực. Kiểm tra lại Backend nhận chuỗi cho trường số thập phân trước khi dùng.
- `formatQuantity` chỉ để hiển thị.

### Chốt cho 4.2 (chủ dự án duyệt 14/12/2026)
Toàn bộ 4.2 chỉ đọc. Chia 4.2a Tồn kho, 4.2b Chứng từ, 4.2c Cảnh báo và Tổng quan; nghiệm thu từng đợt.

1. Tổng quan hiển thị số cảnh báo theo từng loại, bấm vào mở danh sách đã lọc. STAFF không thấy Cần đặt hàng.
2. Không làm hủy phiếu nháp trong 4.2, để 4.5.
3. Số lượng theo đơn vị gốc, không tự quy đổi. Dòng chứng từ hiện cả số lượng nhập và số lượng quy đổi.
4. Không có trang sổ cái toàn kho; sổ cái nằm trong chi tiết SKU và chi tiết chứng từ.

Chấp nhận giới hạn API: không sắp xếp theo cột; nhóm hàng lọc bằng tên chính xác (không phân biệt hoa thường); lọc người tạo bằng cách bấm tên trên dòng; không realtime, dùng nút Làm mới.

Tiến độ: 4.2a COMPLETED (14/12/2026); 4.2b COMPLETED (15/12/2026, `docs/37`, `docs/38`). 4.2c: kế hoạch `docs/39` (duyệt 15/12/2026), đã triển khai, chờ nghiệm thu (`docs/40`).

### Quy trình kiểm thử từ 4.2 (chủ dự án duyệt 14/12/2026)
Toàn văn ở `docs/36_testing_process.md`. Tóm tắt: đợt nhỏ nghiệm thu bằng `Test-Web.ps1` trên Windows cùng `CI`, `Web CI` xanh trên đúng commit; `Test-Full.ps1` khi có thay đổi Backend hoặc toàn hệ thống (so với lần `Test-Full` PASS gần nhất), cuối giai đoạn lớn, nghiệm thu Phase 4 và trước phát hành. Số test web có mức tối thiểu trong `ops/web-test-baseline.json`.

## 4. Giới hạn đã chấp nhận (C3) và checklist trước production

Backend lấy IP từ `remoteAddr`, nên qua proxy mọi người dùng web chung một IP:
- 5 lần sai theo một tên đăng nhập sẽ khóa tên đó với mọi người dùng web trong 15 phút.
- 30 lần sai tổng cộng sẽ chặn đăng nhập và đổi mật khẩu của mọi người trong 15 phút.

Chỉ chạy local hoặc LAN được kiểm soát. **Bắt buộc hoàn thành trước khi triển khai production trên Internet:**
- [ ] Backend xác định đúng IP người dùng qua proxy tin cậy (đợt Backend riêng, có test).
- [ ] HTTPS đầu cuối, cookie `Secure`.
- [ ] Rà lại `APP_ORIGINS`, địa chỉ Backend không mở công khai.
