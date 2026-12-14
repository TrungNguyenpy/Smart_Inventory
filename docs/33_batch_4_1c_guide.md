# Smart Inventory — 33. Đợt 4.1c: app shell, phiên, bảng, bộ lọc, nháp

Trạng thái: **COMPLETED** (chủ dự án nghiệm thu 14/12/2026; gốc commit `8407ce3`).

## 1. Đã làm
- Khung trang: sidebar (từ 1024px) hoặc menu ngăn kéo (hẹp hơn), header, breadcrumb, trang Tổng quan, trang 404, trạng thái tải và lỗi.
- Menu theo vai trò (`docs/29` mục 4); mục chưa triển khai bị mờ, ghi số đợt.
- Cache dùng chung (TanStack Query). Hết phiên: hộp đăng nhập lại đúng tài khoản đó, nội dung trang giữ nguyên.
- Đổi tài khoản: bỏ phản hồi phiên cũ, hủy query, xóa cache, gỡ dữ liệu khỏi trang, báo các tab (`BroadcastChannel`).
- Dùng cho 4.2 trở đi, **chưa gắn vào màn nào**: `DataTable`, `FilterBar`, `useListParams`, `useDraft` (nháp và `requestId`). Mới kiểm bằng unit test.
- Không đổi Backend, database, API contract, dependency, workflow.

## 2. Ba điểm đã chốt khi nghiệm thu
| # | Quyết định |
|---|---|
| 1 | Hết phiên thì giữ nháp. **Đăng xuất chủ động thì xóa nháp** của tài khoản đó trên tab đang đăng xuất, có hỏi trước |
| 2 | Lộ trình không ghi "Người dùng" thuộc đợt nào; xếp vào 4.3 |
| 3 | Hộp đăng nhập lại chỉ nhận đúng tài khoản cũ; đổi người thì sang màn đăng nhập |

## 3. Áp dụng (PowerShell)
Tắt `npm run dev` trước. Đợt này **có file phải xóa**, ZIP không tự xóa được.
```powershell
cd D:\University\Project\Smart_Inventory
git status --short                 # phải trống
git log -1 --format=%h             # 8407ce3
Expand-Archive -Path ".\smart-inventory-4.1c.zip" -DestinationPath . -Force
Remove-Item .\admin-web\src\app\page.tsx, .\admin-web\src\components\auth\account-home.tsx, .\admin-web\src\components\auth\use-current-user.ts
Remove-Item .\admin-web\.next -Recurse -Force -ErrorAction SilentlyContinue

cd admin-web
npm ci
npm run lint
npm run typecheck
npm test                           # 116 test
npm run build
npm run dev
```
Commit (ở thư mục gốc, `git add -A` để ghi cả file đã xóa):
```powershell
cd D:\University\Project\Smart_Inventory
git add -A
git commit -m "feat(admin-web): 4.1c app shell, session handling, data table and drafts"
git push
```

## 4. Checklist nghiệm thu (Backend thật)
- [ ] 1. Lệnh ở mục 3 đều qua; `CI` và `Web CI` xanh.
- [ ] 2. OWNER thấy "Người dùng"; MANAGER không thấy; STAFF không thấy thêm "Tồn đầu", "Đảo phiếu", "Gợi ý nhập", "Import CSV", "Nhật ký". Mục mờ không bấm được.
- [ ] 3. F12, `Ctrl+Shift+M`, cỡ 768×1024: có nút menu, mở và đóng được, không cuộn ngang. Cỡ 1366×768: có sidebar.
- [ ] 4. Hết phiên: vào Đổi mật khẩu, điền ba ô. F12 → Application → Cookies → xóa `si_session`. Bấm gửi: hiện hộp đăng nhập lại. Đăng nhập lại: ba ô còn nguyên.
- [ ] 5. Tab A đăng nhập OWNER. Tab B vào `/login`, đăng nhập STAFF. Tab A tự chuyển sang "Tài khoản trên trình duyệt đã đổi", không còn tên OWNER.
- [ ] 6. Đăng xuất ở tab B: tab A cũng về màn đăng nhập.
- [ ] 7. Sau khi đăng xuất, bấm Back: không thấy dữ liệu cũ.

Mục 5 thay cho cách kiểm ở 4.1b (trước đây chỉ phát hiện khi gửi form).

## 5. Kết quả kiểm trong môi trường của trợ lý (Linux, Node 24.24.0)
| Bước | Kết quả |
|---|---|
| `npm ci`, lint, typecheck, build | PASS |
| `npm test` | PASS, 116/116 |
| Chrome + Backend **giả lập**, chế độ dev: mục 3-7, khung 1366×768 và 768×1024 | PASS |
| Backend thật, Windows, `Web CI`, tablet cảm ứng thật | NOT RUN |

## 6. Giới hạn và ghi chú cho đợt sau
- Nếu cookie đã hết hạn và người dùng bấm chuyển trang trước khi có request API nào, trang về thẳng màn đăng nhập thay vì hiện hộp. Nháp vẫn còn.
- `useListParams` dùng `useSearchParams`: trang dùng nó phải bọc `<Suspense>`.
- Form ghi (4.4): khóa nút khi đang gửi; khi `useDraft` trả `blocked`, yêu cầu người dùng kiểm tra Chứng từ rồi mới gọi `startNewRequest()`.
- 4.1d: Playwright với Backend thật, `ops/Test-Web.ps1`, `ops/Test-Full.ps1`, CI E2E.
