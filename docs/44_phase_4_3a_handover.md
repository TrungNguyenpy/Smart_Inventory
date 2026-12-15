# Smart Inventory — 44. Hướng dẫn tích hợp đợt 4.3a (Write Form Foundation & Supplier Management)

Trạng thái: **COMPLETED, chủ dự án nghiệm thu 15/12/2026** (commit triển khai mã nguồn `c950dda`; **bằng chứng nghiệm thu:** `Test-Web.ps1` đầy đủ PASS trên commit `4be858f` với working tree sạch, báo cáo `ops/reports/20261215-224545-16bd`: unit 253/253 mục (252 test case), E2E 58/58 mục (55 test case), tổng 323/323 PASS, FAIL 0, SKIP 0, mã thoát 0; `CI` và `Web CI` xanh trên `4be858f`. Báo cáo cũ `20261215-214249-70df` thuộc working tree chưa commit, chỉ giữ làm lịch sử). Nội dung dưới đây là bản bàn giao ban đầu, giữ nguyên làm hồ sơ; số liệu thực chạy trên Windows nằm ở dòng này và ở `PROJECT_PROGRESS.md`. Nền: `main` = `03c4ac6` (không có commit mới nào ở `backend`, `ops`, `.github`, `docs/28` kể từ `b5c4928`, lần `Test-Full` PASS gần nhất). Kế hoạch và quyết định đã duyệt: `docs/42`, quy ước: `docs/43`.

Không sửa: Backend, migration V1-V4, database, API contract (`docs/28`), allowlist, proxy (`src/server/*`, `src/proxy.ts`), dependency (`package.json`, lockfile), CI, Web CI, `ops/*.ps1`. Chỉ `ops/web-test-baseline.json` đổi hai con số (mục 5).

## 1. Đã chạy và chưa chạy

Kết quả lấy từ sandbox của trợ lý (Linux, **Node 22.23.5** trong khi dự án khóa **Node 24.24.0**; cài bằng `npm ci --engine-strict=false`). Không có Docker daemon và không tải được Gradle/Maven, nên **không dựng được Backend và không chạy được E2E**.

| Việc | Kết quả | Ghi chú |
|---|---|---|
| `npm run lint` (`eslint . --max-warnings=0`) | **PASS** | 0 cảnh báo |
| `tsc --noEmit` | **PASS** | Chạy riêng, không qua `next typegen` |
| `npm test` (Vitest) | **PASS có 1 lỗi môi trường** | 252 test case: 251 PASS, 1 FAIL. FAIL duy nhất là `toolchain.test.ts › .nvmrc trùng engines.node và trùng Node đang chạy`, do sandbox chạy Node 22, **đã FAIL y hệt trước khi sửa mã** (kiểm trên cây chưa đổi). Trên Windows với Node 24.24.0 mong đợi 252/252 |
| `next build` | **PASS** | Có các route `/suppliers`, `/suppliers/new`, `/suppliers/[supplierId]`, `/suppliers/[supplierId]/edit` |
| Playwright `--list` | **PASS** | 55 test (44 cũ + 11 mới), đúng cú pháp; **chỉ liệt kê, không chạy** |
| Kiểm thử đột biến (một lần) | PASS | Bỏ khóa chống gửi lặp thì test "bấm hai lần chỉ gửi một request" FAIL, rồi đã hoàn nguyên |
| **E2E (Playwright, Backend thật)** | **NOT RUN** | Cần Docker, Java, jar Backend: chạy bằng `Test-Web.ps1` trên Windows |
| `Test-Web.ps1` đầy đủ | **NOT RUN** | Chờ bạn chạy (mục 6) |
| `Test-Full.ps1` | **NOT RUN** | Không bắt buộc cho 4.3a (mục 6), chạy ở 4.3e |
| `CI`, `Web CI` | **NOT RUN** | Chưa push |
| Dùng thử bằng trình duyệt thật | **NOT RUN** | Mọi điểm giao diện chỉ được kiểm bằng unit test (jsdom) |

Rủi ro lớn nhất còn lại: **11 E2E mới chưa từng chạy với Backend thật**. Nếu có test E2E đỏ, gửi nguyên văn lỗi; nhiều khả năng là chọn phần tử hay thời điểm chờ, không phải lỗi nghiệp vụ.

## 2. Làm gì ở đợt này

Nền tảng form và thao tác ghi (tái dùng cho 4.3b-4.3d, không chứa nghiệp vụ SKU, đơn vị hay người dùng) và toàn bộ màn hình Nhà cung cấp.

| Màn | Route | Quyền |
|---|---|---|
| Danh sách (tìm theo tên, lọc trạng thái, phân trang, bộ lọc trên URL, Làm mới) | `/suppliers` | mọi vai trò xem |
| Tạo | `/suppliers/new` | OWNER, MANAGER |
| Chi tiết (khóa/mở có xác nhận) | `/suppliers/{id}` | xem: mọi vai trò; ghi: OWNER, MANAGER |
| Sửa | `/suppliers/{id}/edit` | OWNER, MANAGER |

Menu "Nhà cung cấp" được bật cho mọi vai trò (STAFF chỉ đọc). Mục SKU và Người dùng vẫn mờ (đợt 4.3). Không thêm liên kết "SKU của nhà cung cấp này" vì trang `/skus` chưa có (làm ở 4.3b).

## 3. Quy ước đã áp dụng (chi tiết `docs/43`)

- **Không tự động retry** thao tác ghi. Mọi request ghi gửi `X-SI-User`.
- **Chưa rõ kết quả** (mất mạng, hết giờ, 5xx): khóa mọi ô, báo "Chưa biết thao tác đã được thực hiện hay chưa", chỉ có nút **Kiểm tra** (đọc lại). Không có "gửi lại không kiểm tra". Kiểm tra thấy bản ghi trùng tên thì **không kết luận** đó là lần gửi trước, chỉ đưa liên kết mở bản ghi; nháp được giữ.
- **PUT thay toàn bộ**: form sửa đọc chi tiết, gửi đủ `name` và `leadTimeDays`; để trống thời gian giao là xóa (có xác nhận nêu rõ giá trị sẽ mất).
- **Đọc lại trước khi PUT** (Q5): khác bản lúc mở form thì hiện hộp "Dữ liệu đã được thay đổi" với giá trị bạn nhập và giá trị hiện tại; Ghi đè sẽ đọc lại một lần nữa ngay trước khi gửi; đọc lại thất bại thì không gửi. **Chỉ giảm nguy cơ, không chống xung đột tuyệt đối** (Backend không có version/ETag).
- **Chống gửi lặp**: cờ khóa tức thì và nút `loading`.
- **Lỗi**: 422 theo trường vào đúng ô; 409 trùng tên ở ô tên; 401/`SESSION_CHANGED` im lặng (hộp đăng nhập lại hiện, form giữ nguyên); 403 hiện lỗi và làm mới vai trò.
- **Nháp** chỉ cho form tạo (`sessionStorage`, theo tài khoản, không có khóa nhạy cảm; `saveDraft` ném lỗi nếu có).
- **Rời form chưa lưu**: `beforeunload`, chặn liên kết nội bộ, xác nhận khi Hủy. **Không** cảnh báo cho nút Back/Forward của trình duyệt (đã duyệt, mục 7).
- **Thông báo thành công**: banner `role="status"` trong trang, qua `?notice=` rồi gỡ khỏi URL. Không Toast.
- **Quyền ở giao diện**: `RequireRole` không dựng nội dung (nên không gửi request) khi vai trò không đủ. Backend vẫn là nơi quyết định.

### Sửa mã đã nghiệm thu (đã được duyệt ở Q13)
| File | Thay đổi |
|---|---|
| `components/shell/nav.ts` | Bỏ `batch` của "Nhà cung cấp"; thêm breadcrumb `/suppliers/new`, `/{id}`, `/{id}/edit` |
| `tests/unit/shell.test.tsx` | Danh sách link của OWNER thêm "Nhà cung cấp"; ví dụ mục mờ đổi từ "đợt 4.3" sang "đợt 4.4" (mục "Nhập kho"); **giữ nguyên ý kiểm**, chỉ thêm kiểm tra. Không xóa hay làm yếu assertion nào |
| `components/session/query-client.ts`, `session-provider.tsx` | Thêm `discardRoleScopedData` và theo dõi vai trò của chính tài khoản: khi đổi, loại phản hồi đang bay của quyền cũ, đặt lại mọi query trừ `["me"]`. Không đổi hành vi khi vai trò không đổi |

## 4. Danh sách file

Mới (`admin-web/`):
`src/lib/catalog.ts`, `src/lib/form/{failure,roles,text}.ts`, `src/lib/use-form-draft.ts`, `src/lib/use-unsaved-changes.ts`,
`src/components/form/{form-parts,unknown-outcome,concurrency-dialog}.tsx`, `src/components/catalog/parts.tsx`,
`src/components/suppliers/{supplier-list,supplier-detail,supplier-form,supplier-pages}.tsx`,
`src/app/(app)/suppliers/{page.tsx,new/page.tsx,[supplierId]/page.tsx,[supplierId]/edit/page.tsx}`,
`tests/unit/{suppliers.test.tsx,form-lib.test.ts,unsaved-changes.test.tsx,session-role.test.tsx,server/proxy-writes.test.ts}`, `e2e/suppliers.spec.ts`.

Sửa: `src/components/shell/nav.ts`, `src/components/session/{query-client.ts,session-provider.tsx}`, `tests/unit/shell.test.tsx`, `e2e/support/backend.ts` (thêm hàm chuẩn bị dữ liệu, không đổi hàm cũ), `ops/web-test-baseline.json`, `docs/36_testing_process.md` (thêm một dòng bảng baseline), `docs/42`, `docs/43`, `PROJECT_PROGRESS.md`.
Mới (docs): `docs/44_phase_4_3a_handover.md` (file này).

## 5. Số test và baseline

| | Trước | Sau | Thêm |
|---|---|---|---|
| Unit test case | 172 | **252** | 80 (37 `suppliers`, 23 `form-lib`, 10 `proxy-writes`, 6 `unsaved-changes`, 3 `session-role`, +1 trong `shell`) |
| E2E test case | 44 | **55** | 11 |

`ops/web-test-baseline.json` được nâng từ 172/44 lên **252/55** (ngoại lệ ops duy nhất mà bạn cho phép: chỉ đổi số). Bạn đang giữ baseline hiện hành 172/44 ở `docs/36`; **số mới chỉ nên được coi là baseline khi bạn nghiệm thu 4.3a**. Nếu không đồng ý nâng, hoàn nguyên hai số này: `Test-Web` vẫn chạy được (baseline chỉ là mức tối thiểu). Số unit 252 gồm cả `toolchain.test.ts` (chỉ pass với Node 24).

## 6. Áp dụng và kiểm thử (Windows PowerShell 5.1, thư mục gốc repo)

Điều kiện dùng `Test-Web.ps1` thay `Test-Full.ps1` (`docs/36`): không đổi `backend`, `ops` (trừ hai con số baseline), `.github`, `.gitattributes`, `docs/28`. Kiểm:

```powershell
cd D:\University\Project\Smart_Inventory
git fetch origin
git log -1 --oneline                      # mong doi 03c4ac6 (hoac commit tai lieu 4.3 neu da commit goi ke hoach)
git status --short                        # phai sach truoc khi giai nen
```
```powershell
Expand-Archive -Path .\smart-inventory-phase-4-3a.zip -DestinationPath . -Force
git status --short                        # chi co cac file o muc 4
git diff --name-only -- backend .github .gitattributes docs/28_api_contract.md admin-web/package.json admin-web/package-lock.json   # phai rong
git diff -- ops                           # chi hai con so trong ops\web-test-baseline.json
```
Chạy từng lệnh một (dán nhiều dòng một lúc làm PSReadLine báo lỗi hiển thị).

Khi đang sửa hoặc xem từng phần (kết quả luôn PARTIAL, **không dùng để nghiệm thu**):
```powershell
cd admin-web
npm run lint
npm run typecheck
npx vitest run tests/unit/suppliers.test.tsx
cd ..
.\ops\Test-Web.ps1 -Spec suppliers.spec.ts
```
**Nghiệm thu** (không `-Spec`, `-E2eOnly`, `-Jar`; commit trước để báo cáo ghi đúng commit):
```powershell
git add -- .
git commit -m "feat(admin-web): add write form foundation and supplier management (4.3a)"
.\ops\Test-Web.ps1
git rev-parse --short HEAD
```
Nếu dừng ở mục "jar Backend hop le" thì chạy `.\ops\Test-All.ps1` rồi chạy lại `Test-Web.ps1`. Sau đó `git push` và xem `CI`, `Web CI` của đúng commit đó. `Test-Full.ps1` chạy khi kết thúc 4.3e.

Mong đợi: unit 252/252, E2E 55/55, FAIL 0, SKIP 0, baseline đạt.

## 7. Giới hạn và điểm cần biết

| # | Nội dung |
|---|---|
| 1 | **Nút Back/Forward** của trình duyệt rời form chưa lưu **không có cảnh báo** (đã duyệt hoãn kỹ thuật `popstate`). Form tạo vẫn giữ nháp trong tab |
| 2 | Kiểm tra đồng thời **giảm nguy cơ ghi đè nhưng không chống tuyệt đối**: Backend không có version/ETag; một thay đổi xảy ra giữa lần đọc lại và lúc gửi PUT vẫn có thể bị ghi đè. Sửa triệt để cần migration và API (ngoài phạm vi, chưa duyệt) |
| 3 | Khóa tự nhiên (tên) **không** phải idempotency hoàn chỉnh. Kiểm tra thấy trùng tên không chứng minh là lần gửi của bạn; web chỉ nêu sự thật và cho mở bản ghi |
| 4 | Backend coi "Công ty A" và "công ty a" là hai tên khác nhau. Form chỉ gợi ý (không chặn) khi gõ tên chỉ khác chữ hoa/thường |
| 5 | Request ghi không đi qua `QueryCache.onError` của 4.1, nên 403 trong form được làm mới vai trò bằng `refreshRoleOnForbidden`. Đây là điều mình phát hiện khi rà E2E "bị hạ quyền", đã sửa trong đợt này; **không** sửa `QueryCache` |
| 6 | Tên NCC dài hơn 100 ký tự tính theo đơn vị UTF-16 như Backend; ký tự ngoài mặt phẳng cơ bản (ví dụ emoji) tính 2 |
| 7 | `GET /api/suppliers?q=` là chuỗi con không phân biệt hoa thường. Bước "Kiểm tra" đọc tối đa 20 trang; vượt thì coi là chưa thấy |
| 8 | Sandbox dùng Node 22: một test môi trường FAIL (mục 1); chưa kiểm được trên Node 24 |
| 9 | Mật khẩu chưa xuất hiện ở 4.3a; các quy tắc mật khẩu (`docs/43` mục 12) áp dụng từ 4.3d |

Không có lỗi Backend hay API contract nào được phát hiện trong đợt này.

## 8. Tiêu chí nghiệm thu 4.3a

Chủ dự án đánh dấu từng mục sau khi chạy `Test-Web.ps1` và thử tay trên `smartinv_dev`.

**Tự động**
- [ ] `Test-Web.ps1` đầy đủ PASS: unit 252/252, E2E 55/55, FAIL 0, SKIP 0, báo cáo ghi đúng commit.
- [ ] `CI` và `Web CI` xanh trên đúng commit.
- [ ] `git diff` cho thấy không đổi Backend, migration, `docs/28`, proxy, allowlist, dependency, CI.

**Nhà cung cấp (thử tay)**
- [ ] OWNER và MANAGER: tạo (tên có khoảng trắng đầu/cuối), xem, sửa tên, sửa thời gian giao, để trống thời gian giao (có xác nhận), ngừng hoạt động và kích hoạt lại (có xác nhận).
- [ ] Tạo trùng tên: lỗi ở ô tên, nội dung còn nguyên.
- [ ] Nhập `1,5` hoặc `abc` ở thời gian giao: báo lỗi, không gửi.
- [ ] STAFF: thấy menu, chỉ đọc; không có nút Thêm, Sửa, Ngừng hoạt động; vào thẳng `/suppliers/new` thấy "Không có quyền truy cập".
- [ ] Bộ lọc và trang nằm trên URL; tải lại giữ nguyên.
- [ ] Bàn phím: `/` để tìm, ↑ ↓ Enter trên bảng, Tab qua form, Esc đóng hộp thoại. Tablet 768 px không tràn ngang.

**Hành vi nền tảng (thử tay)**
- [ ] Gõ dở form tạo rồi bấm "Tồn kho" trên menu: hỏi trước; Ở lại thì giữ nội dung; Rời đi rồi quay lại thì thấy nháp được khôi phục.
- [ ] Hai cửa sổ cùng sửa một nhà cung cấp: người lưu sau thấy hộp "Dữ liệu đã được thay đổi" và chọn được Tải lại hoặc Ghi đè.
- [ ] Bấm Lưu hai lần nhanh: chỉ một nhà cung cấp được tạo.
- [ ] Ngắt mạng (Chrome DevTools, Offline) lúc bấm Lưu: hiện "Chưa biết thao tác...", form khóa, bật mạng lại bấm Kiểm tra; không có gì tự gửi lại.
- [ ] Hết phiên giữa lúc nhập: hộp đăng nhập lại hiện, nội dung còn nguyên, lưu được sau khi đăng nhập.
- [ ] Đổi MANAGER thành STAFF (bằng OWNER ở cửa sổ khác) khi MANAGER đang mở form: lần lưu báo lỗi quyền, trang chuyển sang "Không có quyền truy cập", menu cập nhật.
- [ ] Tồn kho và Cảnh báo vẫn hoạt động như cũ.

## 9. Commit message đề xuất

```
feat(admin-web): add write form foundation and supplier management (4.3a)

Form foundation (validation, error mapping, unknown-outcome verify,
pre-PUT concurrency re-read, unsaved-leave guard, create drafts) and the
supplier list/detail/create/edit/activate screens. Re-scope session cache on
role change. Raise web test baseline to 252 unit / 55 E2E (pending acceptance).
```

Không đánh dấu COMPLETED cho đến khi bạn xác nhận kết quả nghiệm thu. Sau khi 4.3a được nghiệm thu, mình mới bắt đầu 4.3b (SKU).
