# Phase 4.3c: Đơn vị và quy đổi (bàn giao)

Trạng thái: **LOCAL ACCEPTANCE PASS (17/12/2026), COMPLETED về mặt local.** Bằng chứng: báo cáo `20261217-105138-29a4` trên commit `5ed692d`, `commitDirty = False` (mục 8). CI: CI PENDING tại thời điểm ghi (không chặn đợt kế tiếp theo cải tiến C). Baseline chốt 332 unit / 76 E2E.
Kế hoạch đã duyệt: `docs/47`. Nền: commit `b24dbde`, `Test-Web.ps1` 398/398 PASS, 314 unit / 68 E2E. Áp dụng cải tiến B và C (`docs/36` mục 9-10): đợt nhỏ, không bắt buộc chờ CI xanh để làm đợt kế tiếp.

## 1. Đã làm

- Nút **Thêm đơn vị** ở khối "Đơn vị tính" của `/skus/{id}` (OWNER, MANAGER; STAFF không thấy).
- Hộp thoại hai bước: nhập mã và hệ số (xem trước "1 thùng = 12.000 ml", dòng "Sẽ lưu là: …" khi mã bị chuẩn hóa), rồi xác nhận: mã SKU, đơn vị gốc, mã chuẩn hóa, hệ số và cảnh báo "không sửa và không xóa được".
- Kiểm tra ở trình duyệt: mã 1-20 ký tự theo mẫu của Backend, bị chặn nếu trùng đơn vị đang hiện (kể cả đơn vị gốc); hệ số số nguyên 2 đến 15 chữ số.
- Gửi một lần (chặn bấm đúp), **không tự gửi lại**. 409 `UNIT_CODE_TAKEN`, 422 theo trường vào đúng ô; 403 làm mới vai trò; 401 xử lý im lặng như 4.3a.
- **Kết quả chưa rõ** (ba nhánh, nút "Kiểm tra" đọc lại SKU):
  1. Thấy đúng mã và đúng hệ số: chỉ báo "Đã có đơn vị … (xác nhận bằng cách đọc lại dữ liệu; chưa thể khẳng định do lần gửi của bạn tạo ra)". Không dùng chữ "Đã thêm".
  2. Thấy cùng mã nhưng khác hệ số: lỗi ở ô mã, không coi là của mình, không cho gửi lại.
  3. Không thấy: cho "Gửi lại", nhưng phải qua bước xác nhận lại.
- **B5 và hệ số lớn:** phản hồi POST không vào cache. Sau khi ghi chỉ làm mất hiệu lực khóa SKU để tải lại bằng `fetchSkuExact`. Hệ số của đơn vị hiển thị và so sánh theo **chữ số nguyên văn của JSON gốc** (`scanRawUnitFactors`), nên hệ số lớn hơn `Number.MAX_SAFE_INTEGER` đã tồn tại không bị làm tròn. Giới hạn nhập của UI vẫn 15 chữ số.
- Dòng nhắc sau khi tạo SKU đổi thành hướng dẫn dùng nút Thêm đơn vị.

## 2. Danh sách tệp

Mới: `admin-web/src/components/skus/add-unit-dialog.tsx`, `admin-web/tests/unit/sku-units.test.tsx`, `admin-web/e2e/sku-units.spec.ts`, `docs/47_phase_4_3c_plan.md`, `docs/48_phase_4_3c_handover.md`.

Sửa (chỉ thêm, trong phạm vi duyệt ở `docs/47` mục 5):
- `admin-web/src/components/skus/sku-detail.tsx`: nút và hộp thoại; hệ số hiển thị theo văn bản gốc; dòng nhắc sau khi tạo SKU.
- `admin-web/src/lib/skus.ts`: `ExactSku.unitFactors`, `scanRawUnitFactors`, `unitFactorText`, `normalizeUnitCode`, `UNIT_CODE_PATTERN`, `UNIT_CODE_MESSAGE`, `AddUnitPayload`.
- `admin-web/e2e/support/backend.ts`: `addSkuUnit`, `addSkuUnitRaw`, `readSkuUnits`.
- `ops/web-test-baseline.json`: 332 / 76 (đề xuất, xem mục 3).
- `docs/36_testing_process.md` (dòng baseline 4.3c), `PROJECT_PROGRESS.md`.

Không đụng: Backend, migration, API contract, allowlist, proxy, dependency, workflow CI, `apiFetch`, `useListParams`, và mọi test cũ (không xóa, không sửa assertion).

## 3. Số test (đếm bằng Vitest và `playwright --list`)

| | Nền (`b24dbde`) | 4.3c | Tổng |
|---|---|---|---|
| Unit (test case) | 314 | +18 (`sku-units.test.tsx`) | **332** |
| E2E (test case) | 68 | +8 (`sku-units.spec.ts`) | **76** |

Ước lượng trong kế hoạch là +12 / +5; thực tế cao hơn do thêm các ca hệ số lớn, ba nhánh kết quả chưa rõ và quyền. `Test-Web.ps1` sẽ báo số mục lớn hơn một unit như các đợt trước (dự kiến 333 mục unit). `ops/web-test-baseline.json` đã đặt 332/76; con số này chỉ có hiệu lực khi bạn nghiệm thu, và bản chạy phải đạt ít nhất số đó. Nếu muốn giữ 314/68 trong lúc nghiệm thu, sửa lại hai số trong tệp này trước khi chạy.

## 4. Đã chạy và chưa chạy

| Hạng mục | Kết quả | Ghi chú |
|---|---|---|
| `npx tsc --noEmit` | PASS | sandbox |
| `npx eslint . --max-warnings=0` | PASS | sandbox |
| `npx vitest run` | 331/332 PASS | fail duy nhất: `.nvmrc trùng engines.node...`, do sandbox Node 22; máy bạn Node 24.24.0 |
| Kiểm tra đột biến (sandbox) | PASS | bỏ bước tải lại SKU, và bỏ so sánh hệ số khi kiểm tra: test tương ứng đều FAIL, rồi khôi phục mã |
| `npx next build` | PASS | sandbox |
| `playwright test --list` | 76 test | sandbox |
| E2E thực tế (Backend thật) | **NOT RUN** | sandbox không build được Backend |
| `Test-Web.ps1` đầy đủ | **NOT RUN** | cần Windows và Backend thật |
| `CI`, `Web CI` | **NOT RUN** | chưa push (không chặn đợt sau theo cải tiến C) |
| Kiểm tra thủ công | **NOT RUN** | |

## 5. Tích hợp và nghiệm thu (PowerShell 5.1, Windows 10, tại thư mục gốc repo)

```powershell
cd D:\University\Project\Smart_Inventory
git checkout main
git pull
git rev-parse --short HEAD     # nền mong đợi: b24dbde hoặc commit tài liệu đã đồng bộ sau đó
git status --short             # phải rỗng trước khi giải nén
# phase43c.zip đặt ở thư mục gốc repo:
Expand-Archive -Path .\phase43c.zip -DestinationPath . -Force
git status --short             # đối chiếu với danh sách ở mục 2
# Vùng cấm: kết quả phải rỗng
git status --short | Select-String -Pattern '^.. backend/|\.github/|package(-lock)?\.json|db/migration|allowlist|proxy'
cd admin-web
npm ci
npx tsc --noEmit
npx eslint . --max-warnings=0
npx vitest run
cd ..
# Commit TRƯỚC khi chạy nghiệm thu:
git add -A
git commit -m "feat(web): 4.3c them don vi quy doi cho SKU"
git status --short             # phải rỗng
git rev-parse --short HEAD
.\ops\Test-Web.ps1             # đầy đủ, KHÔNG -Spec, -E2eOnly, -Jar
```

Sau khi chạy (dùng đường dẫn thật của báo cáo mới nhất, không dùng ký tự `<` `>`):
```powershell
$run = (Get-ChildItem .\ops\reports -Directory | Sort-Object LastWriteTime -Descending | Select-Object -First 1).Name
$r = Get-Content ".\ops\reports\$run\test-report.json" -Raw -Encoding UTF8 | ConvertFrom-Json
$run; $r.info.commit; $r.info.commitDirty; $r.summary
```
Hợp lệ khi `commit` là commit vừa tạo và `commitDirty` là `False`. Rồi `git push` (CI chạy song song, không bắt buộc chờ).

## 6. Tiêu chí nghiệm thu

1. `Test-Web.ps1` đầy đủ: FAIL 0, SKIP 0, mã thoát 0; unit không dưới 332 và E2E không dưới 76 test case (nền 314/68 được bảo toàn); báo cáo ghi đúng commit và `commitDirty = False`.
2. Không test cũ nào bị xóa, skip hay làm yếu; không thay đổi ở vùng cấm.
3. Thêm đơn vị: mã được chuẩn hóa chữ thường; hộp xác nhận nêu mã SKU, đơn vị gốc, mã chuẩn hóa, hệ số và cảnh báo không sửa, không xóa được.
4. Mã trùng (kể cả đơn vị gốc) và hệ số dưới 2 bị từ chối ở đúng ô, không gửi request.
5. Không có nút Sửa hay Xóa đơn vị; STAFF không có nút Thêm đơn vị và gọi ghi qua BFF bị 403; MANAGER thêm được; SKU ngừng dùng vẫn thêm được.
6. Kết quả chưa rõ: khóa hộp thoại, không tự gửi lại; ba nhánh đúng như mục 1; thông báo không khẳng định do mình tạo ra.
7. Hệ số lớn đã tồn tại hiển thị đủ chữ số.
8. Kiểm tra thủ công nhanh: thêm `thùng` = 12000 cho một SKU `ml`, mở lại thấy "1 thùng = 12.000 ml", mở trang tồn kho của SKU đó vẫn bình thường.

## 7. Giới hạn đã biết

- Backend không có version: hai người thêm cùng mã thì người sau nhận 409 (xử lý như trên).
- Một lần đọc lại không loại trừ được request còn đang bay ở máy chủ; thông báo kết quả chưa rõ đã nói rõ điều này.
- Trình duyệt kiểm mã đơn vị bằng Unicode, Backend bằng Java: ký tự ngoài BMP và vài chữ hoa đặc biệt có thể lệch; Backend luôn là bên quyết định và lỗi hiện đúng ô.
- Ô chọn đơn vị trong phiếu nhập/xuất thuộc 4.4, chưa làm.
- **B12** (`useListParams` ghi lại bộ lọc cũ sau "Xóa lọc") vẫn chưa sửa; bắt buộc xử lý trước khi đóng Phase 4.3, ưu tiên 4.3e. 4.3c không đụng danh sách có bộ lọc.

Gợi ý commit: `feat(web): 4.3c them don vi quy doi cho SKU`.

## 8. Bằng chứng nghiệm thu (17/12/2026)
| Mục | Giá trị |
|---|---|
| Lệnh | `.\ops\Test-Web.ps1` đầy đủ (không `-Spec`, `-E2eOnly`, `-Jar`), Windows 10, Node 24.24.0 |
| **Báo cáo chính thức** | `ops/reports/20261217-105138-29a4`: `info.commit = 5ed692d`, `info.commitDirty = False` |
| Kết quả | 424/424 PASS, FAIL 0, SKIP 0, mã thoát 0. Web-Env 4/4, Web-Static 4/4, Web-Unit 333/333 (332 test case), Web-Baseline 2/2, Web-E2E 79/79 (76 test case, Backend thật), Cleanup 2/2 |
| Commit | `5ed692d` (`main`, đã push), cây sạch |
| GitHub Actions | `CI` và `Web CI` trên `5ed692d`: CI PENDING lúc ghi, chưa xác nhận (không chặn theo cải tiến C; đỏ thì phải xử lý trước khi nghiệm thu đợt sau) |
| Kiểm tra thủ công | Chưa thực hiện, không bắt buộc |
| Báo cáo chỉ giữ làm lịch sử | `20261217-103319-3b0d` (FAIL 1 E2E: locator `/từ 2 trở lên/` khớp cả dòng gợi ý và thông báo lỗi, lỗi trong `sku-units.spec.ts`, đã sửa, không sửa mã ứng dụng); `20261217-104609-4dd1` (PASS 424/424 nhưng `commit = b24dbde`, `commitDirty = True`, chạy trước khi commit nên không hợp lệ làm bằng chứng) |

Các trường `commit` và `commitDirty` nằm trong `info` của `test-report.json`.
