# Smart Inventory — 36. Quy trình kiểm thử (từ Phase 4.2)

Chủ dự án duyệt ngày 14/12/2026, áp dụng chính thức từ Phase 4.2.

## 1. Nguyên tắc
1. Không xóa, skip hay thu hẹp test để tiết kiệm thời gian.
2. Khi đang phát triển hoặc sửa lỗi nhỏ: chạy test liên quan, lint, typecheck.
3. Nghiệm thu đợt nhỏ: theo mục 2.
4. `Test-Full.ps1`: khi có thay đổi ảnh hưởng Backend hoặc toàn hệ thống (mục 3), cuối giai đoạn lớn (ví dụ hết 4.2c), nghiệm thu Phase 4, trước phát hành.
5. Phân biệt test case, mục kiểm tra và số test thực tế đã chạy (mục 5). Test chưa chạy ghi NOT RUN.
6. GitHub Actions chạy tự động. Chỉ sửa workflow khi được duyệt.
7. Không chạy lặp bước mà script nghiệm thu đã bao gồm.

## 2. Nghiệm thu đợt nhỏ
Đủ cả ba:
- `Test-Web.ps1` PASS trên Windows.
- Bằng chứng hợp lệ: báo cáo ghi đúng commit và `commitDirty = False`, 0 FAIL, 0 SKIP, baseline được bảo toàn.
- `CI` và `Web CI` chạy song song **nhưng không chặn đợt nhỏ tiếp theo** (cải tiến C, mục 10). Chỉ đóng đợt lớn mới bắt buộc xanh.
- Không có thay đổi buộc chạy `Test-Full.ps1` (mục 3).

Lượt nghiệm thu **không dùng** `-E2eOnly`, `-Jar` hay tham số lọc test. (`Web CI` dùng `-E2eOnly -Jar` vì lint, typecheck, unit test, build đã chạy ở job trước; đó là điều kiện bổ sung, không thay lượt chạy trên Windows.) `-SkipInstall` chỉ dùng khi `package-lock.json` không đổi.

Thứ tự để báo cáo khớp commit: commit trên máy → chạy script (cây làm việc sạch) → ghi `git rev-parse --short HEAD` → push → xem CI.

## 3. Chọn Test-Web hay Test-Full
Mốc so sánh (baseline) là commit của **lần `Test-Full` PASS gần nhất** (mục 7).

```powershell
cd D:\University\Project\Smart_Inventory
git diff --name-only <baseline> -- backend ops .github .gitattributes docs/28_api_contract.md
git status --short
```

| Có thay đổi ở | Cần chạy |
|---|---|
| Chỉ `admin-web/`, tài liệu khác `docs/28` | `Test-Web.ps1` |
| `backend/`, `ops/` (trừ ngoại lệ dưới), `.gitattributes`, `docs/28_api_contract.md` | `Test-Full.ps1` |
| `.github/` | Xem kết quả GitHub Actions (script local không chạy workflow) |

**Ngoại lệ (chủ dự án duyệt 14/12/2026):** được nghiệm thu bằng `Test-Web.ps1` nếu thay đổi duy nhất trong `ops/` là **tăng số** `minUnitTests`, `minE2eTests` trong `ops/web-test-baseline.json`. Không áp dụng khi đổi cấu trúc file, giảm số, hoặc sửa logic kiểm thử. Kiểm bằng mắt: lệnh dưới chỉ được hiện đúng một file và các dòng số tăng.

```powershell
git diff <baseline> -- ops
git status --short -- ops
```

`CI` và `Web CI` giữ nguyên. Mốc so sánh vẫn là lần `Test-Full` PASS gần nhất.

`Test-Web.ps1` không build Backend: nó dùng jar có sẵn và kiểm dấu build (hash mã Backend, jar, kết quả JUnit). Lệch thì dừng ở mục `jar Backend hop le`. Nó cũng không kiểm hash migration.

## 4. Baseline số test Admin Web
File `ops/web-test-baseline.json`. `Test-Web.ps1` chỉ đọc file này.

- Unit và E2E kiểm riêng. **Thực chạy** = số test case trong báo cáo JUnit trừ số bị skip.
- FAIL khi: thực chạy ít hơn baseline, có test FAIL, có test SKIP, thiếu báo cáo, hoặc baseline thiếu hay không hợp lệ.
- Baseline chỉ tăng khi bổ sung test. Điều chỉnh khác cần chủ dự án duyệt kèm lý do ở bảng dưới. Không tự hạ.
- `-E2eOnly` không chạy unit nên chỉ kiểm baseline E2E. `Web CI` job `static-checks` gọi thẳng `npm test`, nên **baseline unit chỉ được kiểm trong `Test-Web.ps1`**, không kiểm trên CI.
- Cơ chế không phát hiện được việc thay một test bằng test khác nhưng giữ nguyên số lượng, hoặc làm yếu nội dung test. Vẫn cần xem diff.

Tự kiểm cơ chế (vài giây, không cần Docker), khi sửa `Test-Web.ps1` hoặc `WebBaseline.ps1`:

```powershell
powershell -ExecutionPolicy Bypass -File .\ops\tests\WebBaseline.SelfTest.ps1
```

| Đợt | Unit | E2E | Lý do | Duyệt |
|---|---|---|---|---|
| 4.1d | 116 | 19 | Số test khi nghiệm thu 4.1 (chưa có cơ chế baseline) | |
| 4.2a | 132 | 25 | Test tồn kho và test hồi quy ô tìm kiếm; bắt đầu áp baseline | 14/12/2026 |
| 4.2b | 152 | 36 | Thêm 20 unit và 11 E2E cho Chứng từ | 14/12/2026 (kế hoạch 4.2b) |
| 4.2c | 172 | 44 | Thêm 20 unit và 8 E2E cho Cảnh báo và Tổng quan (đã nghiệm thu 4.2c) | 15/12/2026 (kế hoạch 4.2c) |
| 4.3a | 252 | 55 | Thêm 80 unit và 11 E2E cho nền tảng form và Nhà cung cấp (đã nghiệm thu 4.3a: mã ở commit `c950dda`; bằng chứng `Test-Web.ps1` PASS trên commit `4be858f`, working tree sạch, báo cáo `ops/reports/20261215-224545-16bd`) | 15/12/2026 (nghiệm thu 4.3a) |
| 4.3b | 314 | 68 | **Chốt 16/12/2026** (LOCAL ACCEPTANCE PASS, báo cáo `20261216-235620-8db2`; mục 11). Thêm 62 unit (60 test mới ở 2 file mới + 1 test shell + 1 test liên kết ở trang chi tiết nhà cung cấp) và 13 E2E cho SKU; vượt mục tiêu 292/67 trong kế hoạch vì thêm test độ chính xác số, quyền và kết quả chưa rõ | 16/12/2026 (nghiệm thu local 4.3b) |
| 4.3c | 332 | 76 | **Chốt 17/12/2026** (LOCAL ACCEPTANCE PASS, báo cáo `20261217-105138-29a4`, commit `5ed692d`, `commitDirty = False`): thêm 18 unit và 8 E2E cho thêm đơn vị quy đổi; vượt ước lượng 326/73 | 17/12/2026 (nghiệm thu local 4.3c) |
| 4.3d | 384 | 91 | **Chốt 17/12/2026** (LOCAL ACCEPTANCE PASS, báo cáo `20261217-132109-73d1`, commit `3b4838e`, `commitDirty = False`): thêm 52 unit và 15 E2E cho quản lý người dùng; vượt ước lượng 372/90 | 17/12/2026 (nghiệm thu local 4.3d) |
| 4.3e | 445 | 100 | **Chốt 17/12/2026** (LOCAL ACCEPTANCE PASS, báo cáo `20261217-142222-f6ff`, commit `84a3745`, `commitDirty = False`; `Test-Full` `full-20261217-142527` PASS; CI #54 và Web CI #26 PASS trên `25b6eaa`): thêm 61 unit (19 `list-params`, 4 `guards`, 7 `exact-factors`, 31 `exact-json`) và 9 E2E tích hợp; vượt ước lượng 396/100 ở unit. Backend `Test-All` giữ 859 | 17/12/2026 (nghiệm thu local 4.3e) |
| 4.4a | 505 | 104 | **Chốt 17/12/2026** (LOCAL ACCEPTANCE PASS, báo cáo `20261217-152624-117a`, commit `161b481`, `commitDirty = False`): thêm 60 unit và 4 E2E. Backend giữ 859 (không chạy lại ở đợt này) | 17/12/2026 (nghiệm thu local 4.4a) |
| 4.4b | 540 | 115 | **Chốt 18/12/2026** (LOCAL ACCEPTANCE PASS, báo cáo `20261218-161346-fdb9`, commit `88d3009`, `commitDirty = False`): thêm 35 unit và 11 E2E. Backend giữ 859 (không chạy lại ở đợt này) | 18/12/2026 (nghiệm thu local 4.4b) |
| 4.4c | 556 | 125 | **Chốt 18/12/2026** (LOCAL ACCEPTANCE PASS, báo cáo `20261218-192211-7f5f`, commit `fe25bdd`, `commitDirty = False`): thêm 16 unit và 10 E2E. Backend giữ 859 (không chạy lại ở đợt này) | 18/12/2026 (nghiệm thu local 4.4c) |
| 4.4d | 582 | 135 | **Chốt 18/12/2026** (LOCAL ACCEPTANCE PASS, báo cáo `20261218-200821-a242`, commit `1696441`, `commitDirty = False`): thêm 26 unit và 10 E2E. Backend giữ 859 (không chạy lại ở đợt này) | 18/12/2026 (nghiệm thu local 4.4d) |
| 4.4e | 610 | 146 | **Chốt 18/12/2026** (LOCAL ACCEPTANCE PASS, báo cáo `20261218-204106-009b`, commit `1711598`, `commitDirty = False`): thêm 28 unit và 11 E2E. Backend giữ 859 (không chạy lại ở đợt này) | 18/12/2026 (nghiệm thu local 4.4e) |
| 4.4f | 620 | 153 | **Chốt 18/12/2026** (LOCAL ACCEPTANCE PASS, báo cáo `20261218-214208-3573`, commit `f5a8c3f`, `commitDirty = False`; `Test-Full` `full-20261218-214709` PASS, Backend 859/859; commit nghiệm thu `f624d29`, `CI` #62 và `Web CI` #34 xanh): thêm 10 unit và 7 E2E | 18/12/2026 (nghiệm thu 4.4f, đóng 4.4) |
| UI/UX V1 (sau Phase 04) | 941 | 251 | LOCAL ACCEPTANCE PASS 19/12/2026, commit mã `c1b654c` sạch; Test-Web 1208/1208 (`20261219-220202-b0ad`); 3 unit + 2 E2E mới so với baseline 4.7 938/249. Backend 872 PASS ở lượt riêng. CI/Web CI chờ xác nhận; docs/82 | 19/12/2026 (chủ dự án xác nhận kết quả local) |

## 5. Cách đếm
| Thuật ngữ | Nghĩa | Tại 4.2b |
|---|---|---|
| Test case | Một test trong mã | Gradle 622; web unit 152; web E2E 36 |
| Mục kiểm tra | Một dòng trong báo cáo script, gồm cả bước hạ tầng | `Test-All` 859; `Test-Web` 204 |
| Thực chạy | Test case đã chạy trong một lượt cụ thể | Ghi theo từng báo cáo |

`Test-Web` 204 mục = 152 unit + 36 E2E + 16 mục hạ tầng (gồm 2 mục baseline). 859 mục của `Test-All` đã bao gồm 622 test Gradle, không cộng thêm.

Ghi kết quả kèm: commit, nơi chạy (Windows, CI, môi trường trợ lý), Backend thật hay giả lập, thư mục báo cáo. Kết quả với Backend giả lập không tính là PASS của E2E.

## 6. Khi đang phát triển
```powershell
cd D:\University\Project\Smart_Inventory\admin-web
npm run lint
npm run typecheck
npx vitest related --run src/components/inventory/lot-list.tsx
npm test
```
Chạy cả `npm test` khi sửa phần dùng chung (BFF, proxy, phiên, `components/data`, `components/ui`) hoặc dependency. `vitest related` không thấy phụ thuộc đọc bằng file (ví dụ `docs/28`).

Backend:
```powershell
cd D:\University\Project\Smart_Inventory\backend
.\gradlew.bat test --tests "com.smartinventory.inventory.InventoryQueryApiIT"
```
Chạy lọc như vậy làm dấu build không còn khớp (suy ra từ mã, chưa chạy thử): chạy lại `Test-All.ps1` trước `Test-Web.ps1`.

## 7. Lần Test-Full PASS gần nhất
| Mục | Giá trị |
|---|---|
| Thư mục báo cáo | `ops\reports\full-20261217-142527` |
| Commit | `84a3745` (4.3e). Báo cáo Admin Web `20261217-143330-a77a`: `info.commit = 84a3745`, `commitDirty = False`. Báo cáo Backend `ops/reports/full-20261217-142527/backend/20261217-142527-b36c/test-report.json`: không có trường commit (xem dưới) |
| Kết quả | Backend 859/859, Admin Web 561/561 (445 unit test case, 100 E2E test case); tổng 1420/1420; FAIL 0, SKIP 0, mã thoát 0 |
| GitHub Actions | `CI` #54 và `Web CI` #26 **PASS** trên commit nghiệm thu chính thức `25b6eaa` (commit trên cùng sau push tổng một lần; ảnh Actions 17/12/2026) |

Backend: `Test-All.ps1` ghi `info` chỉ gồm `mode`, `suites`, `skipBuild`, `minUnitTests`, `postgresImage`, `backendPort`, `container`; **không có** `commit` và `commitDirty` (đối chiếu `ops/Test-All.ps1` dòng 242-250). `Test-Full.ps1` chỉ gom `exitCode`, `report`, `total/passed/failed/skipped` vào `summary.json`, cũng không ghi commit. Chỉ `Test-Web.ps1` ghi `info.commit` và `info.commitDirty` (dòng 250). Vì vậy báo cáo Backend **không tự chứng minh** commit; việc nó chạy trên `84a3745` dựa vào: cùng một lần `Test-Full` (`full-20261217-142527`) với báo cáo Admin Web ghi `commit = 84a3745`, `commitDirty = False`, và chủ dự án xác nhận working tree sạch trước khi chạy. Đây là bằng chứng gián tiếp, không phải trường báo cáo. Không sửa script chỉ để bổ sung metadata trong đợt này.

Lần trước: `full-20261215-173637`, commit `b5c4928` (bảo trì `-Spec`), Backend 859/859, Admin Web 232/232, `CI` #44 và `Web CI` #16 xanh (ảnh Actions do chủ dự án gửi 15/12/2026); trước đó `full-20261215-164036`, commit `323215e` (4.2c), Backend 859/859, Admin Web 232/232.

## 8. Cải tiến
| # | Nội dung | Quyết định 14/12/2026 |
|---|---|---|
| A | Baseline số test trong `Test-Web.ps1` | Duyệt, làm trong 4.2a (mục 4) |
| B | `-Spec` chạy riêng file E2E khi phát triển; kết quả ghi `PARTIAL`, không dùng nghiệm thu | Duyệt nguyên tắc 14/12/2026; chủ dự án duyệt triển khai 15/12/2026 thành đợt bảo trì công cụ kiểm thử riêng (trước 4.3). COMPLETED, chủ dự án nghiệm thu 15/12/2026, commit `b5c4928` (`docs/41`). Mục 9 |
| C | **Non-blocking CI** (thay nội dung "CI hủy lượt cũ" đã tạm hoãn) | Chủ dự án duyệt 16/12/2026, bổ sung cho cải tiến B. Mục 10. Không sửa workflow |
| D | CI bỏ job Backend theo phạm vi thay đổi | Không làm; giữ nguyên `CI` và `Web CI` |

## 9. Chế độ `-Spec` của `Test-Web.ps1` (cải tiến B)
Dùng khi đang sửa hoặc viết một file E2E và muốn lặp lại nhanh với Backend thật:

```powershell
powershell -ExecutionPolicy Bypass -File .\ops\Test-Web.ps1 -Spec documents.spec.ts
```

| Quy tắc | Nội dung |
|---|---|
| Kết quả | Luôn là **PARTIAL**. Dòng cuối ghi `PARTIAL PASS` hoặc `PARTIAL FAIL`; `test-report.json` có `info.partial = true`, `spec`, `specTestsRun`, `specPassed`, `specFailed`, `specSkipped`, `commit`, `commitDirty` |
| Không dùng để | Nghiệm thu đợt nào, nâng `ops/web-test-baseline.json`, thay `Test-Web.ps1` đầy đủ hoặc `Test-Full.ps1`, hay báo "PASS" trong `PROJECT_PROGRESS.md` |
| Nhận | Tên file `*.spec.ts` nằm trực tiếp trong `admin-web\e2e` (có thể kèm tiền tố `e2e/`). Không nhận đường dẫn khác, thư mục con, ký tự lạ, file không có `test(...)` |
| Kiểm tra trước | Tham số sai thì dừng ngay, mã thoát 1, trước khi dùng Docker hay Backend. Không bao giờ tự chuyển sang chạy đầy đủ |
| Chạy gì | Kiểm môi trường, jar Backend, `npm ci` (trừ khi `-SkipInstall`), `build`, rồi chỉ file đã chọn. Không chạy lint, typecheck, unit test, không kiểm baseline |
| Database | Vẫn là PostgreSQL dùng một lần, không dùng `smartinv_dev` |
| Thất bại | Mã thoát 1 khi: không chạy được test nào ("No tests found"), có test không thuộc file đã chọn, có FAIL, có SKIP, hoặc bước hạ tầng lỗi |
| Không ghép | Không ghép với `-E2eOnly` (lỗi). Có thể ghép với `-SkipInstall`, `-Jar`, `-BrowserChannel`, `-ReportRoot` |
| Không đổi | Khi không truyền `-Spec`, `Test-Web.ps1` chạy y như trước. `Test-Full.ps1`, `Test-All.ps1`, workflow không đổi |

Tự kiểm (không cần Docker, Java, Node): `powershell -ExecutionPolicy Bypass -File .\ops\tests\WebSpec.SelfTest.ps1`.

## 10. Non-blocking CI (cải tiến C, duyệt 16/12/2026)
| Trạng thái | Nghĩa |
|---|---|
| LOCAL ACCEPTANCE PASS | `Test-Web.ps1` đầy đủ PASS trên Windows, 0 FAIL, 0 SKIP, baseline bảo toàn, báo cáo ghi đúng commit và `commitDirty = False`, chủ dự án xác nhận |
| CI PENDING | Đã push, `CI` hoặc `Web CI` chưa xong |
| CI VERIFIED | `CI` và `Web CI` xanh trên đúng commit đó |

| Quy tắc | Nội dung |
|---|---|
| Đợt nhỏ | LOCAL ACCEPTANCE PASS là đủ để được COMPLETED (local) và triển khai đợt nhỏ kế tiếp, không chờ CI |
| CI đỏ | Phải xử lý trước khi nghiệm thu đợt kế tiếp; không bỏ qua lỗi CI |
| Đợt lớn (4.3e, 4.4, 4.5, 4.6, 4.7) | Bắt buộc `Test-Full.ps1` PASS, `CI` và `Web CI` xanh trên đúng commit |
| Không đổi | `CI` và `Web CI` vẫn chạy song song, không tắt, không giảm phạm vi; không sửa workflow; không giảm chất lượng kiểm thử |
| Commit chỉ có tài liệu sau nghiệm thu | Xem mục 13 (cải tiến D) |

Xác minh trường commit của báo cáo (các trường nằm trong `info`, không ở cấp ngoài cùng):
```powershell
$r = Get-Content .\ops\reports\<runId>\test-report.json -Raw -Encoding UTF8 | ConvertFrom-Json
$r.info.commit; $r.info.commitDirty; $r.summary
```

## 11. Lịch sử nghiệm thu 4.3b
| Báo cáo | Kết quả | Nguyên nhân |
|---|---|---|
| `20261216-232342-5bf8` | FAIL: 5 E2E | Lỗi viết test `skus.spec.ts`: locator nhãn khớp nhiều phần tử, kỳ vọng ghi đè đồng thời sai |
| `20261216-232908-3486` | FAIL: 1 E2E | Test chờ sai dòng thông báo trùng mã |
| `20261216-233647-9ab7` | PASS 398/398 nhưng **không hợp lệ làm bằng chứng**: `commit = 138b54f`, `commitDirty = True` | Chạy trước khi commit; chỉ giữ làm lịch sử |
| `20261216-235620-8db2` | **PASS 398/398 (bằng chứng chính thức)**: unit 315 mục (314 test case), E2E 71 mục (68 test case); `commit = 659b4e8`, `commitDirty = False`; `CI` #49, `Web CI` #21 xanh | Sau khi sửa `skus.spec.ts`; không sửa mã ứng dụng |

## 12. Lịch sử nghiệm thu 4.3e (Phase 4.3)
| Báo cáo | Kết quả | Nguyên nhân / ghi chú |
|---|---|---|
| `20261217-135748-4ebd` | FAIL: 3 E2E (406 unit PASS) | W1 (trang tồn kho làm tròn hệ số 9007199254740993), W2 (lỗi bản sửa B12 lần 1: "Xóa lọc" rồi gõ trước khi URL về), W3 (`skus.spec.ts` "nhân viên chỉ đọc": SKU mới đẩy `NV-...` khỏi trang 20 dòng; giải quyết bằng tiền tố mã `ZZ-` trong test mới, không sửa test cũ). Chỉ là lịch sử |
| `20261217-142222-f6ff` | **PASS 561/561 (bằng chứng chính thức `Test-Web`)**: 445 unit test case, 100 E2E test case; `commit = 84a3745`, `commitDirty = False`; FAIL 0, SKIP 0, exit 0 | Sau bản v3 (B12, W1-W5) |
| `full-20261217-142527` | **PASS 1420/1420 (`Test-Full`)**: Backend 859/859 (`20261217-142527-b36c`), Admin Web 561/561 (`20261217-143330-a77a`, `commit = 84a3745`, `commitDirty = False`) | Báo cáo Backend không có trường commit (mục 7); bằng chứng commit là báo cáo Admin Web cùng lần chạy |

Hạng mục giữ lại cho Phase 4.4: O4 (`docs/52` mục 5.2): các số nguyên 64 bit ở màn hình 4.2 (số lượng, `baseQty`, `qtyDelta`, `unitCost`...) và **các ID 64 bit** vẫn đi qua `Number`/`response.json()`, mất chính xác khi vượt 2^53. Phải xử lý (tái sử dụng `lib/exact-json.ts`) trước khi triển khai nghiệp vụ ghi kho liên quan.

CI của 4.3e: `CI` #54 và `Web CI` #26 PASS trên `25b6eaa` (commit nghiệm thu, chỉ thêm tài liệu và baseline sau commit triển khai `84a3745`; kiểm bằng `git diff --name-only 84a3745 HEAD`). `CI` #53 và `Web CI` #25 của `eda02b0` cũng PASS. Phase 4.3 COMPLETED 17/12/2026 (`docs/53`).

## 13. Documentation-only Acceptance (cải tiến D, chủ dự án duyệt 17/12/2026)
Bổ sung cho cải tiến B + C và quy trình push tổng một lần; áp dụng ngay từ khi đóng Phase 4.3 và cho mọi Phase sau.

| Mục | Nội dung |
|---|---|
| Điều kiện áp dụng | Commit nghiệm thu chính thức của đợt/giai đoạn **đã** có `Test-Full.ps1` PASS (hoặc `Test-Web.ps1` PASS với đợt nhỏ), `CI` và `Web CI` xanh. Commit kế tiếp **chỉ** cập nhật tài liệu ghi nhận bằng chứng COMPLETED, đóng giai đoạn hoặc bàn giao |
| Không cần | Nghiệm thu lại; chạy lại `Test-Web.ps1` hoặc `Test-Full.ps1`; chờ CI của commit tài liệu mới được chuyển Phase |
| Bắt buộc kiểm diff trước khi push | `git diff --name-only <commit nghiệm thu chính thức> HEAD` chỉ được liệt kê tài liệu: `docs/**` và `PROJECT_PROGRESS.md` (và `README`/`.md` khác nếu là tài liệu). **Không** được có mã nguồn (`admin-web/src`, `admin-web/tests`, `admin-web/e2e`, `backend/`), migration (`db/migration`), dependency (`package.json`, lockfile, Gradle), `ops/web-test-baseline.json`, `ops/*.ps1`, cấu hình (`*.json`, `*.yml`, `*.toml`, `*.config.*`, `.nvmrc`) hay workflow (`.github/`). Có một file ngoài danh sách cho phép thì **không** áp dụng cải tiến D: quay về quy trình thường |
| Baseline | Không đổi ở commit tài liệu; cập nhật baseline phải nằm ở commit nghiệm thu như trước (cải tiến C) |
| Theo dõi CI | Workflow vẫn có thể được kích hoạt bởi commit tài liệu: tiếp tục theo dõi, chỉ không chặn việc chuyển Phase; nếu lỗi thì xử lý (hoặc giải thích) trước khi nghiệm thu đợt kế tiếp |
| Không đổi | Không sửa workflow CI; không giảm chất lượng kiểm thử; không đánh dấu COMPLETED khi chưa có bằng chứng của commit nghiệm thu chính thức |

Kiểm diff (thay đường dẫn và mã commit thật, không dùng chỗ giữ chỗ):
```powershell
cd D:\University\Project\Smart_Inventory
$files = git diff --name-only 25b6eaa HEAD
$files
$bad = $files | Where-Object { $_ -notmatch '^docs/.*\.md$' -and $_ -ne 'PROJECT_PROGRESS.md' }
if ($bad) { Write-Host 'KHONG ap dung cai tien D, co file ngoai tai lieu:' -ForegroundColor Red; $bad } else { Write-Host 'OK: chi co tai lieu' -ForegroundColor Green }
```
(Ví dụ `25b6eaa` là commit nghiệm thu chính thức của Phase 4.3; các Phase sau thay bằng commit nghiệm thu chính thức của mình.)
