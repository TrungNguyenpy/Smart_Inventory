# Smart Inventory — 41. Bảo trì công cụ kiểm thử: chế độ `-Spec` (cải tiến B)

Trạng thái: **COMPLETED** (chủ dự án nghiệm thu 15/12/2026). Commit `b5c4928`; `Test-Full.ps1` PASS (`ops\reports\full-20261215-173637`): Backend 859/859, Admin Web 232/232; `CI` #44 và `Web CI` #16 xanh. Các mục 5 và 7 là ghi chép lúc bàn giao. Gốc: `0ab8b09` (HEAD `main` lúc bắt đầu, "docs: accept 4.2c"). Đây là đợt bảo trì công cụ kiểm thử độc lập, không thuộc phạm vi nghiệp vụ Phase 4.3. Chủ dự án duyệt 15/12/2026.

## 1. Đối chiếu yêu cầu
| # | Yêu cầu | Cách làm |
|---|---|---|
| 1 | `-Spec` cho `Test-Web.ps1` | `-Spec documents.spec.ts` (hoặc `e2e/documents.spec.ts`) chạy `npm run test:e2e -- e2e/documents.spec.ts` với Backend thật |
| 2 | Database dùng một lần | Không đổi: vẫn container PostgreSQL riêng của lượt chạy, Backend cổng ngẫu nhiên; không đọc `.env.local`, không dùng `smartinv_dev` |
| 3 | Kiểm tra spec hợp lệ; không PASS khi không tìm thấy test | Kiểm trước khi dùng Docker (`Resolve-WebSpec`): đúng dạng tên, file có thật, có `test(...)`. Sau khi chạy, `Assert-WebSpecResult` coi 0 test là lỗi. Playwright cũng tự trả mã 1 khi "No tests found" (đã thử) |
| 4 | Báo cáo ghi PARTIAL, tên spec, số test, PASS, FAIL, SKIP, commit | Màn hình: khối `KET QUA RIENG - PARTIAL` và dòng cuối `PARTIAL PASS/FAIL`. `test-report.json`: `info.partial`, `partialNote`, `spec`, `specTestsRun`, `specPassed`, `specFailed`, `specSkipped`, `commit`, `commitDirty` |
| 5 | Thất bại vẫn trả mã lỗi | FAIL, SKIP, 0 test, test ngoài spec, lỗi hạ tầng đều thoát mã 1 |
| 6 | PARTIAL không dùng nghiệm thu, nâng baseline, thay Test-Web đầy đủ | Ghi ở màn hình, trong báo cáo và `docs/36` mục 9. Script không bao giờ ghi `web-test-baseline.json`; `Test-Full.ps1` không truyền `-Spec` |
| 7 | Không đổi hành vi khi không có `-Spec` | Mọi nhánh mới nằm sau `$PSBoundParameters.ContainsKey('Spec')`; nhánh không `-Spec` giữ nguyên lệnh và tên mục báo cáo. `-Spec ''` bị từ chối, không rơi về chạy đầy đủ |
| 8 | Không giảm baseline | `ops/web-test-baseline.json` không đổi: `minUnitTests` 172, `minE2eTests` 44. Số 173 và 47 là **số mục** trong báo cáo `Test-Full` (172 test + `npm test`; 44 test + 3 hạ tầng), không phải số test |
| 9 | Không sửa Backend, migration, API contract, dependency, workflow | Đúng. `git diff --stat` chỉ có `ops/`, `docs/`, `PROJECT_PROGRESS.md` |
| 10 | Kiểm thử cho thành công, thất bại, spec không tồn tại | Mục 4 |
| 11 | Cập nhật docs/36 và PROJECT_PROGRESS.md | Có. Ngoài ra `docs/36` mục 7 đã sửa sang lần `Test-Full` PASS gần nhất của 4.2c (trước đó còn ghi 4.2a) |

## 2. Cách dùng
```powershell
cd D:\University\Project\Smart_Inventory
powershell -ExecutionPolicy Bypass -File .\ops\Test-Web.ps1 -Spec roles.spec.ts
# tuy chon: -SkipInstall  -BrowserChannel msedge  -Jar <jar>  -ReportRoot <thu muc>
```
Cần Docker Desktop, Java 21, Node.js 24.24.0 và jar Backend hợp lệ (như `Test-Web.ps1`). Có `npm run build` trong lượt chạy vì E2E dùng bản build. Không ghép với `-E2eOnly`.

Ví dụ kết quả (định dạng, chưa chạy thật):
```
=== KET QUA RIENG - PARTIAL (khong dung de nghiem thu) ===
Spec: roles.spec.ts   Commit: 0ab8b09 (co thay doi chua commit)
Test da chay: 4   PASS 4   FAIL 0   SKIP 0
KET QUA: PARTIAL PASS (... muc, chi spec roles.spec.ts) - ma thoat 0. KHONG dung de nghiem thu; chay Test-Web.ps1 day du.
```

## 3. File
| Loại | File |
|---|---|
| Mới | `ops/tests/WebSpec.ps1` (kiểm tra spec, đếm kết quả, lấy commit); `ops/tests/WebSpec.SelfTest.ps1` (tự kiểm); `docs/41_test_tooling_spec_mode.md` |
| Sửa | `ops/Test-Web.ps1` (tham số `-Spec`, nhánh PARTIAL); `docs/36_testing_process.md` (mục 7, 8, 9); `PROJECT_PROGRESS.md` |

PowerShell: chỉ ASCII, CRLF, tương thích Windows PowerShell 5.1.

## 4. Minh chứng cho chế độ `-Spec`
**A. Tự kiểm tự động (không cần Docker, Java, Node):**
```powershell
powershell -ExecutionPolicy Bypass -File .\ops\tests\WebSpec.SelfTest.ps1
powershell -ExecutionPolicy Bypass -File .\ops\tests\WebBaseline.SelfTest.ps1
```
`WebSpec.SelfTest.ps1` có các ca: cú pháp; spec hợp lệ (có và không tiền tố `e2e/`); spec không tồn tại, rỗng, đường dẫn cha, thư mục con, ký tự lạ, không phải `.spec.ts`, trùng tên thư mục, không có test; mọi file spec thật của dự án hợp lệ; JUnit giả cho **thành công** (chạy 5, PASS 5), **test thất bại** (FAIL 1), SKIP, **không có test nào**, test ngoài spec, thiếu file JUnit; lấy commit (trong và ngoài repo git); và bốn lần gọi `Test-Web.ps1 -Spec ...` trong tiến trình con (spec không tồn tại, ghép `-E2eOnly`, chỉ có khoảng trắng, đường dẫn cha) kiểm **mã thoát 1**, thông báo, và `test-report.json` có `partial`, `spec`, `commit`. Tất cả dừng trước Docker.

**B. Chạy thật (cần Docker) — thành công:**
```powershell
powershell -ExecutionPolicy Bypass -File .\ops\Test-Web.ps1 -Spec roles.spec.ts
echo $LASTEXITCODE     # 0
```
**C. Chạy thật — test thất bại (tùy chọn, tạo file tạm, KHÔNG commit):**
```powershell
@'
import { expect, test } from "@playwright/test";
test("co y that bai", async () => { expect(1).toBe(2); });
'@ | Set-Content -Encoding UTF8 .\admin-web\e2e\zz-demo.spec.ts
powershell -ExecutionPolicy Bypass -File .\ops\Test-Web.ps1 -Spec zz-demo.spec.ts
echo $LASTEXITCODE     # 1, dong cuoi PARTIAL FAIL
Remove-Item .\admin-web\e2e\zz-demo.spec.ts
```
**D. Spec không tồn tại:** `... -Spec khong-co.spec.ts` thoát mã 1 ngay, không khởi động Docker (đã gồm trong A).

## 5. Kết quả ở môi trường của trợ lý
| Bước | Kết quả |
|---|---|
| Mọi file PowerShell mới và sửa (`Test-Web.ps1`, `WebSpec.ps1`, `WebSpec.SelfTest.ps1`) | **NOT RUN**, kể cả kiểm cú pháp: môi trường không có PowerShell. Đã soát tay, kiểm ASCII và CRLF |
| `Test-Web.ps1 -Spec`, `WebSpec.SelfTest.ps1`, `WebBaseline.SelfTest.ps1`, `Test-Full.ps1`, GitHub Actions | **NOT RUN** |
| Phía Playwright mà `-Spec` dựa vào (Node 24, Backend giả lập) | `npm run test:e2e -- e2e/roles.spec.ts`: mã 0, JUnit có 4 test, `classname="roles.spec.ts"`. Spec không tồn tại: mã 1, JUnit 0 test. File tạm có 1 test đạt, 1 hỏng, 1 skip: mã 1, JUnit có `<failure>` và `<skipped>`, cả ba `classname` là tên file. File tạm đã xóa |
| `npm run lint`, `typecheck`, unit, build | Không đổi (không sửa `admin-web`), NOT RUN lại |

Đây là lý do phải nghiệm thu bằng `Test-Full.ps1`: logic `ops/` chưa được chạy lần nào.

## 5b. Lần chạy tự kiểm đầu tiên của chủ dự án (15/12/2026) và bản sửa
`WebSpec.SelfTest.ps1` lần đầu: 8 ca sai, hai nguyên nhân, cả hai đã sửa trong gói này.
- 7 ca "spec that hop le": lỗi của bản tự kiểm (biến vòng lặp `$name` trùng tham số `-Name` của `Check`, PowerShell không phân biệt hoa thường).
- Ca "lay duoc commit hien tai": lỗi thật trong `Get-GitCommitInfo` (đọc `$LASTEXITCODE` sau `Select-Object -First 1` nên luôn ra `unknown`). Đã sửa; ca drill nay kiểm commit trong báo cáo khác `unknown` và bằng commit hiện tại.
- 24 ca còn lại PASS, gồm 4 lần gọi `Test-Web.ps1 -Spec` trong tiến trình con (mã thoát 1) và kiểm cú pháp ba file trên Windows PowerShell 5.1.

## 6. Giới hạn
- `-Spec` vẫn `npm ci` (trừ `-SkipInstall`) và `build`, nên không nhanh bằng chạy Playwright trực tiếp; đổi lại dùng đúng Backend thật và database dùng một lần.
- Một spec phụ thuộc dữ liệu do spec khác tạo thì kết quả riêng có thể khác kết quả đầy đủ. Vì vậy PARTIAL không thay được `Test-Web.ps1` đầy đủ.
- Chỉ nhận một spec mỗi lần, chỉ file nằm trực tiếp trong `admin-web\e2e`.
- Chạy `-Spec` không cập nhật gì ngoài thư mục báo cáo của lượt chạy.

## 7. Áp dụng và nghiệm thu
```powershell
cd D:\University\Project\Smart_Inventory
git log -1 --oneline        # mong doi 0ab8b09
git status --short          # nen sach
tar -xf .\smart-inventory-tooling-spec.zip
git status --short
git diff 0ab8b09 --stat     # chi ops/, docs/, PROJECT_PROGRESS.md; khong co backend, admin-web, .github
git diff 0ab8b09 -- ops/web-test-baseline.json   # phai rong

powershell -ExecutionPolicy Bypass -File .\ops\tests\WebSpec.SelfTest.ps1
powershell -ExecutionPolicy Bypass -File .\ops\tests\WebBaseline.SelfTest.ps1

git add -A -- ops docs PROJECT_PROGRESS.md
git commit -m "chore(ops): add Test-Web -Spec partial mode"
git rev-parse --short HEAD
powershell -ExecutionPolicy Bypass -File .\ops\Test-Full.ps1
```
Hai lệnh tự kiểm chạy trước `Test-Full`, vì `Test-Full` không gồm chúng. Mong đợi: tự kiểm PASS; `Test-Full` PASS với Backend 859/859 và Admin Web 232/232 như `full-20261215-164036` (không thêm hay bớt test). PASS thì `git push`, xem `CI` và `Web CI` trên đúng commit. Bước B và C ở mục 4 làm thêm nếu muốn xem tận mắt; không bắt buộc cho nghiệm thu và không thay `Test-Full`.

## 8. Tiêu chí nghiệm thu
- [ ] `WebSpec.SelfTest.ps1` và `WebBaseline.SelfTest.ps1` PASS (mã thoát 0).
- [ ] `Test-Full.ps1` PASS, số mục Backend và Admin Web không đổi so với `full-20261215-164036`.
- [ ] `CI` và `Web CI` xanh trên đúng commit.
- [ ] `git diff 0ab8b09 -- ops/web-test-baseline.json` rỗng.
- [ ] Không có thay đổi trong `backend`, `admin-web`, `.github`, migration, dependency.

Commit message đề xuất: `chore(ops): add Test-Web -Spec partial mode`
