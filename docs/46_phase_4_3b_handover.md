# Phase 4.3b: Danh mục SKU (bàn giao)

Trạng thái: **LOCAL ACCEPTANCE PASS (16/12/2026), COMPLETED về mặt local.** Bằng chứng chính thức: báo cáo `20261216-235620-8db2` trên commit `659b4e8`, `commitDirty = False` (mục 8). Baseline chốt 314 unit / 68 E2E.
Kế hoạch đã duyệt: `docs/45` (mục 13 ghi các yêu cầu bổ sung 15/12/2026). Quy ước form: `docs/43`.

## 1. Phạm vi đã làm

- Trang `/skus` (danh sách, lọc `q`, `category`, `supplierId`, `active`), `/skus/new`, `/skus/{id}`, `/skus/{id}/edit`.
- OWNER và MANAGER: tạo, sửa, ngừng dùng, kích hoạt lại. STAFF: chỉ đọc (vào URL ghi thấy "Không có quyền truy cập", không gửi request nào).
- Chi tiết SKU có khối "Đơn vị tính" chỉ đọc (thêm đơn vị là 4.3c) và liên kết sang tồn kho, chứng từ, cảnh báo, nhà cung cấp.
- Không làm: thêm đơn vị quy đổi (4.3c), người dùng (4.3d), ghi kho (4.4). Không sửa `useListParams` (B12).

## 2. Độ chính xác số (B5)

`response.json()` đã làm tròn số lớn trước khi mã của ta thấy, nên kiểm tra sau `json()` là muộn. Cách làm:

- `fetchSkuExact` (trong `lib/skus.ts`) là lệnh `fetch` riêng tới `/api/skus/{id}`, đọc `response.text()`. Nó tự xử lý phiên giống `apiFetch` (401, `SESSION_CHANGED`, `NETWORK_ERROR`). **`apiFetch` không bị sửa.**
- `scanRawNumbers` lấy chuỗi gốc của `minStock`, `orderPackQty`, `moqQty`, `manualDailyUsage`. `literalIsExact`: số nguyên phải khớp `^\d+$` và `Number.isSafeInteger`; số thập phân phải khứ hồi đúng qua chuỗi chuẩn hóa. Dạng mũ, chuỗi, số âm bị coi là không chính xác.
- Không chính xác khi mở form: cảnh báo `role="alert"`, mọi ô và nút Lưu bị khóa. Không chính xác ở lần đọc lại ngay trước PUT: không gửi PUT. Không bao giờ làm tròn hay cắt chữ số âm thầm.
- Chi tiết hiển thị đúng chuỗi gốc kèm cảnh báo. Danh sách (do `apiFetch` phân tích) hiện "Quá lớn" cho tồn tối thiểu vượt `MAX_SAFE_INTEGER`.
- Giới hạn nhập của giao diện: 15 chữ số, số thập phân tối đa 3 chữ số sau dấu phẩy (dấu phẩy là dấu thập phân, dấu chấm bị từ chối kèm gợi ý).

## 3. Danh sách tệp

Mới (`admin-web/`): `src/lib/skus.ts`, `src/components/catalog/use-supplier-options.ts`, `src/components/skus/{supplier-select,sku-form,sku-list,sku-detail,sku-pages}.tsx`, `src/app/(app)/skus/{page.tsx,new/page.tsx,[skuId]/page.tsx,[skuId]/edit/page.tsx}`, `tests/unit/{sku-numbers.test.ts,skus.test.tsx}`, `e2e/skus.spec.ts`.

Sửa mã mới của 4.3b: `src/lib/catalog.ts` (thêm khóa và hàm tải tùy chọn nhà cung cấp), `src/lib/form/text.ts` (thêm hàm đọc số nguyên và số thập phân), `e2e/support/backend.ts` (thêm `createSku`, `readSku`, `updateSku`, `setSkuActive`, `uniqueSkuCode`).

**Sửa mã đã nghiệm thu ở 4.3a (đã được duyệt, B9):**
- `src/components/shell/nav.ts`: bỏ nhãn `batch: "4.3"` của mục SKU; thêm đường dẫn breadcrumb `/skus/new`, `/skus/{id}`, `/skus/{id}/edit`.
- `src/components/suppliers/supplier-detail.tsx`: thêm liên kết "SKU của nhà cung cấp này" tới `/skus?supplierId={id}`.
- `tests/unit/shell.test.tsx`: danh sách liên kết menu có thêm "SKU" (ý nghĩa kiểm thử giữ nguyên); thêm 1 test và 4 assertion breadcrumb.
- `tests/unit/suppliers.test.tsx`: chỉ **thêm** 1 test cho liên kết trên, không đụng test cũ.
- `tests/unit/unsaved-changes.test.tsx`: thêm một dòng `eslint-disable-next-line` có chú thích cho thẻ `<a href="/skus">` dùng làm dữ liệu thử (`/skus` thành route thật nên quy tắc `no-html-link-for-pages` báo lỗi). **Không đổi assertion nào.**

Tài liệu: `docs/43` (khóa cache `["catalog","suppliers","options"]`, B10), `docs/45` (mục 13), `docs/36` (dòng baseline 4.3b, đề xuất), `PROJECT_PROGRESS.md`, `ops/web-test-baseline.json` (314/68, đề xuất), `docs/46` (tệp này).

**Không đụng:** Backend, migration V1-V4, API contract, allowlist, proxy, dependency, CI, `apiFetch`, `useListParams`.

## 4. Báo cáo kiểm tra (trung thực về môi trường)

| Hạng mục | Kết quả | Ghi chú |
|---|---|---|
| `npx tsc --noEmit` | PASS | sandbox |
| `npx eslint . --max-warnings=0` | PASS | sandbox |
| `npx vitest run` | **313/314 PASS** | test fail duy nhất: `.nvmrc trùng engines.node và trùng Node đang chạy`, do sandbox chạy Node 22.23.5; máy bạn dùng Node 24.24.0 nên dự kiến PASS (chưa xác nhận) |
| `npx next build` | PASS | sandbox, có đặt `BACKEND_URL`, `APP_ORIGINS`; 4 route SKU xuất hiện |
| `playwright test --list` | PASS | liệt kê 68 test (55 cũ + 13 mới) |
| E2E thực tế | **NOT RUN** | sandbox không build được Backend (Gradle, Maven bị chặn) |
| `Test-Web.ps1` đầy đủ | **NOT RUN** | cần Windows và Backend thật |
| CI, Web CI | NOT RUN lúc bàn giao | xanh sau khi push (mục 8) |
| Kiểm tra thủ công | **NOT RUN** | |

Số test: unit 252 → 314 (+62: `sku-numbers` 20, `skus` 40, `shell` +1, `suppliers` +1); E2E 55 → 68 (+13). Mục tiêu trong kế hoạch là 292/67; thực tế cao hơn do thêm test độ chính xác số, quyền và kết quả chưa rõ. Số này tính theo test case của Vitest và Playwright; `Test-Web.ps1` báo số mục unit lớn hơn một như ở 4.3a.

Các test unit chính: số lớn và thập phân (khứ hồi, `MAX_SAFE_INTEGER`, kể cả chặn PUT ở cả hai thời điểm), PUT đúng 12 trường và không có `code`/`baseUnit`/`trackExpiry`, không chọn sẵn hai trường bất biến, hộp xác nhận tạo, xóa trường phải xác nhận, hộp xung đột, đọc lại thất bại thì không PUT, nhà cung cấp đã ngừng được giữ nhưng không chọn mới được, danh sách nhà cung cấp thiếu hoặc lỗi vẫn giữ `supplierId`, kết quả chưa rõ (không tự gửi lại), 403 làm mới vai trò, phân quyền OWNER/MANAGER/STAFF, nháp và thông báo.

## 5. Hướng dẫn nghiệm thu (PowerShell 5.1, Windows 10)

```powershell
cd D:\University\Project\Smart_Inventory
git checkout main
git pull
git status            # phải sạch trước khi giải nén
# Giải nén ZIP đè lên thư mục dự án (giữ đường dẫn), rồi:
git status            # xem danh sách tệp thay đổi, đối chiếu mục 3
# Kiểm tra không đụng vùng cấm (kết quả phải rỗng):
git status --short | Select-String -Pattern 'backend/|\.github/|package(-lock)?\.json|db/migration'
cd admin-web
npm ci
npx tsc --noEmit
npx eslint . --max-warnings=0
npx vitest run
cd ..
# Commit TRƯỚC khi chạy nghiệm thu để báo cáo ghi đúng commit và cây sạch:
git add -A
git commit -m "feat(web): 4.3b danh muc SKU (danh sach, chi tiet, tao, sua, khoa/mo)"
git status            # phải sạch
.\ops\Test-Web.ps1    # đầy đủ, KHÔNG dùng -Spec, -E2eOnly hay -Jar
```

Sau khi chạy: mở báo cáo mới nhất trong `ops/reports/`, xác nhận `commit` là commit vừa tạo, `commitDirty = False`, FAIL 0, SKIP 0, số unit ≥ 314 và E2E ≥ 68. Rồi `git push`, chờ `CI` và `Web CI` xanh **trên đúng commit đó**.

## 6. Tiêu chí nghiệm thu

1. `Test-Web.ps1` đầy đủ PASS, báo cáo ghi đúng commit và `commitDirty = False`; `CI` và `Web CI` xanh trên commit đó.
2. Không test cũ nào bị xóa, skip hay làm yếu (chỉ có các thay đổi đã liệt kê ở mục 3).
3. Không có thay đổi ở vùng cấm (mục 3).
4. Tạo SKU: không chọn sẵn đơn vị gốc và theo dõi hạn dùng; hộp xác nhận nêu mã, đơn vị gốc, theo dõi hạn dùng; mã tự viết hoa; trùng mã báo ở ô mã.
5. Sửa SKU: PUT gửi đủ 12 trường; không mất trường tùy chọn hay liên kết nhà cung cấp (kiểm bằng cách mở lại chi tiết); xóa trường tùy chọn phải xác nhận; sửa đồng thời hiện hộp xung đột.
6. Số có chữ số vượt phạm vi chính xác: form khóa, không PUT, không hiện số bị làm tròn.
7. Quyền: OWNER và MANAGER ghi được; STAFF chỉ đọc, URL ghi bị chặn.
8. Nhà cung cấp đã ngừng được giữ ở SKU cũ, không chọn mới được cho SKU khác.
9. Kết quả chưa rõ: khóa form, phải bấm Kiểm tra, không tự gửi lại.
10. Kiểm tra thủ công nhanh: tạo một SKU với số thập phân bằng dấu phẩy (ví dụ 12,5), sửa tên, mở lại để thấy số vẫn là 12,5 và các trường tùy chọn còn nguyên.

## 7. Giới hạn đã biết

- Backend không có version hay ETag: kiểm tra đồng thời là so sánh nội dung ngay trước PUT, vẫn còn một khoảng hở rất ngắn giữa lần đọc và PUT (cùng giới hạn như 4.3a).
- **B12 (chưa sửa, hạng mục bảo trì):** `useListParams` có thể ghi lại bộ lọc cũ khi gõ ngay sau "Xóa lọc". Phải xử lý trước khi đóng Phase 4.3, ưu tiên ở 4.3e, kèm test hồi quy "Xóa lọc rồi nhập ngay giá trị tìm kiếm mới". Các E2E của 4.3b chờ URL cập nhật trước thao tác kế tiếp để tránh lỗi này.
- Danh sách nhà cung cấp trong ô chọn tải tối đa 20 trang × 100; vượt thì hiện cảnh báo "chưa đầy đủ" và tên nhà cung cấp không tải được hiển thị là `#mã`.
- Nhóm hàng là văn bản tự do nên dễ bị phân mảnh (khác hoa thường là nhóm khác); bộ lọc nhóm khớp đúng từng chữ.
- Danh sách chỉ hiện "Quá lớn" cho tồn tối thiểu vượt `MAX_SAFE_INTEGER`; số chính xác xem ở trang chi tiết.
- Back/Forward của trình duyệt trong form không được bảo vệ như nút Hủy (giới hạn đã chấp nhận ở 4.3a).
- Sau khi tạo SKU chỉ có đơn vị gốc; thêm đơn vị quy đổi ở 4.3c.

Gợi ý commit: `feat(web): 4.3b danh muc SKU (danh sach, chi tiet, tao, sua, khoa/mo)`.

## 8. Bằng chứng nghiệm thu (16/12/2026)
| Mục | Giá trị |
|---|---|
| Lệnh | `.\ops\Test-Web.ps1` đầy đủ (không `-Spec`, `-E2eOnly`, `-Jar`), Windows 10, Node 24.24.0 |
| **Báo cáo chính thức** | `ops/reports/20261216-235620-8db2`: `info.commit = 659b4e8`, `info.commitDirty = False` |
| Kết quả | 398/398 PASS, FAIL 0, SKIP 0, mã thoát 0. Web-Env 4/4, Web-Static 4/4, Web-Unit 315/315 (314 test case), Web-Baseline 2/2, Web-E2E 71/71 (68 test case, Backend thật), Cleanup 2/2 |
| Commit | `659b4e8` (`main`, `origin/main`), cây sạch |
| GitHub Actions trên `659b4e8` | `CI` #49 và `Web CI` #21: xanh (CI VERIFIED, theo ảnh chủ dự án gửi 16/12/2026) |
| Kiểm tra thủ công | Chưa thực hiện, không bắt buộc |
| Báo cáo chỉ giữ làm lịch sử | `20261216-232342-5bf8` (FAIL 5 E2E), `20261216-232908-3486` (FAIL 1 E2E): lỗi trong `skus.spec.ts`. `20261216-233647-9ab7` (PASS 398/398) chạy trên `138b54f` với `commitDirty = True`, không hợp lệ làm bằng chứng nghiệm thu |

Các trường `commit` và `commitDirty` nằm trong `info` của `test-report.json`:
```powershell
$r = Get-Content .\ops\reports\20261216-235620-8db2\test-report.json -Raw -Encoding UTF8 | ConvertFrom-Json
$r.info.commit; $r.info.commitDirty
```
