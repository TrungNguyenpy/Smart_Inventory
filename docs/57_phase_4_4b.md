# Phase 4.4b: Nhập kho (bàn giao)

Ngày 17/12/2026. Trạng thái: **CHỜ NGHIỆM THU**. Kế hoạch `docs/56`. Nền `6ed4ab6` (505 unit / 104 E2E, Backend 859). Không sửa Backend, migration, API, dependency, proxy, allowlist, CI.

## 1. Đã làm
- **Chốt ID**: `apiFetch`, `fetchJsonText`, `sendBody` kiểm cả thành công lẫn lỗi; đăng nhập BFF kiểm trước `JSON.parse`; `?skuId=`, `?supplierId=` chỉ đổi sang số khi ≤ 15 chữ số.
- **`useDraft`**: lưu thân request trước khi gửi; khôi phục "chưa rõ" sau tải lại; gửi lại đúng từng byte.
- **Khung phiếu**: bảng dòng, ô chọn SKU bằng bàn phím, xem trước, khung chưa rõ, hook gửi.
- **Trang `/receipts/new`**: menu "Nhập kho"; cảnh báo đăng xuất khi còn lần gửi chưa rõ.

## 2. File thay đổi (trong `admin-web/`)
Mới: `src/app/(app)/receipts/new/page.tsx`, `src/lib/stock-write.ts`, `src/components/stock-write/{line-table,sku-picker,preview-panel,unresolved-panel,receipt-form}.tsx`, `use-document-submit.ts`, `tests/unit/{id-guard,stock-draft,stock-write}.test.ts`, `receipt-form.test.tsx`, `e2e/zz-phase44-receipts.spec.ts`.

Sửa: `src/lib/{api,raw-fetch,use-draft,draft-store}.ts`, `src/server/session-handlers.ts`, `src/components/{alerts/alert-list,documents/document-list,skus/sku-list}.tsx`, `src/components/shell/{nav.ts,user-actions.tsx}`, `tests/unit/shell.test.tsx` (chỉ thêm "Nhập kho" vào danh sách link), `e2e/support/backend.ts` (chỉ thêm hàm).

Tài liệu: `docs/43`, `docs/56`, `docs/57`, `PROJECT_PROGRESS.md`.

So với `docs/56`: không tạo `document-form`, `submit-bar` (chưa cần). Không có file ngoài danh sách.

## 3. Kết quả lúc bàn giao (môi trường của Claude: Ubuntu, Node 24.24.0)
| Kiểm tra | Kết quả |
|---|---|
| `npm run lint`, `typecheck`, `build` | PASS |
| Unit test | PASS **537/537** (505 cũ + 32 mới) |
| `zz-phase44-receipts.spec.ts` (11 test) với **backend giả lập** | PASS 11/11. Chỉ kiểm giao diện và cách viết spec, **không phải bằng chứng nghiệm thu** |
| E2E với Backend và PostgreSQL thật (115 test) | **NOT RUN** (không build được Backend: proxy chặn Maven) |
| Round-trip 18 chữ số (Q1) với Backend thật qua giao diện | **NOT RUN** |
| `Test-Web.ps1`, `Test-Full.ps1`, CI, Web CI | **NOT RUN** |

Q1 và Q2 **chưa được coi là hoàn tất** cho tới khi `Test-Web.ps1` PASS.

## 4. Tích hợp và nghiệm thu (PowerShell)
```powershell
cd D:\University\Project\Smart_Inventory
git status --short        # chỉ được có docs/56, PROJECT_PROGRESS.md từ gói kế hoạch, hoặc sạch
Expand-Archive -Path "$env:USERPROFILE\Downloads\phase44b.zip" -DestinationPath D:\University\Project\Smart_Inventory -Force
git status --short        # đối chiếu với mục 2
git add -A
git commit -m "feat(web): 4.4b nhap kho, chot ID va khoi phuc lan gui chua ro"
git status --short        # phải rỗng
powershell -ExecutionPolicy Bypass -File .\ops\Test-Web.ps1
```
Đạt khi: exit 0, FAIL 0, SKIP 0, `commitDirty = False`, đúng commit, 537 unit và 115 E2E. Baseline giữ 505/104 cho tới commit nghiệm thu. **Chưa push** trước khi có commit tài liệu + baseline (push một lần). Nếu FAIL: gửi `test-report.json` và log.

### Thử tay (tùy chọn)
1. Menu "Nhập kho": chọn SKU bằng bàn phím, `Ctrl+Enter` xem trước, ghi sổ.
2. Tắt Backend rồi ghi sổ: khung "Chưa rõ kết quả"; bật lại, tải lại trang, "Gửi lại đúng nội dung cũ": đúng 1 phiếu.
3. Đăng nhập STAFF: không có ô giá và thời điểm.

## 5. QĐ4: rà lưu giá trong `sessionStorage`
**Hiện trạng (chưa phải bảo mật):**
- Thân đã gửi và nháp của lần chưa rõ **vẫn chứa giá** trong `sessionStorage` của tab. Người ngồi ở tab đó đọc được bằng DevTools, kể cả sau khi bị hạ xuống STAFF. Web chỉ không hiển thị và không cho gửi.
- Nháp chưa gửi chỉ bị bỏ giá khi mở lại form Nhập kho.
- Dữ liệu mất khi đóng tab hoặc đăng xuất.

**Đề xuất (cần duyệt vì sẽ xóa giá khỏi thân đã lưu):** khi phát hiện hạ quyền, thay thân có giá bằng bản đối soát không giá `{requestId, giờ gửi, dòng: SKU, đơn vị, số lượng, lô}`. Được: giá không còn trong trình duyệt, vẫn đối soát được. Mất: không gửi lại được nữa kể cả khi được khôi phục quyền.

**Giới hạn đối soát:** API chứng từ **không trả `requestId`**, giao diện không tìm theo mã này được. Quản lý đối chiếu theo người tạo, giờ và dòng hàng; muốn đối chiếu đúng mã phải tra cột `request_id` trong database.

## 6. Đối chiếu BA và Backend (báo cáo riêng, không sửa)
- BA mục 2: "Xem giá nhập" chỉ OWNER, MANAGER. BA **không nói** ai được **nhập** giá.
- Backend (`docs/04` D5): từ chối giá của STAFF trên lô **đã có** (`UNIT_COST_NOT_ALLOWED`), nhưng **nhận** giá của STAFF khi tạo lô mới.
- Không mâu thuẫn câu chữ BA, nhưng là khoảng trống: web ẩn ô giá (Q4) còn gọi API trực tiếp thì STAFF vẫn đặt được giá. Việc chặn gửi lại ở mục 5 cũng chỉ ở web; hạ quyền đúng giữa lúc đọc vai trò và lúc gửi vẫn lọt.
- Cần bạn quyết: giữ nguyên, hay giao một đợt Backend riêng để từ chối mọi `unitCost` của STAFF.

## 7. Giới hạn và rủi ro khác
- Đóng tab thì mất `requestId` (giữ quyết định dùng `sessionStorage`); đã test rời trang và tải lại, không khôi phục được sau khi đóng tab.
- ID phiếu 16 chữ số (≥ 10^15, vẫn an toàn): ghi được, nhưng trang chi tiết chưa mở được; form báo mã phiếu. Route không đổi trong đợt này.
- ID từ 2^53: trang không hiển thị dữ liệu; sau khi ghi thì coi là chưa rõ, gửi lại sẽ tiếp tục báo lỗi cho tới khi người dùng chủ động bỏ.
- Không gửi thời điểm mà gửi lại muộn và lần đầu chưa ghi: phiếu mang giờ gửi lại.
- Xem trước không phát hiện được xung đột lô.
- Ghi nhầm chưa đảo được trên web đến 4.5.
