# Phase 4.3d: Người dùng (kế hoạch chi tiết)

Trạng thái: **ĐÃ DUYỆT 17/12/2026** (U1-U12 theo mặc định, kèm 11 yêu cầu bổ sung). Đã triển khai, bàn giao ở `docs/50`, chờ nghiệm thu.
Căn cứ: `docs/42` (4.3d, Q8, Q13), `docs/43` (quy ước form), `docs/45`-`docs/48` (4.3b, 4.3c đã COMPLETED local), mã Backend `UserAdminService`, `PasswordPolicy`. Nền: `origin/main` = `8403eaa`, baseline 332 unit / 76 E2E. Đợt nhỏ theo cải tiến B và C: nghiệm thu bằng `Test-Web.ps1` đầy đủ (commit trước, cây sạch), CI không chặn.

## 1. Đã đối chiếu Backend (không đổi)

| Điều | Sự thật trong mã |
|---|---|
| Quyền | Mọi `/api/users/**` chỉ OWNER; MANAGER, STAFF nhận 403 kể cả khi xem. Cả 8 điểm cuối đã có trong allowlist; không sửa allowlist, proxy hay Backend |
| Tạo | `POST /api/users` `{username, fullName, role, password}` → 201. `username` cắt khoảng trắng, chữ thường, `^[a-z0-9][a-z0-9._-]{2,49}$`, bất biến. `fullName` 1-100 ký tự sau cắt. 409 `USERNAME_TAKEN` |
| Mật khẩu | Không rỗng (`isBlank`), **>= 12 ký tự, <= 72 byte UTF-8**, không trùng tên đăng nhập (cắt và hạ chữ thường). Backend **không cắt** mật khẩu. Thông báo lỗi không chứa mật khẩu |
| Sửa họ tên | `PATCH /api/users/{id}` `{fullName}`; cùng tên là no-op |
| Đổi vai trò | `PUT /api/users/{id}/role` `{role}`; cùng vai trò là no-op; hạ quyền OWNER hoạt động cuối → 409 `LAST_OWNER`. Tự hạ quyền được phép khi còn OWNER hoạt động khác |
| Khóa/mở | `POST .../deactivate`, `.../activate`, không body; no-op nếu đã ở trạng thái đó; khóa OWNER cuối → 409 `LAST_OWNER`. Không có xóa người dùng |
| Đặt lại mật khẩu | `POST .../reset-password` `{newPassword}` → 204; tự đặt lại → 422 `SELF_RESET_NOT_ALLOWED`; không có API đọc để kiểm tra kết quả |
| Hiệu lực | Vai trò và `is_active` đọc từ database mỗi request: đổi vai trò, khóa có hiệu lực ngay ở request kế tiếp. Token thu hồi riêng lẻ không được (F4): **đổi mật khẩu không đăng xuất phiên cũ; mở lại tài khoản làm token chưa hết hạn dùng được lại** (ttl mặc định 8 giờ, cấu hình được) |
| Phiên bị khóa | 401 `UNAUTHENTICATED` giống hết phiên (F5); đăng nhập lại báo `INVALID_CREDENTIALS` |
| Q13c | Đã có từ 4.3a: `session-provider.tsx` gọi `discardRoleScopedData` khi vai trò của chính mình đổi. 4.3d chỉ dùng lại, không sửa |

## 2. Phạm vi

Làm: `/users` (danh sách), `/users/new`, `/users/{id}` (chi tiết và hành động); bật menu "Người dùng" (OWNER); breadcrumb nhóm "Quản trị".
Không làm: xóa người dùng (Backend không có); tự đặt lại mật khẩu (dùng `/account/password` đã có); sinh mật khẩu hay buộc đổi lần đầu (F11); thu hồi token; Backend, migration, API contract, allowlist, proxy, dependency, CI.

## 3. Giao diện và luồng

| Trang | Nội dung |
|---|---|
| `/users` | Bảng: Tên đăng nhập, Họ tên, Vai trò, Trạng thái, Ngày tạo; dòng của chính mình có nhãn "(bạn)". Lọc `q`, Vai trò, Trạng thái (trên URL, như danh sách SKU). Nút "Thêm người dùng" |
| `/users/new` | Tên đăng nhập, Họ tên, Vai trò, Mật khẩu, Nhập lại mật khẩu. **Không chọn sẵn vai trò.** Có nháp cho tên đăng nhập, họ tên, vai trò; **mật khẩu không bao giờ vào nháp** |
| `/users/{id}` | Facts và các hành động dạng hộp thoại: **Sửa họ tên**, **Đổi vai trò**, **Khóa/Mở lại**, **Đặt lại mật khẩu**. Không có trang `/users/{id}/edit` |

Quy tắc theo chủ thể:
- **Người khác:** đủ bốn hành động.
- **Chính mình:** Sửa họ tên được; Đổi vai trò được kèm xác nhận mạnh (mục 4); **không có nút Khóa** (Q8) kèm một dòng giải thích; **không có nút Đặt lại mật khẩu**, thay bằng liên kết tới `/account/password`.

## 4. Quy tắc an toàn

| Chủ đề | Quy tắc |
|---|---|
| Quyền truy cập | MANAGER, STAFF vào `/users...` thấy "Không có quyền truy cập" (`RequireRole`) và **không gọi API**; menu không có mục; gọi tay qua BFF nhận 403 |
| Mật khẩu | Không vào nháp, `sessionStorage`, URL, `useMutation` hay log. Gọi bằng `apiFetch` trực tiếp. Ô nhập `type="password"`, `autoComplete="new-password"`, không nút hiện mật khẩu. State xóa sau khi xong (thành công hoặc rời trang). Kiểm ở trình duyệt theo đúng Backend (12 ký tự, 72 byte UTF-8 đếm bằng `TextEncoder`, không rỗng, không trùng tên đăng nhập, hai ô khớp); lỗi hiện đúng ô, thông báo không lặp lại mật khẩu |
| Tạo | Hộp xác nhận luôn hiện: tên đăng nhập chuẩn hóa (không đổi được sau khi tạo), họ tên, vai trò. Chọn OWNER có thêm cảnh báo "OWNER có toàn quyền, gồm quản lý người dùng". 409 `USERNAME_TAKEN` vào ô tên đăng nhập, không kết luận là của mình |
| Tạo, kết quả chưa rõ | Khóa form, không tự gửi lại; "Kiểm tra" tìm theo tên đăng nhập: thấy thì chỉ có liên kết "Mở bản ghi", **không kết luận do mình tạo** (như SKU ở 4.3b); không thấy thì cho "Gửi lại" qua xác nhận lại. Mật khẩu chỉ nằm trong bộ nhớ của form đang mở |
| Đổi vai trò (người khác) | Chọn vai trò mới, xác nhận nêu từ vai trò nào sang vai trò nào và hiệu lực ngay ở request kế tiếp của họ; dữ liệu họ đã tải trong tab đang mở có thể còn đến khi họ tải lại (F6). 409 `LAST_OWNER` hiện đúng thông báo của Backend |
| Tự hạ quyền | Xác nhận mạnh: nêu rõ sẽ mất quyền quản lý người dùng ngay, phải **gõ lại tên đăng nhập của mình** mới bật nút. Thành công: tải lại `me`, dữ liệu theo quyền cũ bị bỏ (có sẵn), chuyển về `/`; menu và quyền cập nhật |
| Khóa/Mở | Xác nhận với nội dung đúng giới hạn: khóa chặn ngay mọi request của họ nhưng **không "đăng xuất"** theo nghĩa thu hồi token; mở lại làm token chưa hết hạn dùng được lại (F4). 409 `LAST_OWNER` hiện đúng |
| Đặt lại mật khẩu | Hộp thoại (mật khẩu mới + nhập lại), xác nhận nêu: mật khẩu cũ không còn đăng nhập được, **phiên đang mở của họ không bị đóng** (F4). Chỉ OWNER và chỉ cho người khác |
| Đặt lại, kết quả chưa rõ | Không có API đọc để kiểm tra. Nói rõ điều đó; cho "Đặt lại lần nữa" thủ công vì kết quả cuối giống nhau (idempotent), không tự gửi lại |
| Thao tác idempotent khác (PATCH, đổi vai trò, khóa/mở) | Kết quả chưa rõ: khóa hộp thoại, "Kiểm tra" đọc lại `GET /api/users/{id}` và so với nội dung đã gửi; chưa khớp mới cho gửi lại (không tự retry) |
| Chống gửi lặp, 401, 403 | Như 4.3a/4.3b: khóa bằng `useRef`, 401 xử lý im lặng, 403 làm mới `me` (`refreshRoleOnForbidden`) |
| Cache | Khóa `["users"]` (danh sách) và `["users", id]` (chi tiết). Sau ghi: đặt lại chi tiết từ phản hồi, làm mất hiệu lực danh sách. Mục tiêu là chính mình: thêm làm mất hiệu lực `["me"]` (họ tên, vai trò). Không số lớn trong đợt này nên đọc bằng `apiFetch` bình thường |

## 5. Tệp dự kiến

Mới: `src/lib/users.ts`; `src/components/users/{user-list,user-detail,user-form,user-dialogs}.tsx` (hộp thoại sửa họ tên, đổi vai trò, đặt lại mật khẩu, có thể tách file); `src/app/(app)/users/{page.tsx,new/page.tsx,[userId]/page.tsx}`; `tests/unit/users.test.tsx`; `e2e/users.spec.ts`.
Sửa mã đã nghiệm thu (cần duyệt, U10): `src/components/shell/nav.ts` (bỏ `batch: "4.3"` của "Người dùng", thêm breadcrumb `/users`, `/users/new`, `/users/{id}` nhóm "Quản trị"); `tests/unit/shell.test.tsx` (danh sách liên kết của OWNER thêm "Người dùng", giữ nguyên ý kiểm; thêm kiểm MANAGER, STAFF không thấy mục này); `e2e/support/backend.ts` (chỉ thêm `createUserAccount`/`setUserActive` nếu cần).
Không sửa: `session-provider.tsx`, `query-client.ts` (Q13c đã có), `change-password-form.tsx`, `apiFetch`, `useListParams`.
Tài liệu: `docs/50` (bàn giao), `docs/36` (dòng baseline khi nghiệm thu), `PROJECT_PROGRESS.md`.

## 6. Kiểm thử

Ước lượng (không phải cam kết): **+40 unit / +14 E2E**, baseline đề xuất 372 / 90, báo số thực sau khi làm. Nền hiện hành 332 / 76 phải được bảo toàn.

Unit: phân quyền ba vai trò (không gọi API với MANAGER, STAFF); danh sách (tham số API, nhãn "(bạn)", lọc); kiểm tra tạo (tên đăng nhập, họ tên, vai trò chưa chọn, mật khẩu 11 ký tự, 73 byte kể cả ký tự có dấu, trùng tên đăng nhập, hai ô không khớp); body POST đúng và chuẩn hóa tên đăng nhập; **mật khẩu không có trong `sessionStorage` và nháp**, state xóa sau khi xong; xác nhận tạo (có cảnh báo OWNER); 409 `USERNAME_TAKEN`; ba nhánh kết quả chưa rõ khi tạo; đổi vai trò (người khác, `LAST_OWNER`, no-op); tự hạ quyền cần gõ đúng tên đăng nhập, sau khi xong gọi tải lại `me` và chuyển về `/`; khóa/mở với nội dung F4, `LAST_OWNER`; không có nút Khóa và Đặt lại khi xem chính mình, có liên kết `/account/password`; đặt lại mật khẩu (422 theo chính sách vào ô, `SELF_RESET_NOT_ALLOWED` không xảy ra qua UI, kết quả chưa rõ cho phép đặt lại lần nữa); 403 làm mới vai trò; bấm đúp một request.
E2E (Backend thật): OWNER tạo người dùng rồi **người đó đăng nhập được** (mật khẩu không lưu ở storage); tên đăng nhập trùng; MANAGER và STAFF bị chặn ở UI và qua BFF (403); đổi vai trò MANAGER thành STAFF và phiên đang mở của họ mất quyền ngay (menu, dữ liệu giá nhập); khóa người dùng thì request kế tiếp của họ nhận 401 và không đăng nhập lại được, mở lại thì đăng nhập được; đặt lại mật khẩu thì mật khẩu cũ bị từ chối, mật khẩu mới vào được; OWNER thứ hai tự hạ quyền: về `/`, mất mục "Người dùng", `/users` báo không có quyền; chính mình không có nút Khóa và Đặt lại; sửa họ tên chính mình cập nhật tên ở thanh trên.

**Giới hạn của E2E:** nhánh `LAST_OWNER` chỉ kiểm bằng unit (phản hồi 409 giả) cùng bộ test Backend đã có (`UserAdminServiceTest`, `UserAdminLockIT`). Muốn kiểm bằng E2E phải biến một OWNER thành OWNER cuối, nghĩa là khóa hoặc hạ quyền tài khoản OWNER khởi tạo của lần chạy, việc này trái quy tắc không đụng tài khoản đó.

Quy tắc giữ nguyên: không xóa, skip hay làm yếu test cũ; test mới dùng database dùng một lần; mật khẩu trong test sinh ngẫu nhiên, không ghi vào mã; E2E dùng bộ lọc phải chờ URL cập nhật trước thao tác kế tiếp (B12 chưa sửa).

## 7. Quyết định cần bạn chốt (mặc định in đậm)

| # | Câu hỏi | Mặc định đề xuất | Lý do |
|---|---|---|---|
| U1 | Sửa họ tên, đổi vai trò, đặt lại mật khẩu là hộp thoại trên trang chi tiết hay trang riêng? | **Hộp thoại**, không có `/users/{id}/edit` | Khớp cây trang trong `docs/42`, mỗi hành động chỉ vài ô |
| U2 | Chọn sẵn vai trò khi tạo? | **Không chọn sẵn**, bắt buộc chọn | Tránh tạo nhầm quyền cao hoặc thấp |
| U3 | Tạo người dùng có hộp xác nhận không? | **Luôn có**, thêm cảnh báo khi chọn OWNER | Tên đăng nhập bất biến, OWNER có toàn quyền |
| U4 | Có nút hiện mật khẩu, thanh độ mạnh, nút sinh mật khẩu? | **Không** | Không thêm bề mặt rò rỉ; Backend không có sinh mật khẩu (F11) |
| U5 | Tự hạ quyền | **Cho, nhưng phải gõ lại tên đăng nhập**; thành công thì về `/` | Q8 đã chốt cho phép kèm xác nhận mạnh |
| U6 | Tự khóa trên giao diện | **Không có nút** (Q8), kèm dòng giải thích | Q8 đã chốt |
| U7 | Tự đặt lại mật khẩu | **Không có nút**, có liên kết `/account/password` | Backend từ chối `SELF_RESET_NOT_ALLOWED` |
| U8 | Đặt lại mật khẩu chưa rõ kết quả | **Cho "Đặt lại lần nữa" thủ công**, nói rõ không có cách kiểm tra | Idempotent, không có API đọc; `docs/42` Q4 cấm tự retry chứ không cấm gửi lại thủ công có thông báo |
| U9 | Nội dung cảnh báo về token (F4) | **Nêu đúng giới hạn**: khóa chặn ngay nhưng không thu hồi token; đổi mật khẩu không đóng phiên cũ; mở lại làm token chưa hết hạn dùng lại được. Không hứa "đăng xuất" | Đúng mã Backend |
| U10 | Duyệt sửa `nav.ts` và `shell.test.tsx` (giữ ý kiểm) | **Duyệt** | Bật menu "Người dùng" là bắt buộc |
| U11 | Kiểm `LAST_OWNER` bằng E2E? | **Không**, chỉ unit và test Backend sẵn có | Không đụng tài khoản OWNER khởi tạo |
| U12 | Số tài liệu | **`docs/49` kế hoạch, `docs/50` bàn giao 4.3d**; 4.3e dùng `docs/51` | Tiếp nối `docs/47`-`48` |

## 8. Rủi ro đã biết

- Phiên của người bị tác động: dữ liệu đã tải trong tab họ có thể còn đến khi họ tải lại hoặc gặp 403 (F6); đã nói trong hộp xác nhận.
- Không thu hồi được token (F4): chỉ khóa chặn ngay; đã nói rõ trong giao diện.
- Hai OWNER cùng thao tác: Backend tuần tự hóa bằng khóa tư vấn và kiểm `LAST_OWNER`; người sau nhận 409 hoặc 401, 403 và giao diện hiển thị đúng.
- Bcrypt chậm vài trăm mili giây khi tạo hoặc đặt lại: nút ở trạng thái đang gửi, không có thời hạn chờ ngắn hơn timeout của proxy.
- B12 (`useListParams`) vẫn là hạng mục bảo trì phải xử lý trước khi đóng Phase 4.3, ưu tiên 4.3e. `/users` dùng `useListParams`, nên E2E phải chờ URL cập nhật sau mỗi thay đổi bộ lọc.
