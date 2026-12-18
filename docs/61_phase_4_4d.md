# Phase 4.4d: Xuất kho & FEFO (bàn giao)

Ngày 18/12/2026. Trạng thái: **đã triển khai, CHỜ NGHIỆM THU** (chưa COMPLETED). Kế hoạch `docs/60` (QĐ1–QĐ7 mặc định đã duyệt). Nền `9db7955` (556 unit / 125 E2E, Backend 859).
Không sửa Backend, migration V1–V4, API, allowlist, proxy, dependency, CI, `use-draft`, `draft-store`, `raw-fetch`, `api`.

## 1. Đã làm
- Trang `/issues/new` (`issue-form.tsx`, `issue-preview-panel.tsx`, `lib/issue-preview.ts`); menu "Xuất kho" thành link.
- Xem trước và FEFO do Backend; web không tự tính phân bổ, quy đổi hay thiếu hàng.
- `SkuPicker` thêm prop `includeInactive` (mặc định false, nên Nhập kho/Tồn đầu không đổi); Xuất kho bật để SKU vô hiệu còn tồn vẫn xuất được.

## 2. Yêu cầu bổ sung và cách đáp ứng
| Yêu cầu | Cách đáp ứng | Bằng chứng |
|---|---|---|
| Sửa SKU/đơn vị/số lượng/lô/thời điểm thì bỏ xem trước | Chữ ký xem trước là thân request xem trước; đổi là mất kết quả, Ghi sổ khóa | Unit (it.each qty/đơn vị/thời điểm, SKU, lô, lý do) PASS; E2E `thiếu tồn…` NOT RUN |
| FEFO hoàn toàn từ Backend | Không có mã tính lô ở web; thân ghi sổ không có `lotId` khi không chỉ định | Unit PASS; E2E "FEFO khớp Backend" NOT RUN |
| 409 sau xem trước: giữ nháp, hiện lỗi, xem lại | Nháp và `requestId` giữ; danh sách thiếu hàng từ `extensions.items`; xem trước bị coi là cũ | Unit PASS; E2E NOT RUN |
| Chống ghi trùng (bấm đúp, mất phản hồi, tải lại) | `useDraft.submit/resend`, thân gửi lại byte-identical | Unit (bấm đúp, mất phản hồi + tải lại, replay 200) PASS; E2E NOT RUN |
| Ghi đè FEFO | OWNER/MANAGER chọn lô trong ứng viên chưa hết hạn, lý do 3–200 | Unit PASS; E2E NOT RUN |
| Hạ quyền giữa phiên | Gỡ `lotId`/lý do/`occurredAt` khỏi nháp chưa gửi; thân đã gửi có lô: STAFF không gửi lại/bỏ; đọc lại `/api/auth/me` trước khi gửi lại | Unit PASS; E2E NOT RUN |
| SKU vô hiệu còn tồn | `includeInactive` | Unit PASS; E2E NOT RUN |
| Xuất lùi ngày | Chọn thời điểm (OWNER/MANAGER), Backend báo `INSUFFICIENT_STOCK_AT_TIME` | Unit PASS; E2E NOT RUN |
| Số 18 chữ số | `exact-json`/`exact-decode`; ID lô vượt phạm vi an toàn bị chặn | Unit (`issue-preview.test.ts`, `issue-form.test.tsx`) PASS; E2E đối chiếu từng chữ số NOT RUN |
| Giữ baseline, test cũ | Không xóa/sửa assertion; chỉ thêm "Xuất kho" vào danh sách link ở `shell.test.tsx` (đúng Q9) | Unit 582/582 PASS |

## 3. File
Mới: `src/components/stock-write/{issue-form,issue-preview-panel}.tsx`, `src/lib/issue-preview.ts`, `src/app/(app)/issues/new/page.tsx`, `tests/unit/{issue-form.test.tsx,issue-preview.test.ts}`, `e2e/zz-phase44-issues.spec.ts`, `docs/60`, `docs/61`.
Sửa (đã nghiệm thu, liệt kê theo Q9): `sku-picker.tsx` (thêm prop), `shell/nav.ts` (bỏ `batch` của Xuất kho), `tests/unit/shell.test.tsx`, `e2e/support/backend.ts` (chỉ thêm `countIssues`, `receiveLot`, `readLots`, `issueDirect`, `issueWithLotStatusAs`), `docs/43`, `PROJECT_PROGRESS.md`.

## 4. Kiểm thử
| Hạng mục | Kết quả | Ghi chú |
|---|---|---|
| `tsc --noEmit`, `eslint src tests e2e` | PASS | máy Claude, Node 24.24.0 |
| `next build` | PASS | máy Claude |
| Unit toàn bộ | **PASS 582/582** (556 cũ + 18 `issue-form` + 8 `issue-preview`) | máy Claude |
| E2E mới `zz-phase44-issues` (10 test) | **NOT RUN** | chỉ qua tsc/eslint; Backend thật không build được ở máy Claude, Backend giả chưa hỗ trợ `/api/issues`; chưa chạy cả cơ chế |
| E2E cũ (125) | NOT RUN trong đợt này | không sửa mã liên quan ngoài `sku-picker`, `nav` |
| `Test-Web.ps1` | **NOT RUN** | chủ dự án chạy |
| `Test-Full.ps1` | NOT RUN | Backend không đổi |
| `CI`, `Web CI` | NO RUN | |

Dự kiến sau nghiệm thu: 582 unit / 135 E2E (cần số thật từ `Test-Web`); baseline `ops/web-test-baseline.json` chưa đổi.

## 5. Nghiệm thu
```powershell
cd D:\University\Project\Smart_Inventory
Expand-Archive -Path "$env:USERPROFILE\Downloads\phase44d.zip" -DestinationPath . -Force
git status --short
cd admin-web; npm ci; npx tsc --noEmit; npx eslint src tests e2e; npx vitest run; cd ..
.\ops\Test-Web.ps1 -Spec zz-phase44-issues
git add -A; git commit -m "feat(web): implement phase 4.4d issue and FEFO"
.\ops\Test-Web.ps1
```
Tiêu chí: 10 E2E mới PASS với Backend thật; test cũ FAIL 0, SKIP 0; không thấp hơn 556/125; `commitDirty=False`.

## 6. Giới hạn, rủi ro
- Spec E2E mới chưa từng chạy: selector và đường dẫn đã đối chiếu với mã nhưng có thể cần chỉnh khi chạy thật; nếu FAIL do spec thì báo, không nới assertion.
- Lô ứng viên lấy từ lần xem trước gần nhất; sau khi tồn đổi có thể cũ, Backend kiểm lại khi ghi (409/422).
- Ghi sổ có thể cho kết quả khác xem trước nếu tồn đổi giữa chừng: đã có luồng 409.
- Test "tranh chấp hai phiên" dùng hai tab cùng tài khoản.
- `stripPrices` không liên quan (Xuất kho không có giá).

## 7. Nghiệm thu
(để trống, chờ chủ dự án)
