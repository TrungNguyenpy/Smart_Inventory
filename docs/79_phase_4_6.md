# Phase 4.6: Gợi ý nhập, đơn đã đặt và nhật ký (Admin Web)

Ngày: 19/12/2026. Trạng thái: **COMPLETED 19/12/2026 (nghiệm thu tích hợp cuối Phase 04)**. Gốc: `7dd2f88`.
Phạm vi theo `docs/30` và `docs/54` Q7. Dùng Backend hiện có; **không đổi** Backend, migration V1-V4, allowlist, proxy, dependency, CI. Phạm vi đợt 4.6 không gồm Import CSV (triển khai ở 4.7).

## 1. Chức năng
| Màn hình | Đường dẫn | Vai trò | API |
|---|---|---|---|
| Gợi ý nhập (danh sách) | `/replenishment` | OWNER, MANAGER | `GET /api/replenishment/suggestions` (lọc needsOrder, nhà cung cấp, nhóm, tìm kiếm, phân trang) |
| Chi tiết gợi ý | `/replenishment/{skuId}` | OWNER, MANAGER | `GET /api/replenishment/suggestions/{skuId}` |
| Đơn đã đặt | `/expected-orders` | xem: mọi vai trò; ghi: OWNER, MANAGER | `GET/POST /api/expected-orders`, `.../{id}/reschedule`, `.../{id}/close` |
| Nhật ký | `/audit-logs` | OWNER, MANAGER | `GET /api/audit-logs` (chỉ đọc) |
| Gắn đơn vào dòng phiếu nhập | form Nhập kho | OWNER, MANAGER | `expectedOrderId` trong `POST /api/receipts` và preview |

- **Gợi ý nhập:** mọi con số do Backend tính; Web chỉ hiển thị. Chi tiết có bảng "Diễn giải công thức" (SS, ROP, IP, Q_thô, Q, Q_max, U/d kèm công thức theo `docs/01` mục 4.4), lô theo FEFO, tiêu thụ theo ngày với trạng thái ngày, cảnh báo có giải thích (mã lạ hiện nguyên mã). Giá trị Backend trả `null` hiện "—", không tự tính thay. SKU vô hiệu (422 `SKU_INACTIVE`) có thông báo riêng. Cảnh báo REORDER ở màn Cảnh báo mở thẳng chi tiết gợi ý.
- **Đơn đã đặt:** lọc trạng thái, quá hạn, SKU; tạo (từ danh sách hoặc từ chi tiết gợi ý), dời ngày, đóng. Ngày dự kiến không trước hôm nay theo giờ Việt Nam (D3).
- **Nhật ký:** lọc từ-đến, người thực hiện (bấm tên để lọc), hành động, loại và mã đối tượng; xem `detail` dạng JSON; liên kết tới chứng từ/SKU/NCC/người dùng (người dùng chỉ OWNER). Không có thao tác ghi.
- **Phiếu nhập:** dòng phiếu nhập (không phải tồn đầu) có ô "Gắn đơn đã đặt" khi SKU có đơn mở; ẩn khi không có. Đổi SKU xóa lựa chọn. Không gắn thì thân gửi đi không có khóa `expectedOrderId`.

## 2. Phân quyền và chống ghi trùng
- Trang ghi/xem hạn chế dùng `RequireRole`; STAFF vào `/replenishment`, `/audit-logs` thấy "Không có quyền truy cập" và **không gửi request nào**. STAFF xem được đơn nhưng không có nút ghi. Backend vẫn là chốt chặn thật.
- Tạo đơn: `requestId` theo intent (gửi lại cùng `requestId` và thân khi mất kết nối; sau khi bị từ chối dứt khoát và sửa mới có `requestId` mới; sửa form sau kết quả chưa rõ bị chặn, phải "Kiểm tra" rồi "Gửi lại"). Bấm đúp chỉ gửi một request.
- Dời ngày, đóng đơn: khóa chống bấm đúp; dựa vào replay của Backend (D4, D5: không cần `requestId`). Hàm "Kiểm tra" đọc lại đơn và **không khẳng định do mình thực hiện** (thông báo "Chưa có bằng chứng...").
- Số lượng dùng giải mã chính xác (`QUANTITY_KEYS` thêm khóa của gợi ý và đơn); ID vẫn kiểm an toàn.

## 3. Thay đổi test cũ (có chủ đích, đề nghị chủ dự án duyệt)
| File | Đổi |
|---|---|
| `tests/unit/alerts.test.tsx` | Mô tả REORDER không còn "(4.6)" mà trỏ tới Gợi ý nhập |
| `tests/unit/shell.test.tsx` | 3 mục menu Gợi ý nhập, Đơn đã đặt, Nhật ký thành link; mục chưa làm còn Import CSV, nhãn "dự kiến đợt 4.7" |
Không xóa, skip hay làm yếu test nào. `stock-write.test.ts` không đổi (khóa `expectedOrderId` chỉ có khi được chọn).

## 4. Tệp
Mới: `src/lib/{replenishment,expected-orders,audit-logs}.ts`; `src/components/{replenishment,expected-orders,audit}/*`; 4 trang `src/app/(app)/{replenishment,replenishment/[skuId],expected-orders,audit-logs}/page.tsx`; test `phase46-{orders,replenishment,audit,receipt-order,contract}`; `e2e/zz-phase46-integration.spec.ts`.
Sửa: `exact-decode.ts`, `nav.ts`, `alerts.ts`, `alert-list.tsx`, `inbound-form.tsx`, `e2e/support/backend.ts` (chỉ thêm cuối file), 2 test ở mục 3.

## 5. Bằng chứng (môi trường soạn thảo, KHÔNG phải nghiệm thu)
| Hạng mục | Kết quả |
|---|---|
| `tsc --noEmit`, `eslint . --max-warnings=0` | PASS |
| `vitest run` toàn bộ | 917 PASS, 1 FAIL: `toolchain.test.ts` (sandbox Node 22.23.5, dự án khóa 24.24.0): lỗi môi trường |
| Test mới | 5 file `phase46-*` (đơn 21, gợi ý 14, nhật ký 10, phiếu nhập gắn đơn 4, hợp đồng/hàm 18); tổng vitest 918 mục (851 cũ + 67 mới), 917 PASS |
| E2E `zz-phase46-integration.spec.ts` (6 ca) | **NOT RUN** (cần Backend + PostgreSQL + trình duyệt Playwright) |
| E2E cũ, `Test-Web.ps1`, `Test-Full.ps1`, Backend | **NOT RUN** |
| `CI`, `Web CI` của 4.5S và 4.6 | **Không đọc được từ môi trường soạn thảo; trạng thái 4.5S chưa biết.** Phải xanh trước khi nghiệm thu 4.6 (đợt lớn, `docs/36`) |

### Bằng chứng thực tế trên máy của chủ dự án (19/12/2026)
- Commit mã `42f51c0`, `commitDirty=False` theo xác nhận của chủ dự án.
- Spec riêng: 6/6 PASS, RunId `20261219-195500-69f0`.
- Test-Web đầy đủ: 1179/1179 PASS, 0 FAIL, 0 SKIP, exit 0; RunId `20261219-195637-a395`. 918 unit thực tế (919 mục), 245 E2E (248 mục). Baseline mới 918/245; Backend 872 theo 4.5S.
- Lần đầu 5/6 PASS (RunId `20261219-194007-47f9`, commit `ce21656`): test tạo đơn chưa chọn đơn vị bắt buộc. Lần tiếp theo vẫn lỗi (`20261219-194901-6bf8`, patch chưa áp). Fix1 chọn đơn vị, kiểm HTTP 201 và audit đúng một lần; chỉ sửa spec.
- CI và Web CI 4.5S trên `7dd2f88`: PASS (CI #70, Web CI #42). Không có Test-Full/CI riêng cho 4.6; nghiệm thu tích hợp cuối 4.7: Test-Full PASS trên ff0d076, CI #71 / Web CI #43 PASS trên dab2676. Chủ dự án đã duyệt đóng theo docs/81; kiểm hiển thị OWNER qua ảnh, không xác nhận toàn bộ checklist kiểm tay.

## 6. Nghiệm thu trên máy (PowerShell, từ thư mục gốc repo, cây sạch)
```powershell
git status --short
git am .\patches\0001-feat-web-4.6-goi-y-nhap-don-da-dat-nhat-ky.patch
.\ops\Test-Web.ps1 -Spec zz-phase46-integration.spec.ts
.\ops\Test-Web.ps1 -Spec alerts.spec.ts
.\ops\Test-Web.ps1 -Spec documents.spec.ts
.\ops\Test-Web.ps1
.\ops\Test-Full.ps1
```
Checklist kiểm tay: (1) OWNER mở `/replenishment`, lọc "Cần đặt", Enter vào chi tiết, đối chiếu một SKU với công thức; (2) "Ghi nhận đặt hàng" bấm đúp, chỉ 1 đơn; (3) `/expected-orders` dời ngày, đóng đơn; (4) nhập kho có gắn đơn, đơn giảm phần còn lại; (5) `/audit-logs` thấy dòng tạo/dời/đóng; (6) STAFF không thấy Gợi ý nhập, Nhật ký, nút ghi đơn; (7) tắt mạng lúc tạo đơn rồi "Kiểm tra" và "Gửi lại" không tạo trùng.
Baseline riêng 4.6 theo Test-Web thực tế (918/245); baseline tích hợp hiện hành 938/249. Test-Full tích hợp cuối 4.7 đã PASS 2075/2075, RunId `full-20261219-204146`, Web RunId `20261219-205009-0007`. CI #71 / Web CI #43 PASS trên dab2676; không áp patch tài liệu 0002 cũ. Xem docs/81.

## 7. Giới hạn đã biết
- E2E đã PASS trên máy của chủ dự án; đã kiểm hiển thị OWNER qua ảnh, chưa ghi nhận toàn bộ thao tác kiểm tay.
- Backend lọc gợi ý trong bộ nhớ (theo `docs/28`), danh sách lớn chậm hơn danh sách có chỉ mục.
- `detail` nhật ký hiện JSON thô, chưa diễn giải theo từng loại hành động.
- Đơn đã đặt chưa có trang chi tiết riêng nên dòng nhật ký `expected_order` không có liên kết.
- Chưa có quyết định cần chủ dự án chốt; không phát hiện mâu thuẫn nghiệp vụ.
