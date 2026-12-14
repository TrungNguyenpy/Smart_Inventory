# Smart Inventory — 34. Đợt 4.1d: test đầu-cuối, script kiểm thử, CI E2E

Trạng thái: **COMPLETED** (chủ dự án nghiệm thu 14/12/2026; commit `995e8d1`).

## 1. Đã làm
- 19 test Playwright trong `admin-web/e2e/`: trình duyệt thật → Next.js (bản build) → Backend thật → PostgreSQL dùng một lần.
  - Đăng nhập, cookie httpOnly, token không tới JavaScript, sai mật khẩu, giới hạn đăng nhập, đổi mật khẩu, đăng xuất.
  - Menu theo vai trò, tablet dọc.
  - Mất phiên rồi đăng nhập lại tại chỗ, đổi tài khoản giữa hai tab, khóa tài khoản.
  - Proxy: danh sách endpoint, Origin, `X-SI-User`, 403 do Backend.
- `ops/Test-Web.ps1`: kiểm thử riêng Admin Web. `ops/Test-Full.ps1`: chạy `Test-All.ps1` rồi `Test-Web.ps1`, ghi báo cáo tổng hợp.
- `web.yml`: thêm job `e2e` (chạy sau `static-checks`).
- Không sửa Backend, migration, `Test-All.ps1`, `ci.yml`, `Common.ps1`. Không thêm dependency.

Bảng, bộ lọc và bản nháp chưa gắn vào màn nào nên chưa có test đầu-cuối; hiện chỉ có unit test.

## 2. File
| Loại | File |
|---|---|
| Mới | `admin-web/playwright.config.ts`, `admin-web/e2e/**`, `ops/Test-Web.ps1`, `ops/Test-Full.ps1`, `docs/34_batch_4_1d_guide.md` |
| Sửa | `.github/workflows/web.yml`, `admin-web/package.json` (script `test:e2e`), `admin-web/vitest.config.mts` (báo cáo junit), `PROJECT_PROGRESS.md` |

## 3. Áp dụng trên Windows
Đặt ZIP ở thư mục dự án, dừng `npm run dev` nếu đang chạy, rồi:

```powershell
cd D:\University\Project\Smart_Inventory
Expand-Archive -Path .\smart-inventory-4.1d.zip -DestinationPath . -Force
```

Cài trình duyệt cho Playwright (một lần):

```powershell
cd D:\University\Project\Smart_Inventory\admin-web
npm ci
npx playwright install chromium
cd ..
```

Không muốn tải Chromium thì thêm `-BrowserChannel msedge` vào lệnh ở mục 4.

## 4. Kiểm thử
Cần Docker Desktop đang chạy, Java 21, Node.js 24.24.0.

```powershell
powershell -ExecutionPolicy Bypass -File .\ops\Test-Full.ps1
```

Chỉ chạy lại phần web (khi đã có jar từ lần `Test-All` trước và mã Backend chưa đổi):

```powershell
powershell -ExecutionPolicy Bypass -File .\ops\Test-Web.ps1
```

Mong đợi:
- Phần Backend: PASS như baseline 859 test.
- Phần web: 116 unit test và 19 test đầu-cuối, FAIL 0, SKIP 0.
- Cuối cùng: `KET QUA: PASS`.

Báo cáo: `ops\reports\full-<thời điểm>\summary.json`, kèm `test-report.json` và `junit.xml` của từng phần.

## 5. Lỗi có thể gặp
| Dấu hiệu | Cách xử lý |
|---|---|
| `Executable doesn't exist` | Chạy `npx playwright install chromium` trong `admin-web`, hoặc thêm `-BrowserChannel msedge` |
| `npm ci` báo `EPERM` | Dừng `npm run dev` hoặc tiến trình Node đang giữ file |
| `jar Backend hop le` FAIL | Chạy `Test-Full.ps1` không kèm `-SkipBuild` |
| Lỗi cú pháp PowerShell | Gửi lại nguyên văn lỗi; hai script mới chưa được chạy thử |

## 6. Đã kiểm ở môi trường của trợ lý (trước khi bàn giao)
| Bước | Kết quả |
|---|---|
| `npm ci`, lint, typecheck, unit test (116), build | PASS (Linux, Node 24.24.0) |
| 19 test Playwright với **Backend giả lập** | PASS. Chỉ chứng minh logic và selector của test |
| 19 test Playwright với **Backend thật** | NOT RUN (không tải được Gradle) |
| `Test-Web.ps1`, `Test-Full.ps1` | NOT RUN, chưa kiểm cả cú pháp (không có PowerShell) |
| Job `e2e` trên GitHub Actions | NOT RUN |
| Windows, Windows PowerShell 5.1 | NOT RUN |

## 7. Tiêu chí nghiệm thu
- [x] `Test-Full.ps1` PASS trên máy chủ dự án (Windows), thư mục báo cáo `full-20261214-210351`: Backend 859/859, Admin Web 149/149.
- [x] Container thử nghiệm được dọn (các mục dọn dẹp trong báo cáo PASS).
- [x] Commit không chứa file báo cáo.
- [x] `Web CI` #6 (cả `static-checks` và `e2e`) và `CI` #34 xanh.

## 8. Commit đề xuất
```powershell
git add -A
git commit -m "feat(admin-web): 4.1d browser tests, web test runners and CI e2e job"
git push
```

## 9. Sửa sau nghiệm thu (chủ dự án duyệt 14/12/2026)
| File | Thay đổi |
|---|---|
| `backend/.../inventory/WasteGuardsIT.kt` | Ca hạ quyền kiểm `unitCost` là `null` thay vì tìm `9191` trong cả JSON |
| `ops/Common.ps1` | `Import-EnvLocal` đọc `.env.local` bằng UTF-8 |

Trợ lý chưa biên dịch hay chạy hai thay đổi này. Kiểm trên Windows:

```powershell
cd D:\University\Project\Smart_Inventory
powershell -ExecutionPolicy Bypass -File .\ops\Test-Full.ps1
```

`Test-Full.ps1` không đọc `.env.local`, nên kiểm riêng phần mã hóa (phải in `True`):

```powershell
Set-ExecutionPolicy -Scope Process Bypass -Force
. .\ops\Common.ps1
$want = 'Ch' + [char]0x1EE7 + ' kho'
$file = Join-Path $env:TEMP 'si-env-check.txt'
[IO.File]::WriteAllText($file, "SI_CHECK=$want")
Import-EnvLocal -Path $file
$env:SI_CHECK -ceq $want
Remove-Item $file, Env:SI_CHECK
```
