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
- `CI` và `Web CI` xanh **trên đúng commit được nghiệm thu**.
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
| 4.2c | 172 | 44 | Thêm 20 unit và 8 E2E cho Cảnh báo và Tổng quan (nâng khi nghiệm thu 4.2c) | 15/12/2026 (kế hoạch 4.2c) |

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
| Thư mục báo cáo | `ops\reports\full-20261214-225039` |
| Commit (baseline so sánh) | `09b8bfc` |
| Kết quả | Backend 859/859, Admin Web 173/173 (132 unit, 25 E2E, 16 hạ tầng); FAIL 0, SKIP 0 |
| GitHub Actions cùng commit | `CI` #37, `Web CI` #9: xanh |

Nguồn: báo cáo tổng hợp và ảnh trang Actions do chủ dự án gửi ngày 14/12/2026.

## 8. Cải tiến
| # | Nội dung | Quyết định 14/12/2026 |
|---|---|---|
| A | Baseline số test trong `Test-Web.ps1` | Duyệt, làm trong 4.2a (mục 4) |
| B | `-Spec` chạy riêng file E2E khi phát triển; kết quả ghi `PARTIAL`, không dùng nghiệm thu | Duyệt nguyên tắc; làm sau khi nghiệm thu 4.2a |
| C | CI hủy lượt cũ của pull request | Tạm hoãn |
| D | CI bỏ job Backend theo phạm vi thay đổi | Không làm; giữ nguyên `CI` và `Web CI` |
