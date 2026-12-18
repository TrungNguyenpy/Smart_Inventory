# Smart Inventory — 58. Kế hoạch Phase 4.4c: Tồn đầu kỳ (Opening)

Ngày 18/12/2026. Trạng thái: **ĐÃ DUYỆT 18/12/2026** (QĐ1-QĐ5 mặc định, kèm yêu cầu bổ sung ghi ở `docs/59` mục 2); **COMPLETED local 18/12/2026** (commit `fe25bdd`, báo cáo `20261218-192211-7f5f`): xem `docs/59`. Nền: `main` tại `0936d55`; baseline 540 unit / 115 E2E, Backend 859.
Kế thừa `docs/54` (Q1-Q10, nhất là Q6), `docs/56`, `docs/57`. Không đổi nghiệp vụ, Backend, API, allowlist, dependency, CI.

## 1. Phạm vi
| Làm | Không làm |
|---|---|
| Trang `/openings/new`, bật menu "Tồn đầu" (OWNER, MANAGER) | Import CSV tồn đầu (4.7) |
| Chứng minh Q6: dùng `POST /api/receipts/preview` cho tồn đầu | Xuất, Hủy (4.4d-e) |
| Dùng lại toàn bộ cơ chế 4.4b: `requestId`, chưa rõ kết quả, gỡ giá khi hạ quyền, chốt ID | `expectedOrderId` (4.6), xác nhận số lượng lớn (chỉ RECEIPT) |
| Cảnh báo mềm khi SKU đã có phiếu tồn đầu | Sửa Backend, migration, allowlist |

## 2. Đối chiếu Backend (đọc mã `0936d55`)
| Điểm | Kết quả |
|---|---|
| Quyền | `/api/openings` chỉ OWNER, MANAGER (`SecurityConfig`), đọc lại vai trò sau khi chờ khóa (`InboundService`), DB `post_document` kiểm lần nữa: 403 `PERMISSION_DENIED` |
| Thân request | Giống Nhập kho: `requestId`, `occurredAt?`, `note?`, `lines[]`. `expectedOrderId` bị từ chối (422). `confirmLargeQuantity` bị bỏ qua |
| Số lượng lớn | **Chỉ RECEIPT** (`type == RECEIPT`): tồn đầu không bao giờ trả `CONFIRMATION_REQUIRED` |
| Lô | Không gửi `lotCode`: mã `O<docId>-<n>`; lô có sẵn thì hạn phải khớp, giá phải bằng giá lô (`LOT_CONFLICT`); `LotPolicy` dùng chung |
| Thời gian | Cùng `post_document`: không tương lai, ≤ 48 giờ, > 5 phút cần MANAGER+, không trước mốc kiểm kê đã duyệt |
| Số lần | D7 (`docs/04`): **không giới hạn** số phiếu tồn đầu cho một SKU. `OPENING_EXISTS` chỉ có ở import CSV |
| Idempotency | Cùng cơ chế RECEIPT: khóa theo `requestId`, hash gồm loại phiếu và người gửi |

### 2.1 Q6: preview của Nhập kho có tương thích tồn đầu không?
Kết luận từ mã (chưa chạy với Backend thật; E2E ở mục 8 sẽ chứng minh):
- `parsePreview` luôn tạo lệnh RECEIPT, không nhận `lotCode`, `unitCost`, `expectedOrderId`; `support.resolve` **không phân biệt loại phiếu** (không có nhánh `OPENING` trong `InboundSupport`). Kiểm SKU, đơn vị, hạn dùng, số lẻ đơn vị gốc, lô hết hạn: giống hệt lần ghi tồn đầu.
- Khác biệt duy nhất: `requiresConfirmation` và `largeQuantities` (tính từ lịch sử RECEIPT). Với tồn đầu chúng **không áp dụng**, nên web **không hiển thị và không đòi xác nhận**; không phải bỏ qua lỗi Backend vì Backend không đưa lỗi nào ở đây.
- Preview không kiểm quyền OWNER/MANAGER, giờ ghi lùi, xung đột lô: các lỗi này chỉ hiện khi ghi (giống 4.4b), hiển thị đúng dòng.
- Hạn chế phải ghi rõ trên giao diện: "Xem trước chỉ để tham khảo".
Nếu E2E cho thấy không tương thích, dừng và xin duyệt phương án khác (không tự nhân hệ số ở web).

## 3. Luồng và giao diện
Giống `/receipts/new` (docs/56 mục 3-4) với khác biệt:
| | Nhập kho | Tồn đầu |
|---|---|---|
| Ai thấy | mọi vai trò | OWNER, MANAGER (STAFF: "Không có quyền truy cập", không gửi request nào) |
| Giá nhập, thời điểm | chỉ OWNER/MANAGER | luôn có (người dùng đều là OWNER/MANAGER) |
| Xác nhận số lượng lớn | có | **không** |
| Nháp | khóa `receipt` | khóa `opening` (độc lập) |
| Lời nhắc | | "Tồn đầu cộng thêm vào tồn hiện có, không thay thế" |

### 3.1 Cảnh báo SKU đã có tồn đầu (QĐ3)
Khi chọn SKU, đọc `GET /api/documents?type=OPENING&skuId=…&size=1`; có thì hiện dưới dòng: "SKU này đã có phiếu tồn đầu #id (dd/MM/yyyy). Phiếu mới sẽ cộng thêm." Không chặn. Không đọc được thì không hiện gì (không đoán).

### 3.2 Bị hạ quyền khi chưa rõ kết quả (QĐ4)
Trang tồn đầu của STAFF không dựng form, nhưng nháp `opening` còn trong `sessionStorage`. Để không để lại giá và không mất mã đối soát: trang từ chối quyền vẫn **gỡ giá** khỏi nháp (cùng hàm của 4.4b), hiện mã yêu cầu và lời nhắc báo quản lý, không có nút gửi lại hay bỏ.

### 3.3 Giới hạn nghiệp vụ cần biết (không đổi)
Phiếu tồn đầu cũng chỉ ghi lùi tối đa 48 giờ: không nhập được tồn đầu kỳ của ngày cũ hơn. Đây là luật Backend và BA, ghi lại để người dùng không ngạc nhiên; web hiện gợi ý ở ô thời điểm.

## 4. Quyết định cần duyệt
| # | Câu hỏi | Mặc định đề xuất |
|---|---|---|
| QĐ1 | Sửa mã đã nghiệm thu: tách phần chung của `receipt-form.tsx` (480 dòng) thành `inbound-form.tsx` nhận cấu hình loại phiếu (RECEIPT/OPENING), `receipt-form.tsx` thành lớp mỏng. Chỉ di chuyển, không đổi hành vi; mọi test 4.4b giữ nguyên | **Duyệt**. Thay thế: sao chép ra `opening-form.tsx` (trùng ~450 dòng, hai bản dễ lệch) |
| QĐ2 | Q6: dùng receipt preview, ẩn phần số lượng lớn | **Duyệt**, có điều kiện E2E chứng minh (mục 2.1) |
| QĐ3 | Cảnh báo mềm SKU đã có tồn đầu (mục 3.1) | **Có** |
| QĐ4 | STAFF bị hạ quyền khi chưa rõ: gỡ giá, giữ mã, không gửi lại, không bỏ (mục 3.2) | **Duyệt** |
| QĐ5 | Một đợt, thứ tự: tách `inbound-form` → trang Tồn đầu → cảnh báo → test | **Duyệt** |

## 5. File dự kiến (`admin-web/`)
Mới: `src/components/stock-write/{inbound-form,opening-form}.tsx`, `src/app/(app)/openings/new/page.tsx`, `tests/unit/opening-form.test.tsx`, `e2e/zz-phase44-openings.spec.ts`.

Sửa:
| File | Thay đổi |
|---|---|
| `src/components/stock-write/receipt-form.tsx` | Thành lớp mỏng; giữ nguyên các export mà test đang dùng (`checkReceiptLine`, `receiptPayload`, `previewPayload`, `receiptBody`, `bodyHasPrice`, `emptyReceipt`) |
| `src/components/shell/nav.ts` | Bỏ `batch` của "Tồn đầu" |
| `tests/unit/shell.test.tsx` | Chỉ thêm "Tồn đầu" vào danh sách link của OWNER (Q9); giữ mọi kiểm tra cũ |
| `e2e/support/backend.ts` | Chỉ thêm hàm |
| `docs/43`, `docs/57` (sửa dòng trạng thái đầu file đã lỗi thời), `docs/59`, `PROJECT_PROGRESS.md`; baseline và `docs/36` ở commit nghiệm thu |

Không đổi `use-draft`, `draft-store`, `raw-fetch`, `api`. Nếu cần file khác: báo trước.

## 6. Kế hoạch test
**Unit (ước +20):** gate vai trò (STAFF không request, không form); thân tồn đầu (không `confirmLargeQuantity`, không `expectedOrderId`, giá 12+6); ẩn khối số lượng lớn kể cả khi preview trả `requiresConfirmation: true`; cảnh báo đã có tồn đầu (có, không, lỗi đọc); nháp `opening` độc lập với `receipt`; gỡ giá khi STAFF (trang từ chối quyền); chưa rõ kết quả, gửi lại đúng byte; bấm đúp; lỗi theo dòng; lỗi 403 làm mới vai trò. Toàn bộ test `receipt-form` hiện có chạy lại sau khi tách.

**E2E Backend và PostgreSQL thật (ước +8):**
1. 18 chữ số qua giao diện: phiếu loại `OPENING`, lô `O<id>-1`, chứng từ, lô, sổ cái đúng từng chữ số (Q1).
2. **Q6**: SKU đã có ≥ 3 phiếu nhập lớn; preview trả `requiresConfirmation` nhưng giao diện không đòi xác nhận và ghi sổ thành công, request không chứa `confirmLargeQuantity`.
3. STAFF: menu không có, vào URL thấy "Không có quyền truy cập", không có request tới `/api/openings*`.
4. Cảnh báo SKU đã có tồn đầu, vẫn ghi được.
5. Mất phản hồi sau khi đã ghi, tải lại, gửi lại: đúng 1 phiếu.
6. MANAGER bị hạ thành STAFF khi chưa rõ: giá bị gỡ khỏi `sessionStorage`, mã yêu cầu còn, không gửi lại; khôi phục quyền: vẫn không gửi lại, bỏ được.
7. Lỗi đúng dòng: lô đã có khác hạn hoặc giá; hạn đã qua; ghi lùi > 48 giờ.
8. Bàn phím, tablet dọc, bấm đúp một phiếu.
Ước lượng baseline sau đợt: khoảng 560 unit / 123 E2E; số chính xác chốt ở nghiệm thu.

## 7. Tiêu chí nghiệm thu
- [ ] STAFF bị chặn ở menu, URL, API (đã có test API 4.3; thêm UI).
- [ ] Quy đổi lấy từ Backend, không nhân ở web; Q6 được E2E chứng minh.
- [ ] Gửi trùng, mất phản hồi, tải lại: đúng 1 phiếu; thân gửi lại giống từng byte.
- [ ] Hạ quyền: giá không còn trong `sessionStorage`.
- [ ] Không có xác nhận số lượng lớn cho tồn đầu.
- [ ] Test `receipt-form` và mọi test cũ giữ nguyên, FAIL 0, SKIP 0; baseline không thấp hơn 540/115.
- [ ] `Test-Web.ps1` PASS, exit 0, đúng commit, `commitDirty = False`; chủ dự án xác nhận. COMPLETED chỉ sau đó.

Quy trình: B (`-Spec` khi phát triển) + C (không chờ CI) + D (commit nghiệm thu chỉ có tài liệu + baseline), push một lần.

## 8. Rủi ro và giới hạn
- Tách `inbound-form` động vào mã đã nghiệm thu; giảm rủi ro bằng cách giữ nguyên test và export.
- Chồng chéo tồn đầu: Backend cho phép; web chỉ cảnh báo.
- Không ghi lùi quá 48 giờ nên tồn đầu của kỳ cũ phải nhập qua đường khác (ngoài phạm vi).
- Không đảo được trên web đến 4.5: tồn đầu nhập nhầm cần quản lý xử lý ở 4.5.
- Claude không build được Backend: E2E thật là NOT RUN khi bàn giao.
