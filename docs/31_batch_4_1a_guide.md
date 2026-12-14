# Smart Inventory — 31. Đợt 4.1a: Admin Web khung dự án

Trạng thái: **COMPLETED** (chủ dự án nghiệm thu 14/12/2026; commit `0170062`; `Web CI` #1 và `CI` #29 xanh). Mục 4 giữ kết quả tại thời điểm bàn giao.

## 1. Phạm vi
Khung Next.js trong `admin-web/`, khóa phiên bản, design token, component cơ bản (Button, Input, Select, Field, Badge, Spinner, Skeleton, Dialog, ConfirmDialog), định dạng vi-VN, unit test, workflow `Web CI`. Chưa có đăng nhập, proxy, app shell, bảng. Không đổi Backend, database, migration, `ci.yml`, script `ops`.

Lockfile đã gồm các dependency được duyệt cho đợt sau (TanStack Query/Table, lucide-react, server-only, Playwright) để kiểm tương thích một lần; mã 4.1a chưa dùng chúng.

## 2. Yêu cầu máy
Node.js **24.24.0** (npm đi kèm). `.npmrc` bật `engine-strict`, bản Node khác sẽ bị `npm ci` từ chối.
- Với nvm-windows: `nvm install 24.24.0` rồi `nvm use 24.24.0`.
- Hoặc bộ cài `node-v24.24.0-x64.msi` từ https://nodejs.org/dist/v24.24.0/ (thay bản Node đang cài).

## 3. Áp dụng và kiểm tra (PowerShell, tại thư mục gốc repo)
```powershell
git status --short                 # phải trống
git pull
git log -1 --format=%h             # f192638
Expand-Archive -Path "$HOME\Downloads\smart-inventory-4.1a.zip" -DestinationPath . -Force
git status --short

node -v                            # v24.24.0
cd admin-web
npm ci
npm run lint
npm run typecheck
npm test                           # 35 test
npm run build
npm run dev                        # mở http://localhost:3000, Ctrl+C để dừng
cd ..
git status --short
```
Nếu PowerShell chặn `npm.ps1`, dùng `npm.cmd` thay `npm`. ZIP ghi đè `.gitattributes` và `PROJECT_PROGRESS.md`; nếu repo đã khác `f192638` thì dừng lại và báo.

## 4. Kết quả kiểm trong môi trường của trợ lý (Linux, Node 24.24.0, npm 11.21.3)
| Bước | Kết quả |
|---|---|
| `npm ci` | PASS, 0 lỗ hổng theo npm audit |
| `npm run lint` | PASS |
| `npm run typecheck` | PASS |
| `npm test` | PASS, 35/35 |
| `npm run build` | PASS |
| `npm run dev`, `npm start` | PASS (trang chủ trả 200) |
| Node sai bản bị từ chối | PASS (`EBADENGINE`) |
| Trên Windows 10 | NOT RUN |
| Workflow `Web CI` trên GitHub | NOT RUN |
| Xem giao diện bằng trình duyệt | NOT RUN |
| Test Backend (859) | NOT RUN (đợt này không đổi Backend) |

## 5. Tiêu chí nghiệm thu
- [x] `npm ci`, lint, typecheck, test, build qua trên Windows.
- [x] `npm run dev` mở được trang chủ tiếng Việt.
- [x] `package-lock.json` được commit và không đổi sau `npm ci`.
- [x] `Web CI` và `CI` (Backend) đều xanh sau khi push.

## 6. Ghi chú
- ESLint 9.39.5 đã hết hỗ trợ (npm in cảnh báo). Giữ vì plugin trong `eslint-config-next` chưa khai báo hỗ trợ ESLint 10. Chỉ dùng khi phát triển.
- Thêm ngoài bảng dependency: `vite` 8.4.2 (peer của Vitest). `@types/node` đổi sang 24.19.5 theo Node 24.
- `next.config.ts` tắt `agentRules` và `agentUpgrade` để `next dev` không tự sinh `AGENTS.md` vào repo. Khi chạy, Next in dòng "Experiments" cho `agentUpgrade`; đó không phải lỗi.
