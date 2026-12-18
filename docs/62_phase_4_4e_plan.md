# Smart Inventory — 62. Kế hoạch Phase 4.4e: Hủy hàng (Waste)

Ngày 18/12/2026. Trạng thái: **QĐ1–QĐ9 đã duyệt (mặc định); đã triển khai, COMPLETED local 18/12/2026** (xem `docs/63`). Điều chỉnh khi triển khai theo yêu cầu của chủ dự án: mục 3.3 (không tự bỏ thời điểm khi hạ quyền). Nền: `main` tại `52a3f49` (đã `git fetch`, khớp với bản chủ dự án đã push); baseline 582 unit / 135 E2E, Backend 859.
Kế thừa `docs/54` (mục 2.2, 5, 6, 7), `docs/56`, `docs/60`, `docs/61`. Không đổi nghiệp vụ, Backend, API, allowlist (đã có `POST /api/wastes` và `/api/wastes/preview`; `GET /api/inventory/lots` đã có), dependency, CI.

## 1. Phạm vi
| Làm | Không làm |
|---|---|
| Trang `/wastes/new`, bật menu "Hủy hàng" (mọi vai trò) | Kiểm kê, đảo phiếu (4.5), import (4.7) |
| Chọn **đích danh lô** cho từng dòng từ `GET /api/inventory/lots` (kể cả lô hết hạn) | Tự tính tồn, quy đổi, FEFO ở web |
| Lý do hủy bắt buộc (3-200) ở mức phiếu | Giá, ghi đè FEFO, chọn lô tự động |
| Xem trước `POST /api/wastes/preview`; khung "Chưa rõ kết quả", gửi lại nguyên văn, chống ghi trùng (như 4.4b/4.4d) | Sửa Backend, migration |

## 2. Đối chiếu Backend (đọc `WasteModel/Service/Controller/Payload.kt`, `OutboundSupport.plan`, `post_document` V2)
| Điểm | Kết quả |
|---|---|
| Request ghi | `requestId`, `occurredAt?`, **`reason` (bắt buộc, 3-200, đã trim)**, `lines[]` 1-200 gồm `skuId, unitId, enteredQty, lotId`. **Mọi dòng bắt buộc `lotId`** (thiếu: 422 `lines[i].lotId`). Không có `note` |
| `fefoOverrideReason` | Có gửi thì 422 (web không bao giờ gửi) |
| Preview | `occurredAt?`, `lines[]` (như trên); **không** `requestId`, **không** `reason`. Trả `WastePreview {occurredAt, feasible, lines[IssuePreviewLine], shortages[ShortageItem], lots[CandidateView], note}`. Khác xuất: trường tên **`lots`** (các lô được nêu trong request), `fefoRank` luôn null, `fefoOverride` luôn false |
| Quyền | Mọi vai trò hủy được, không có quyền ghi đè |
| Lô hết hạn | **Hủy được** (`allowExpiredLots = true`); DB chỉ chặn hết hạn với phiếu không phải WASTE |
| SKU vô hiệu | Vẫn hủy được nếu còn tồn (plan không kiểm `is_active`) |
| Thiếu hàng | Preview: `feasible=false` + `shortages[]`. Ghi: 409 `INSUFFICIENT_STOCK`/`INSUFFICIENT_STOCK_AT_TIME` + `items[]`, không ghi gì. Ghi sổ tính lại tồn lịch sử sau khi giữ khóa |
| Thời gian | Cùng `post_document` (V2): không tương lai, ≤ 48 giờ, > 5 phút cần OWNER/MANAGER; `occurredAt` ảnh hưởng `availableAtTime` |
| Giá, xác nhận số lượng lớn | Không có |
| Idempotency | Khóa `requestId`; hash gồm loại `WASTE`, `occurredAt`, **`reason`**, mọi dòng theo thứ tự (gồm `lotId`). Actor không nằm trong hash nhưng replay kiểm actor. Replay: 200 + `Idempotent-Replayed: true` |
| Số | `baseQty`, `requested`, `availableAtTime`, `availableNow`, `currentQty`, `quantity` của lô, ID lô là `Long` (có thể > 2^53): giải mã chính xác (4.4a) |
| `GET /api/inventory/lots` | Lọc `skuId`, `status`, `hasStock` (mặc định **true**), `size` ≤ 100. Trả `LotItem {lotId, lotCode, skuId, expiryDate, daysLeft, expiryStatus, quantity, unitCost (null với STAFF)}` |

## 3. Luồng và giao diện
Khung như `/issues/new`: bảng dòng, **Xem trước**, **Ghi sổ** (hộp xác nhận), khung "Chưa rõ kết quả". Khác biệt:
| | Xuất kho | Hủy hàng |
|---|---|---|
| Cột riêng | Chỉ định lô (tùy chọn, OWNER/MANAGER) | **Lô (bắt buộc)** chọn từ danh sách lô của SKU |
| Cấp phiếu | ghi chú | **Lý do hủy** (bắt buộc 3-200) |
| Bản xem trước | phân bổ FEFO, ứng viên | **lô đã chọn** (hạn, số lượng, quy đổi), thiếu hàng, tồn của lô |
| Ghi sổ khi | xem trước hiện hành và `feasible` | như vậy **và** đã có lý do hợp lệ |
| SKU chọn | gồm SKU vô hiệu | gồm SKU vô hiệu |
| STAFF | không chỉ định lô, không thời điểm | **dùng đầy đủ** (lô, lý do); chỉ ẩn thời điểm nghiệp vụ |

### 3.1 Chọn lô
Chọn SKU xong, web gọi `GET /api/inventory/lots?skuId=<id>&size=100` và đọc hết các trang (`hasStock` mặc định true: chỉ lô còn tồn). Mỗi lô hiện: mã lô, hạn (`Hết hạn` / `Sắp hết hạn` theo `expiryStatus` của Backend), tồn hiện tại (số chính xác). Lô hết hạn **chọn được**, chỉ gắn nhãn. Danh sách chỉ để chọn: Backend vẫn kiểm tồn khi xem trước/ghi sổ.
- Đổi SKU của dòng thì bỏ lô đã chọn (lô thuộc SKU).
- Lô không còn trong danh sách sau khi tải lại (đã hết tồn): giữ lô trong nháp, Backend sẽ báo 409/422; không tự bỏ.
- SKU không có lô còn tồn: hiện "SKU này không còn lô nào có tồn", không xem trước được.

### 3.2 Xem trước, ghi sổ, thiếu hàng
Chữ ký xem trước = thân preview (thời điểm + dòng gồm SKU, đơn vị, số lượng, **lô**). Đổi bất kỳ ô nào trong đó thì bỏ kết quả cũ. **Lý do không nằm trong preview** nên sửa lý do không bỏ xem trước. Thiếu hàng: khóa Ghi sổ, hiện danh sách thiếu (như 4.4d). 409 khi ghi: giữ nháp và `requestId`, bắt xem trước lại.

### 3.3 Hạ quyền khi đang có nháp
Hủy không có đặc quyền theo vai trò ngoài thời điểm lùi > 5 phút. Quy tắc (so với 4.4d, đơn giản hơn):
- Nháp **chưa gửi** có `occurredAt`: **web không tự sửa** (điều chỉnh theo yêu cầu 20:27: không tự sửa thời điểm khi hạ quyền); STAFF vẫn thấy ô thời điểm khi nháp đã có giá trị, kèm lời nhắc chỉ được lùi 5 phút, và tự xóa nếu muốn. Bản kế hoạch đầu định "tự bỏ thời điểm" đã bị thay thế.
- Lần gửi **chưa rõ**: gửi lại nguyên văn kể cả khi có `occurredAt`; nếu Backend từ chối (403) thì vẫn là chưa rõ, hướng dẫn kiểm Chứng từ (docs/54 mục 5.3).
- Bỏ yêu cầu chưa rõ: chỉ OWNER/MANAGER (như 4.4b/4.4d).

## 4. Quyết định cần duyệt
| # | Câu hỏi | Mặc định đề xuất |
|---|---|---|
| QĐ1 | `waste-form.tsx` riêng, dùng lại `LineTable`, `SkuPicker`, `UnresolvedPanel`, `useDocumentSubmit`, `useDraft`, `IssuePreviewPanel`/`ShortageList` nếu dùng được; **không sửa `issue-form.tsx`** (đã nghiệm thu), chấp nhận lặp một phần | **Duyệt** |
| QĐ2 | Nguồn lô: `GET /api/inventory/lots?skuId&size=100`, đọc hết trang, chỉ lô còn tồn (`hasStock` mặc định); không cho nhập mã lô tay | **Duyệt** (đúng docs/54 mục 6) |
| QĐ3 | Lô hết hạn: chọn được, gắn nhãn, không cảnh báo chặn | **Duyệt** |
| QĐ4 | Lý do hủy: ô bắt buộc cấp phiếu 3-200 ký tự; kiểm hình thức ở web, không nằm trong chữ ký xem trước | **Duyệt** |
| QĐ5 | Khóa Ghi sổ khi `feasible=false`; vẫn cho xem trước lại | **Khóa** |
| QĐ6 | Quy tắc hạ quyền mục 3.3 | **Duyệt** |
| QĐ7 | Hai dòng cùng lô: web không chặn, hiển thị kết quả/lỗi Backend (Backend tính tồn theo tổng) | **Duyệt** (không tự đặt luật) |
| QĐ8 | Sau ghi sổ thành công: làm mới cache `["inventory"]` và danh sách lô (tồn đổi) | **Duyệt** |
| QĐ9 | Một đợt; thứ tự: giải mã xem trước hủy → hook đọc lô → form → trang + menu → test | **Duyệt** |

## 5. File dự kiến (`admin-web/`)
Mới: `src/lib/waste-preview.ts` (giải mã chính xác, trường `lots`), `src/lib/sku-lots.ts` (đọc hết các trang lô của SKU), `src/components/stock-write/{waste-form,waste-preview-panel}.tsx`, `src/app/(app)/wastes/new/page.tsx`, `tests/unit/{waste-preview.test.ts,sku-lots.test.ts,waste-form.test.tsx}`, `e2e/zz-phase44-wastes.spec.ts`, `docs/62`, `docs/63`.

Sửa:
| File | Thay đổi |
|---|---|
| `src/components/shell/nav.ts` | Bỏ `batch` của "Hủy hàng" |
| `tests/unit/shell.test.tsx` | Chỉ thêm "Hủy hàng" vào danh sách link của OWNER; kiểm các mục còn "Chưa triển khai" khi viết mã |
| `e2e/support/backend.ts` | Chỉ thêm hàm (`wasteDirect`, `countWastes`, `receiveExpiredLot`) |
| `docs/43`, `PROJECT_PROGRESS.md`; `docs/36` và baseline ở commit nghiệm thu |

Không đổi `use-draft`, `draft-store`, `raw-fetch`, `api`, `inbound-form`, `issue-form`, `sku-picker`, `stock-write` (nếu cần: báo trước).

## 6. Kế hoạch test
**Unit (ước +22):** giải mã xem trước hủy (Long > 2^53, ID không an toàn bị chặn, `lots`, thiếu hàng); đọc nhiều trang lô (gộp đủ, giữ số chính xác, dừng đúng); thân gửi (mọi dòng có `lotId`, có `reason` đã trim, không `fefoOverrideReason`, không `note`, không giá/`confirmLargeQuantity`; STAFF không có `occurredAt`); thiếu lô/lý do bị chặn ở web; đổi SKU/đơn vị/số lượng/lô/thời điểm bỏ xem trước, đổi lý do thì không; lô hết hạn chọn được; 409 giữ nháp và `requestId`; bấm đúp, mất phản hồi rồi tải lại gửi đúng thân cũ; hạ quyền; 403 hiển thị.

**E2E Backend và PostgreSQL thật (ước +9):**
1. Chọn lô từ danh sách của Backend; xem trước và phiếu đã ghi cùng lô, `baseQty` từng chữ số (số 18 chữ số, qua đơn vị hộp); tồn lô giảm đúng.
2. **Lô hết hạn hủy được** (tạo bằng nhập lùi giờ: `occurredAt` cách 47 giờ, hạn = ngày của thời điểm đó, nên hợp lệ lúc nhập và đã hết hạn hôm nay); cùng lô đó xuất bị Backend 422 `LOT_EXPIRED` (đối chứng).
3. **Thiếu lý do/lô bị chặn**: web không cho ghi; gọi thẳng API thiếu `lotId` hoặc `reason` → 422, không có phiếu.
4. STAFF hủy được (lô + lý do), không có ô thời điểm.
5. Thiếu tồn không ghi; tồn đổi sau xem trước → 409, giữ nháp, xem lại.
6. `INSUFFICIENT_STOCK_AT_TIME` bằng ghi lùi giờ.
7. **Gửi lại sau khi đã ghi** (mất phản hồi, tải lại): đúng một phiếu, cùng ID.
8. SKU vô hiệu còn tồn hủy được; hai phiên cùng hủy hết lô cuối: một thành công, một 409; tồn không âm.
9. Hạ quyền khi có nháp có thời điểm, bàn phím, bấm đúp, tablet 768 px (bấm menu trước khi thu nhỏ, bài học 4.4d).
Ước lượng baseline sau đợt: khoảng 604 unit / 144 E2E (số thật chốt ở nghiệm thu).

## 7. Tiêu chí nghiệm thu (docs/54 mục 7)
- [ ] Lô hết hạn hủy được.
- [ ] Thiếu lý do hoặc lô bị chặn (web và API).
- [ ] Gửi lại sau khi đã ghi trả đúng phiếu cũ, một phiếu.
- [ ] Thiếu tồn không ghi gì.
- [ ] Test cũ giữ nguyên, FAIL 0, SKIP 0, baseline không thấp hơn 582/135.
- [ ] `Test-Web.ps1` PASS, exit 0, đúng commit, `commitDirty = False`; chủ dự án xác nhận mới COMPLETED.
Quy trình B + C + D như 4.4d; không chờ CI; không ghi CI PASS khi chưa có bằng chứng. Gói bàn giao `phase44e.zip`.

## 8. Rủi ro và giới hạn
- Danh sách lô chỉ để chọn, có thể cũ khi ghi; Backend kiểm lại (409).
- SKU có hơn 100 lô còn tồn phải đọc nhiều trang; E2E chỉ kiểm cơ chế nhiều trang ở unit.
- Lô hết hạn trong E2E phụ thuộc ngày giờ Việt Nam (nhập lùi 47 giờ); chạy sát nửa đêm có thể lệch một ngày.
- Các lỗi 4.4d xảy ra ở **spec** (số nhập vượt 12 chữ số nguyên, `bodies[0]` lẫn request thử quyền, menu thu gọn ở 768 px, assertion tổng thay vì từng lô): kế hoạch này tránh sẵn các lỗi đó, nhưng spec 4.4e vẫn **NOT RUN** ở máy Claude (không build được Backend).
- Chưa có cách tạo lô hết hạn qua Backend ngoài nhập lùi giờ; nếu Backend thay đổi luật nhập lùi, test 2 phải sửa.
