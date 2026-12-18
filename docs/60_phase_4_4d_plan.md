# Smart Inventory — 60. Kế hoạch Phase 4.4d: Xuất kho (Issue)

Ngày 18/12/2026. Trạng thái: **QĐ1–QĐ7 đã duyệt (mặc định); đã triển khai, COMPLETED local 18/12/2026** (xem `docs/61`). Nền: `main` tại `9db7955` (đã kiểm `git fetch`); baseline 556 unit / 125 E2E, Backend 859.
Kế thừa `docs/54` (mục 2.2, 5, 6, 7), `docs/56`, `docs/58`, `docs/59`. Không đổi nghiệp vụ, Backend, API, allowlist (đã có `POST /api/issues` và `/api/issues/preview`), dependency, CI.

## 1. Phạm vi
| Làm | Không làm |
|---|---|
| Trang `/issues/new`, bật menu "Xuất kho" (mọi vai trò) | Hủy hàng (4.4e), đảo phiếu (4.5), import (4.7) |
| Xem trước `POST /api/issues/preview`: phân bổ lô, thiếu hàng, lô ứng viên | Tự tính FEFO, tồn, quy đổi ở web |
| OWNER/MANAGER chỉ định lô từ ứng viên kèm lý do (ghi đè FEFO) | STAFF chỉ định lô |
| Dùng lại vòng đời 4.4b: `requestId`, chưa rõ kết quả, gửi lại nguyên văn, chốt ID, replay | Sửa Backend, migration |

## 2. Đối chiếu Backend (đọc mã `9db7955`)
| Điểm | Kết quả |
|---|---|
| Request | Ghi: `requestId`, `occurredAt?`, `note?` (≤ 500), `lines[]` 1-200 gồm `skuId, unitId, enteredQty, lotId?, fefoOverrideReason?`. Preview: như trên, **không** `requestId`, `note` |
| Ghi đè | `lotId` và `fefoOverrideReason` (3-200) đi cùng nhau, cả hai hoặc không. Cần OWNER/MANAGER: kiểm cả ở preview (403 `PERMISSION_DENIED`) và sau khi chờ khóa lúc ghi |
| Không chọn lô | Backend phân bổ FEFO, một dòng yêu cầu có thể thành nhiều dòng phiếu |
| Lô hết hạn | Không xuất được: dòng chỉ định lô hết hạn trả 422 `LOT_EXPIRED` (chỉ được hủy). FEFO tự bỏ lô hết hạn |
| SKU vô hiệu | Vẫn xuất được nếu còn tồn |
| Thiếu hàng | Preview: `feasible=false` + `shortages[]` (không ném lỗi). Ghi: 409 `INSUFFICIENT_STOCK` hoặc `INSUFFICIENT_STOCK_AT_TIME` + `items[]` cùng dạng; không ghi gì. Ghi sổ tính lại sau khi giữ khóa nên có thể khác preview |
| Thời gian | Cùng `post_document`: không tương lai, ≤ 48 giờ, > 5 phút cần OWNER/MANAGER. `occurredAt` ảnh hưởng `availableAtTime` |
| Giá | Không có giá ở xuất kho (request và preview không có `unitCost`) |
| Idempotency | Khóa theo `requestId`; hash gồm loại, `occurredAt`, ghi chú, mọi dòng theo thứ tự (gồm `lotId`, lý do). Replay: 200 + `Idempotent-Replayed`. **Actor không nằm trong hash** nhưng replay vẫn kiểm actor |
| Xác nhận số lượng lớn | Không có cho xuất |
| Số | `baseQty`, `requested`, `availableAtTime`, `availableNow`, `currentQty`, ID lô là `Long`: có thể > 2^53, phải giải mã chính xác (4.4a) |
| Audit | Ghi đè FEFO có `audit_log` ở Backend; web không đụng |

## 3. Luồng và giao diện
Khung như `/receipts/new` (docs/56): bảng dòng, **Xem trước**, **Ghi sổ** có hộp xác nhận, khung "Chưa rõ kết quả". Khác biệt:
| | Nhập kho | Xuất kho |
|---|---|---|
| Cột riêng | lô, hạn, giá | **Chỉ định lô** (OWNER/MANAGER, sau khi có xem trước) + **Lý do** |
| Bản xem trước | quy đổi, cảnh báo, số lượng lớn | **phân bổ lô** (lô, hạn, số lượng, đơn vị gốc), **thiếu hàng**, **lô ứng viên** (hạn, còn lại, khả dụng tại thời điểm, thứ hạng FEFO) |
| Ghi sổ khi | có bản xem trước hiện hành | có bản xem trước hiện hành **và `feasible = true`** |
| STAFF | ẩn giá và thời điểm | ẩn thời điểm, **không có ô chỉ định lô** |
| SKU chọn | đang hoạt động | gồm SKU vô hiệu (đánh dấu "Vô hiệu") |

### 3.1 Chỉ định lô (OWNER/MANAGER)
Xem trước không chọn lô → bảng ứng viên theo SKU → chọn một lô cho dòng (chỉ lô chưa hết hạn, `availableAtTime > 0`, `fefoRank` khác null) → bắt buộc nhập lý do 3-200 → bản xem trước cũ bị bỏ, xem trước lại. Bỏ chọn lô thì xóa luôn lý do. Lô ứng viên lấy nguyên từ Backend; web không tính lại tồn.

### 3.2 Thiếu hàng
Xem trước báo thiếu: hiện từng mục (SKU, lô nếu có, yêu cầu, khả dụng tại thời điểm, tồn hiện tại, đơn vị gốc; phân biệt `INSUFFICIENT_STOCK` và `..._AT_TIME` bằng câu giải thích), nút Ghi sổ khóa. Backend trả 409 lúc ghi (tranh chấp, preview đã cũ): hiện cùng khung, không ghi gì, cho sửa số lượng; nội dung đổi thì `requestId` mới (docs/54 mục 5.2 bước 4).

### 3.3 Hạ quyền khi đang có nháp (QĐ4)
Xuất không có giá nên không có gì phải gỡ khỏi `sessionStorage`. Quy tắc:
- Nháp **chưa gửi** có lô/lý do: STAFF thì bỏ `lotId` và lý do khỏi nháp, hiện một dòng "đã bỏ chỉ định lô do vai trò thay đổi".
- Lần gửi **chưa rõ** có `lotId`: STAFF không gửi lại được (Backend sẽ 403); không tự bỏ; giữ mã đối soát. Không có `lotId`: STAFF gửi lại nguyên văn được.
- Bỏ yêu cầu chưa rõ: chỉ OWNER/MANAGER (như 4.4b).

## 4. Quyết định cần duyệt
| # | Câu hỏi | Mặc định đề xuất |
|---|---|---|
| QĐ1 | `issue-form.tsx` riêng (không nhồi vào `inbound-form.tsx`), dùng lại `LineTable`, `SkuPicker`, `UnresolvedPanel`, `useDocumentSubmit`, `useDraft` | **Duyệt**. Xuất khác Nhập ở bản xem trước và cột dòng; ép chung sẽ thêm nhánh `if` theo loại |
| QĐ2 | `SkuPicker` thêm prop `includeInactive` (mặc định `false` nên Nhập và Tồn đầu không đổi). Sửa file đã nghiệm thu, thêm test | **Duyệt** |
| QĐ3 | Khóa nút Ghi sổ khi xem trước `feasible=false`; vẫn cho xem trước lại | **Khóa** (thiếu hàng thì Backend cũng 409) |
| QĐ4 | Quy tắc hạ quyền mục 3.3 | **Duyệt** |
| QĐ5 | Chỉ định lô chỉ sau bản xem trước đầu tiên (ứng viên đến từ xem trước), không gọi thêm `GET /api/inventory/lots` | **Duyệt** (đúng docs/54 mục 6) |
| QĐ6 | Hai dòng cùng SKU, trong đó có dòng chỉ định lô: web không chặn, hiển thị kết quả/lỗi Backend | **Duyệt** (không tự đặt luật) |
| QĐ7 | Một đợt, thứ tự: `SkuPicker` → giải mã xem trước → form → trang + menu → test | **Duyệt** |

## 5. File dự kiến (`admin-web/`)
Mới: `src/lib/issue-preview.ts` (giải mã chính xác, `assertSafeIds`), `src/components/stock-write/{issue-form,issue-preview-panel}.tsx`, `src/app/(app)/issues/new/page.tsx`, `tests/unit/{issue-preview.test.ts,issue-form.test.tsx}`, `e2e/zz-phase44-issues.spec.ts`, `docs/61`.

Sửa:
| File | Thay đổi |
|---|---|
| `src/components/stock-write/sku-picker.tsx` | Thêm `includeInactive` (QĐ2) |
| `src/components/shell/nav.ts` | Bỏ `batch` của "Xuất kho" (**giữ** "Hủy hàng" `batch: "4.4"`) |
| `tests/unit/shell.test.tsx` | Chỉ thêm "Xuất kho" vào danh sách link; title "Chưa triển khai" vẫn đúng nhờ Hủy hàng |
| `e2e/support/backend.ts` | Chỉ thêm hàm (`issueDirect`, `deactivateSkuDirect`, `countIssues`, `readLots`) |
| `tests/unit/` test `sku-picker` hiện có | Giữ nguyên; thêm test mới cho prop |
| `docs/43`, `docs/58` (không), `PROJECT_PROGRESS.md`; `docs/36` và baseline ở commit nghiệm thu |

Không đổi `use-draft`, `draft-store`, `raw-fetch`, `api`, `inbound-form`, `stock-write` (nếu cần: báo trước).

## 6. Kế hoạch test
**Unit (ước +24):** giải mã xem trước (Long > 2^53, ID không an toàn bị chặn, thiếu hàng, ứng viên); thân gửi (không `lotId`/lý do với STAFF; có cả hai với OWNER; không `confirmLargeQuantity`, không giá); ô chọn lô chỉ hiện với OWNER/MANAGER và chỉ sau xem trước; lý do 3-200; bỏ lô xóa lý do; đổi ô → bỏ xem trước; `feasible=false` khóa Ghi sổ; hiển thị hai loại thiếu hàng; lỗi 409 lúc ghi; 403 làm mới vai trò; mất phản hồi → gửi lại đúng byte; replay; hạ quyền (3.3); bấm đúp; SKU vô hiệu hiện trong ô chọn của Xuất, không hiện ở Nhập; nháp `issue` độc lập với `receipt`/`opening`.

**E2E Backend và PostgreSQL thật (ước +10):**
1. **Phân bổ khớp Backend**: SKU có 2 lô khác hạn; xuất vượt lô sớm hạn: bản xem trước và phiếu đã ghi cùng thứ tự lô, cùng `baseQty` từng chữ số (gồm số 18 chữ số).
2. Quy đổi đơn vị (hộp → ml) đúng như Backend, không nhân ở web.
3. **STAFF**: xuất được; không có ô chỉ định lô; gọi thẳng API có `lotId` → 403 (qua web và Backend).
4. **Thiếu tồn không ghi**: xem trước báo thiếu, nút khóa; ép ghi qua API khi tồn đã đổi → 409, số phiếu và tồn không đổi.
5. `INSUFFICIENT_STOCK_AT_TIME`: ghi lùi giờ khi lô nhận thêm hàng sau thời điểm đó.
6. **Gửi lại sau khi đã ghi** (mất phản hồi, tải lại): đúng một phiếu, cùng ID; replay hiển thị "đã ghi trước đó".
7. Ghi đè FEFO bởi MANAGER: chọn lô từ ứng viên + lý do, phiếu có lô đúng và lý do; lô hết hạn không có trong ứng viên và bị Backend từ chối nếu ép.
8. SKU vô hiệu còn tồn xuất được.
9. **Tranh chấp**: hai phiên cùng xuất hết lô cuối: một phiếu thành công, một 409; tồn không âm.
10. Hạ quyền khi chưa rõ có `lotId`, bàn phím và bấm đúp.
Ước lượng baseline sau đợt: khoảng 580 unit / 135 E2E (số thật chốt ở nghiệm thu).

## 7. Tiêu chí nghiệm thu (docs/54 mục 7)
- [ ] Phân bổ xem trước khớp phiếu đã ghi, quy đổi từ Backend.
- [ ] STAFF không chọn được lô (UI và API).
- [ ] Thiếu tồn không ghi gì.
- [ ] Gửi lại sau khi đã ghi trả đúng phiếu cũ.
- [ ] Test cũ giữ nguyên, FAIL 0, SKIP 0, baseline không thấp hơn 556/125.
- [ ] `Test-Web.ps1` PASS, exit 0, đúng commit, `commitDirty = False`; chủ dự án xác nhận mới COMPLETED.
Quy trình B + C + D như 4.4c; không chờ CI; không ghi CI PASS khi chưa có bằng chứng.

## 8. Rủi ro và giới hạn
- Xem trước chỉ tham khảo: giữa xem trước và ghi sổ tồn có thể đổi; web hiện lỗi 409 chứ không tự thử lại.
- Phân bổ FEFO theo ngày ở Backend (múi giờ Asia/Ho_Chi_Minh): E2E hạn dùng tạo theo giờ Việt Nam; chạy sát nửa đêm có thể lệch một ngày.
- Chọn lô cần xem trước trước: với STAFF luôn FEFO tự động.
- Claude không build được Backend: E2E thật là NOT RUN khi bàn giao.
