# Smart Inventory — 32. Đợt 4.1b: proxy, phiên đăng nhập, CSRF

Trạng thái: **COMPLETED** (chủ dự án nghiệm thu 14/12/2026; commit `649560f`).

## 1. Đã làm
- Proxy `/api/*`: chỉ 59 endpoint của `docs/28` (đủ 60 trừ đăng nhập; test đối chiếu với tài liệu). `/bff/session/login`, `/bff/session/logout`.
- Cookie `si_session` `HttpOnly`, `SameSite=Lax`, `Secure` khi origin HTTPS. Kiểm `Origin` cho mọi request ghi.
- Request ghi qua proxy phải kèm `X-SI-User`, lệch với `sub` của token thì 409 `SESSION_CHANGED`.
- Màn đăng nhập (đếm ngược 429), trang tài khoản tối thiểu, đổi mật khẩu, đăng xuất.
- Không đổi Backend, database, API contract, `ci.yml`, script `ops`, dependency.

## 2. Giới hạn kỹ thuật đã chọn
| Mục | Giá trị |
|---|---|
| Body JSON | 256 KB (Backend không đặt giới hạn riêng) |
| Body multipart | 1100 KB, khớp Backend |
| Timeout | 30 giây; import 90 giây; đăng nhập 15 giây |

Mã lỗi do máy chủ web sinh: `ORIGIN_NOT_ALLOWED` 403, `SESSION_CHANGED` 409, `PAYLOAD_TOO_LARGE`/`FILE_TOO_LARGE` 413, `UNSUPPORTED_MEDIA_TYPE` 415, `WEB_CONFIG_ERROR` 500, `BACKEND_UNAVAILABLE` 502, `BACKEND_TIMEOUT` 504; `NOT_FOUND` và `UNAUTHENTICATED` dùng lại mã của Backend.

`X-Request-Id` là mã dò log (hiện là "Mã dò log"), không phải `requestId` idempotency.

## 3. Áp dụng (PowerShell)
```powershell
cd D:\University\Project\Smart_Inventory
git status --short                 # phải trống
git log -1 --format=%h             # de8c56a
Expand-Archive -Path ".\smart-inventory-4.1b.zip" -DestinationPath . -Force

cd admin-web
Copy-Item .env.local.example .env.local    # sửa nếu Backend không ở cổng 8081
npm ci
npm run lint
npm run typecheck
npm test                           # 79 test
npm run build
npm run dev                        # http://localhost:3000
```
Backend chạy ở cửa sổ khác, từ thư mục gốc: `.\ops\Start-Backend.ps1`.

Mở đúng `http://localhost:3000`. Muốn vào qua địa chỉ khác (LAN) thì thêm vào `APP_ORIGINS`, rồi chạy `npm run build; npm start`. Ở `npm run dev`, địa chỉ khác `localhost` (kể cả `127.0.0.1`) bị Next.js chặn tài nguyên dev: bấm Đăng nhập không có phản ứng.

## 4. Tạo tài khoản MANAGER và STAFF để thử
Chỉ cần nếu chưa có. Gọi API thật, mật khẩu nhập tay, không lưu ra file. Dán khai báo hàm trước, rồi dán từng lệnh có nhập mật khẩu một.
```powershell
$api = "http://127.0.0.1:8081"
function Read-Plain($prompt) { [System.Net.NetworkCredential]::new("", (Read-Host $prompt -AsSecureString)).Password }
function Send-Json($path, $body, $headers = @{}) {
  Invoke-RestMethod "$api$path" -Method Post -Headers $headers -ContentType "application/json; charset=utf-8" `
    -Body ([Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json)))
}
$login = Send-Json "/api/auth/login" @{ username = (Read-Host "Ten dang nhap OWNER"); password = (Read-Plain "Mat khau OWNER") }
$h = @{ Authorization = "Bearer $($login.accessToken)" }
Send-Json "/api/users" @{ username = "manager1"; fullName = "Quan ly 1"; role = "MANAGER"; password = (Read-Plain "Mat khau manager1 (tu 12 ky tu)") } $h
Send-Json "/api/users" @{ username = "staff1"; fullName = "Nhan vien 1"; role = "STAFF"; password = (Read-Plain "Mat khau staff1 (tu 12 ky tu)") } $h
Remove-Variable login, h
```

## 5. Checklist nghiệm thu (Backend thật)
- [ ] Lệnh ở mục 3 đều qua; `Web CI` và `CI` xanh sau khi push.
- [ ] OWNER, MANAGER, STAFF đăng nhập được, hiện đúng tên và vai trò.
- [ ] DevTools: cookie `si_session` có `HttpOnly`; `document.cookie` không thấy nó. Gọi `/bff/session/login` bằng PowerShell (kèm header `Origin: http://localhost:3000`): nội dung trả về không có `accessToken`.
- [ ] Sai Origin: `curl.exe -i -X POST http://localhost:3000/bff/session/login -H "Origin: http://evil.example"` trả `403`, `ORIGIN_NOT_ALLOWED`.
- [ ] Nhập sai với tên `thu-429`: 5 lần đầu báo sai, lần thứ 6 hiện đếm ngược. (Khởi động lại Backend để xóa bộ đếm.)
- [ ] Đổi mật khẩu `staff1`: mật khẩu cũ bị từ chối, mới đăng nhập được.
- [ ] Đăng xuất rồi mở `/`: về màn đăng nhập.
- [ ] Tab A đăng nhập OWNER, mở trang đổi mật khẩu. Tab B vào `/login`, đăng nhập STAFF. Gửi form ở tab A: báo đã đổi tài khoản, không đổi gì.
- [ ] Tắt Backend rồi tải lại trang chủ: báo không kết nối được, có mã dò log.

## 6. Kết quả kiểm trong môi trường của trợ lý (Linux, Node 24.24.0)
| Bước | Kết quả |
|---|---|
| `npm ci`, lint, typecheck, build | PASS |
| `npm test` | PASS, 79/79 |
| Bản build + Chrome với Backend **giả lập**: đăng nhập, cookie, đổi mật khẩu, đăng xuất, 429 | PASS |
| Với Backend thật | NOT RUN (môi trường không tải được Maven) |
| Windows 10, đoạn PowerShell ở mục 4, `Web CI` | NOT RUN |

## 7. Còn lại cho đợt sau
4.1c: app shell và menu, cache dùng chung, hộp đăng nhập lại, báo giữa các tab, nháp và `requestId`. Hiện hết phiên thì chuyển thẳng về màn đăng nhập. 4.1d: Playwright với Backend thật.
