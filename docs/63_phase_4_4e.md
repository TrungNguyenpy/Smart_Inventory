# Phase 4.4e: Hủy hàng (bàn giao)

Ngày 18/12/2026. Trạng thái: **đã triển khai, CHỜ NGHIỆM THU** (chưa COMPLETED). Kế hoạch `docs/62` (QĐ1–QĐ9 mặc định đã duyệt). Nền `52a3f49` (582 unit / 135 E2E, Backend 859).
Không sửa Backend, migration V1–V4, API, allowlist, proxy, dependency, CI, `use-draft`, `draft-store`, `raw-fetch`, `api`, `issue-form`, `inbound-form`, `sku-picker`.

## 1. Đã làm
- Trang `/wastes/new` (`waste-form.tsx`, `waste-preview-panel.tsx`, `lib/waste-preview.ts`, `lib/sku-lots.ts`); menu "Hủy hàng" thành link. Form riêng, không đổi hành vi Nhập kho, Tồn đầu, Xuất kho.
- Mỗi dòng bắt buộc chọn lô từ danh sách lô còn tồn của SKU; phiếu bắt buộc lý do 3–200.
- Danh sách lô đọc **hết các trang** (`size=100`, theo `totalPages`); báo lỗi nếu vượt 5.000 lô thay vì cắt bớt.

## 2. Yêu cầu bổ sung và cách đáp ứng
| Yêu cầu | Cách đáp ứng | Bằng chứng |
|---|---|---|
| Tách `waste-form.tsx`, không đổi hành vi cũ | File mới; `issue-form`, `inbound-form`, `sku-picker` không sửa | Unit cũ 582 PASS; E2E cũ NOT RUN lúc bàn giao |
| Bắt buộc lô từng dòng và lý do cấp phiếu | `checkWasteLine` (lô), `reasonProblem`; Ghi sổ chặn khi thiếu | Unit PASS; E2E "thiếu lô hoặc lý do" (gồm API trực tiếp 422) NOT RUN |
| Chọn lô phân trang, không bỏ sót sau 100 | `fetchAllLots` | Unit `sku-lots` (5) và form (lô ở trang 2) PASS; E2E "101 lô" NOT RUN |
| Hủy lô hết hạn và SKU vô hiệu còn tồn; không FEFO | Lô hết hạn chỉ gắn nhãn; `includeInactive`; thân không có FEFO | Unit PASS; E2E (kèm đối chứng xuất lô hết hạn → 422 `LOT_EXPIRED`) NOT RUN |
| Đổi SKU/lô/đơn vị/số lượng/thời điểm → xem trước lại; đổi lý do thì không | Chữ ký xem trước không chứa lý do | Unit (it.each + test lý do) PASS; E2E NOT RUN |
| Chưa rõ: giữ nguyên payload, lý do, requestId; không tự sửa thời điểm khi hạ quyền | Không có mã gỡ thời điểm; nháp và thân đã gửi bất biến | Unit (2 test hạ quyền) PASS; E2E hạ quyền NOT RUN |
| Lô hết hạn theo Asia/Ho_Chi_Minh, không phụ thuộc nửa đêm | `receiveExpiredLot`: nhập lùi 47 giờ, hạn = ngày Việt Nam của đúng mốc đó (cùng một mốc nên không lệch khi sát nửa đêm); sau ≥ 24 giờ lô luôn hết hạn | E2E NOT RUN |
| Baseline, không làm yếu test | Chỉ thêm | Unit 610/610 PASS |
| Không đổi Backend/API/... | Xem đầu trang | `git diff --name-only 52a3f49 HEAD` |

## 3. File
Mới: `src/components/stock-write/{waste-form,waste-preview-panel}.tsx`, `src/lib/{waste-preview,sku-lots}.ts`, `src/app/(app)/wastes/new/page.tsx`, `tests/unit/{waste-form.test.tsx,sku-lots.test.ts,waste-preview.test.ts}`, `e2e/zz-phase44-wastes.spec.ts`, `docs/62`, `docs/63`.
Sửa (đã nghiệm thu, liệt kê theo Q9): `shell/nav.ts` (bỏ `batch` của Hủy hàng), `tests/unit/shell.test.tsx` (thêm "Hủy hàng" vào danh sách link; **title "Chưa triển khai, dự kiến đợt 4.4" đổi thành "4.5"** vì Hủy hàng là mục duy nhất của đợt 4.4: cùng một khẳng định, mục chưa triển khai là Kiểm kê), `e2e/support/backend.ts` (chỉ thêm `countWastes`, `wasteDirect`, `wasteRaw`, `issueRaw`, `receiveExpiredLot`, `receiveManyLots`), `docs/43`, `docs/62`, `PROJECT_PROGRESS.md`.

## 4. Kiểm thử
| Hạng mục | Kết quả | Ghi chú |
|---|---|---|
| `tsc --noEmit`, `eslint src tests e2e` | PASS | máy Claude, Node 24.24.0 |
| `next build` | PASS | máy Claude |
| Unit toàn bộ | **PASS 610/610** (582 cũ + 18 `waste-form` + 5 `sku-lots` + 5 `waste-preview`) | máy Claude |
| E2E mới `zz-phase44-wastes` (10 test) | **NOT RUN** | Backend thật không build được ở máy Claude; chỉ qua `tsc`/`eslint` |
| E2E cũ (135) | NOT RUN trong đợt này | |
| `Test-Web.ps1` | **NOT RUN** | chủ dự án chạy |
| `Test-Full.ps1` | NOT RUN | Backend không đổi |
| `CI`, `Web CI` | NO RUN | |

Dự kiến sau nghiệm thu: 610 unit / 145 E2E (cần số thật từ `Test-Web`); `ops/web-test-baseline.json` chưa đổi.

## 5. Nghiệm thu
```powershell
cd D:\University\Project\Smart_Inventory
Expand-Archive -Path "$env:USERPROFILE\Downloads\phase44e.zip" -DestinationPath . -Force
git status --short
cd admin-web; npm ci; npx tsc --noEmit; npx eslint src tests e2e; npx vitest run; cd ..
.\ops\Test-Web.ps1 -Spec zz-phase44-wastes
git add -A; git commit -m "feat(web): implement phase 4.4e waste"
.\ops\Test-Web.ps1
```
Tiêu chí (docs/62 mục 7): lô hết hạn hủy được; thiếu lô/lý do bị chặn (web và API); gửi lại sau khi ghi đúng một phiếu; thiếu tồn không ghi; 101 lô chọn được lô cuối; test cũ giữ nguyên, FAIL 0, SKIP 0, không thấp hơn 582/135; `commitDirty=False`.

## 6. Giới hạn, rủi ro (spec E2E chưa từng chạy)
- Các kỳ vọng suy từ mã Backend, **chưa quan sát thật**: (a) Backend tra `requestId` trước khi xét quyền ghi lùi nên STAFF gửi lại được thân có `occurredAt` (test hạ quyền); (b) lô hết tồn không có trong danh sách lô mặc định (nên test chấp nhận `"0"` hoặc vắng); (c) phiếu nhập 101 dòng được nhận; (d) định dạng nhãn lô trong ô chọn. Nếu FAIL ở các điểm này, báo kèm Expected/Received; không nới assertion.
- Danh sách lô chỉ để chọn, có thể cũ khi ghi; Backend kiểm lại (409).
- STAFF có nháp mang thời điểm lùi > 5 phút sẽ bị Backend từ chối khi ghi mới; ô thời điểm vẫn hiện để xóa. Đây là chủ ý (không tự sửa).
- Hai phiên "tranh chấp" dùng cùng một tài khoản.

## 7. Nghiệm thu
(để trống, chờ chủ dự án)
