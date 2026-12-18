# Smart Inventory — 54. Kế hoạch Phase 4.4: Nghiệp vụ ghi kho

Ngày lập: 17/12/2026. Trạng thái: **ĐÃ DUYỆT 17/12/2026** (Q1-Q10 kèm điều chỉnh ở mục 3.1). 4.4a **COMPLETED local** 17/12/2026 (`docs/55`); 4.4b-4.4f chưa viết mã.

Nền đã đối chiếu: `main` tại `85fa300`; từ commit nghiệm thu `25b6eaa` đến đó chỉ đổi `PROJECT_PROGRESS.md` và `docs/36, 42, 51, 52, 53`. Đối chiếu bằng cách đọc mã và tài liệu.

## 1. Phạm vi

| Nghiệp vụ | Trang | API | Vai trò |
|---|---|---|---|
| Nhập kho | `/receipts/new` | `POST /api/receipts/preview`, `POST /api/receipts` | mọi vai trò |
| Tồn đầu kỳ | `/openings/new` | `POST /api/openings` (xem trước: Q6) | OWNER, MANAGER |
| Xuất kho | `/issues/new` | `POST /api/issues/preview`, `POST /api/issues` | mọi vai trò; chỉ định lô: OWNER, MANAGER |
| Hủy hàng, hao hụt | `/wastes/new` | `POST /api/wastes/preview`, `POST /api/wastes` | mọi vai trò |
| Xử lý O4 | tồn kho, lô, sổ cái, chứng từ, cảnh báo | các GET hiện có | như 4.2 |

Ngoài phạm vi: kiểm kê, đảo phiếu, hủy phiếu nháp (4.5); đơn đã đặt, gợi ý nhập (4.6); import CSV (4.7). Không sửa Backend, schema, API, dependency, allowlist, proxy, workflow.

## 2. Đối chiếu nghiệp vụ, API, validation

### 2.1 Chung cho phiếu
- `requestId` UUID bắt buộc khi ghi; 201 là mới, 200 + `Idempotent-Replayed: true` là gửi lại. Preview không có `requestId`, không ghi.
- 1-200 dòng. Một phiếu ghi trọn hoặc không ghi gì.
- `enteredQty` > 0, tối đa 12 chữ số phần nguyên và 6 chữ số thập phân (`QuantityMath`). Quy đổi ra số lẻ đơn vị gốc: từ chối.
- `occurredAt`: không ở tương lai, không quá 48 giờ; cũ hơn 5 phút cần OWNER/MANAGER (BA 3.7).
- Lỗi theo dòng: `errors[].field` dạng `lines[0].enteredQty`.

### 2.2 Riêng từng loại
| Loại | Trường dòng | Quy tắc chính | Lỗi riêng |
|---|---|---|---|
| Nhập | `skuId, unitId, enteredQty, lotCode?, expiryDate?, unitCost?, expectedOrderId?`; phiếu có `note?` (≤ 500) | SKU đang hoạt động; hạn bắt buộc nếu SKU theo dõi hạn, cấm nếu không; `unitCost` ≥ 0; `lotCode` ≤ 50, bỏ trống thì server sinh; số lượng lớn cần xác nhận | `CONFIRMATION_REQUIRED`, `LOT_CONFLICT`, `LOT_EXPIRED`, `SKU_INACTIVE`, `UNIT_COST_NOT_ALLOWED` |
| Tồn đầu | như Nhập, không `expectedOrderId` | như Nhập, không có xác nhận số lượng lớn | như trên; 403 với STAFF |
| Xuất | `skuId, unitId, enteredQty, lotId?, fefoOverrideReason?`; `note?` | Không chọn lô thì Backend phân bổ FEFO; chọn lô bắt buộc lý do 3-200; SKU vô hiệu còn tồn vẫn xuất được | `INSUFFICIENT_STOCK`, `INSUFFICIENT_STOCK_AT_TIME`, `LOT_EXPIRED`, 403 |
| Hủy | `skuId, unitId, enteredQty, lotId`; phiếu có `reason` (3-200) | Mọi dòng phải chọn lô; lô hết hạn hủy được; cấm `fefoOverrideReason` | `INSUFFICIENT_STOCK`, `INSUFFICIENT_STOCK_AT_TIME` |

### 2.3 Phía web
- Chỉ kiểm tra hình thức (bắt buộc, dạng số, độ dài). Hạn dùng, tồn, FEFO, quy đổi, ngưỡng số lượng lớn: hiển thị kết quả của Backend.
- Ẩn menu/trang theo vai trò chỉ để tiện dùng; Backend quyết định.
- Trình tự: nhập → **Xem trước** → xác nhận → **Ghi sổ**. Sửa bất kỳ ô nào thì bản xem trước cũ bị bỏ. Ghi sổ cần bản xem trước hiện hành (riêng gửi lại ở mục 5 thì không).
- Ghi xong: chuyển tới `/documents/{id}`, làm mới cache tồn kho, chứng từ, cảnh báo.

## 3. Quyết định đã duyệt

| # | Câu hỏi | Khuyến nghị mặc định | Phương án khác / đánh đổi |
|---|---|---|---|
| Q1 | Gửi số lượng và giá thế nào để không mất chính xác? | Ghi **nguyên văn chữ số thành JSON number** (bộ serialize riêng), đúng kiểu hợp đồng API, không sửa Backend | Gửi dạng chuỗi (`docs/30` mục "4.4 trở đi" từng ghi): dựa vào Jackson tự ép kiểu, không có trong `docs/28` |
| Q2 | ID 64 bit? | Giữ `number`; khi đọc, ID vượt 2^53 thì **báo lỗi và chặn**, không làm tròn âm thầm; có test | Đổi mọi ID sang chuỗi: sửa rộng cả 4.1-4.3 |
| Q3 | Giới hạn nhập số ở phiếu? | Đúng như Backend: 12 chữ số nguyên + 6 thập phân; dấu phẩy thập phân; không dấu ngăn nghìn, dấu âm, số mũ. Khác form danh mục (15 chữ số): tổng có thể tới 18 chữ số, an toàn nhờ Q1 | Giữ tổng 15 chữ số: chặn một số giá trị Backend nhận |
| Q4 | STAFF có nhập giá không? | **Ẩn ô giá nhập** với STAFF (BA: STAFF không xem giá) | Cho nhập với lô mới (Backend cho phép) |
| Q5 | Thời điểm nghiệp vụ? | Mặc định không gửi `occurredAt` (giờ server). OWNER/MANAGER có ô tùy chọn, hiểu theo giờ Việt Nam. STAFF không có ô | STAFF có ô trong 5 phút: ít giá trị |
| Q6 | Tồn đầu không có API xem trước | Dùng `POST /api/receipts/preview` để lấy quy đổi của Backend; bỏ qua phần số lượng lớn | Tự nhân hệ số ở web (`docs/29` mục 8): trái yêu cầu không tính lại nghiệp vụ |
| Q7 | Gắn dòng nhập với đơn đã đặt (`expectedOrderId`)? | **Hoãn sang 4.6**, ghi nhận giới hạn: phiếu nhập từ web chưa giảm lượng đang đặt | Làm ngay ở 4.4b: thêm ô chọn đơn |
| Q8 | Chưa rõ kết quả thì làm gì? | Khóa form; cho **Gửi lại đúng nội dung, cùng `requestId`** (an toàn nhờ idempotency). Lối thoát: mở Chứng từ, xác nhận đã kiểm tra, rồi tạo yêu cầu mới | Bắt buộc kiểm tra Chứng từ trước: không có API tra theo `requestId` |
| Q9 | Được sửa mã/test đã nghiệm thu? | Đồng ý các thay đổi ở mục 8.2; trong đó `shell.test.tsx` phải đổi kỳ vọng vì menu 4.4 thành link (đổi kỳ vọng, không bỏ kiểm tra) | Không đồng ý thì không bật được menu |
| Q10 | Chia đợt và allowlist (O1)? | 6 đợt a-f (mục 7); **giữ nguyên allowlist** | Gộp c vào b; thu hẹp allowlist (đợt riêng) |

### 3.1 Điều chỉnh của chủ dự án (ưu tiên hơn cột khuyến nghị)

- **Q1:** số lượng và giá gửi là JSON number nguyên văn, không qua `Number`; phải có round-trip với Backend thật; giới hạn số lượng và giá xác minh riêng theo từng API.
- **Q2:** ngưỡng là `Number.MAX_SAFE_INTEGER` = 9007199254740991; từ chối từ 2^53; kiểm chữ JSON gốc trước khi chuyển số; áp dụng cho ID chính, ID tham chiếu và ID trả về sau khi ghi.
- **Q6:** dùng receipt preview cho tồn đầu **chỉ khi chứng minh tương thích**; quy tắc riêng của RECEIPT không được chặn OPENING hợp lệ; không tự bỏ qua lỗi Backend; không tương thích thì báo và xin duyệt phương án khác.
- **Q8:** giữ nguyên payload và `requestId` của lần gửi chưa rõ; phân biệt nháp chưa gửi với payload đã gửi; hạ vai trò không được bỏ `unitCost` hay sửa bất kỳ trường nào rồi gửi lại cùng `requestId`; không tự retry, không tự cấp `requestId` mới. Test: mất phản hồi, tải lại trang, hết phiên, đổi vai trò, gửi lại sau khi Backend đã ghi. Xác minh `CONFIRMATION_REQUIRED` khớp idempotency của Backend.
- **Q9:** chỉ sửa đúng danh sách mục 8.2; `shell.test.tsx` chỉ đổi kỳ vọng theo menu mới. Phát hiện ngoài phạm vi phải báo trước.
- **Q10:** sáu đợt a-f, giữ allowlist, xong O4 trước các form ghi.

Bổ sung 17/12/2026 sau nghiệm thu 4.4a: chốt kiểm ID trong `apiFetch` (`src/lib/api.ts`, thêm vào danh sách 8.2) làm ở 4.4b trước form ghi kho; các quyết định khác ở `docs/55` mục 7.

### 3.2 Giới hạn theo từng API (đọc từ mã Backend)

| API | `enteredQty` | `unitCost` |
|---|---|---|
| `receipts`, `openings` | > 0; 12 nguyên + 6 thập phân | ≥ 0; 12 nguyên + 6 thập phân |
| `issues`, `wastes` | > 0; 12 nguyên + 6 thập phân | không có trường này |
| `receipts/preview` | như `receipts` | bị bỏ qua |

Quy đổi `enteredQty × factor` phải nguyên và vừa 64 bit. Sẽ kiểm lại bằng E2E ở đợt của từng API.

## 4. O4, số 64 bit và độ chính xác

### 4.1 Hiện trạng
| Đường đi | Mất chính xác ở đâu |
|---|---|
| GET màn 4.2 (tồn, lô, sổ cái, dòng phiếu, cảnh báo) | `apiFetch` → `response.json()` làm tròn `quantity`, `baseQty`, `qtyDelta`, `unitCost`... |
| Lỗi từ Backend | `toApiError` cũng dùng `response.json()`: `items[]` của `INSUFFICIENT_STOCK` và `CONFIRMATION_REQUIRED` bị làm tròn |
| Preview | `baseQty` = số nhập × hệ số, có thể vượt 2^53 dù số nhập nhỏ |
| Gửi | `JSON.stringify` qua `Number`: `123456789012,123456` (18 chữ số) sai |

### 4.2 Phương án
| Khâu | Cách làm |
|---|---|
| Đọc | Hàm giải mã trên `parseJsonExact`: trường số lượng/giá trả `number` khi giữ đúng từng chữ số, ngược lại trả **chuỗi nguyên vẹn** (chốt khi làm 4.4a, xem `docs/55` mục 5); ID và bộ đếm trả `number`, ID không an toàn thì ném lỗi (Q2). Áp dụng cho GET 4.2, preview và thân lỗi của phiếu |
| Trường số lượng | `quantity, expiredQty, nearExpiryQty, availableQty, minStock, qty, wasteRiskQty, unitCost, enteredQty, baseQty, qtyDelta, requested, availableAtTime, availableNow, currentQty, requestedBaseQty` |
| `factor` | Giữ cơ chế `factorText`/`unitFactorText` đã nghiệm thu |
| Hiển thị | `formatQuantity`/`formatWithUnit` (đã xử lý trên chuỗi). Dấu của `qtyDelta` xét theo ký tự `-` |
| Nhập | Ô `type="text"`, `inputMode="decimal"`; kiểm và chuẩn hóa trên chuỗi, không gọi `Number` |
| Quy đổi, preview | Không nhân ở web; hiển thị `baseQty` của preview |
| Gửi | Serialize riêng: số lượng/giá ghi nguyên văn sau khi kiểm regex; gửi bằng hàm mới trong `raw-fetch.ts` (cùng quy tắc phiên, `X-SI-User`). Không sửa hành vi `apiFetch` |

Proxy chuyển nguyên byte cả hai chiều (đã đọc `proxy-handler.ts`), giới hạn 256 KB đủ cho 200 dòng. Việc Backend nhận đúng 18 chữ số **phải được E2E chứng minh ở 4.4a** (ghi rồi đọc lại); nếu không đạt thì dừng và báo.

## 5. `requestId`, chống gửi trùng, khôi phục

### 5.1 Tái sử dụng
| Thành phần | Dùng được | Cần làm thêm |
|---|---|---|
| `exact-json.ts` | Bộ phân tích, `JsonNumber` | Giải mã theo trường, serialize nguyên văn |
| B5, `raw-fetch.ts`, `fetchDocumentExact` | Đọc văn bản gốc, xử lý phiên | GET chung và POST; đọc lỗi nguyên văn |
| Write forms (`docs/43`) | Ô là chuỗi, ánh xạ lỗi, `classifyFailure`, `splitErrors`, `ConfirmDialog`, `refreshRoleOnForbidden` | Lỗi theo dòng `lines[i].x`. Không dùng `useFormDraft` |
| `write-intent.ts` | Giữ/đổi `requestId`, `unresolved` | Không đổi |
| `use-draft.ts`, `draft-store.ts` | Nháp + `requestId` trong `sessionStorage`, chặn gửi đúp. Hiện chưa form nào dùng | Trả thêm `unresolved`: hiện mở lại trang không biết có lần gửi chưa rõ |
| `UnknownOutcome` (4.3) | Kiểu trình bày | Không dùng nguyên: kho không đọc lại được theo `requestId`, cần khung riêng |

### 5.2 Vòng đời một lần ghi
1. Một nháp cho mỗi tài khoản và loại phiếu (`receipt`, `opening`, `issue`, `waste`).
2. Trước khi gửi, lưu `requestId`, nội dung và `unresolved = true`. Nút khóa khi đang gửi.
3. Thành công (201 hoặc 200 replay): xóa nháp, mở phiếu; replay thì ghi rõ "phiếu đã được ghi trước đó".
4. 4xx: không ghi gì ở lần gửi này; cho sửa; nội dung đổi thì `requestId` mới.
5. `CONFIRMATION_REQUIRED`: hiện số lượng, ngưỡng, số lần nhập trước; người dùng đồng ý mới gửi `confirmLargeQuantity: true`, giữ `requestId`.
6. Mất mạng, 5xx, 503, 504: trạng thái **chưa rõ** (Q8). 503 tôn trọng `Retry-After`. Không tự gửi lại.
7. 401 khi đang gửi: đăng nhập lại, nội dung và `requestId` giữ nguyên.
8. `IDEMPOTENCY_CONFLICT`: không tự đổi `requestId`; yêu cầu kiểm tra Chứng từ.
9. Gửi lại bị từ chối 4xx sau lần chưa rõ: vẫn coi là chưa rõ; chỉ thoát bằng "đã kiểm tra Chứng từ".

### 5.3 Giới hạn
- Đóng tab thì mất `sessionStorage`, mất `requestId`: phải tự kiểm Chứng từ trước khi nhập lại.
- Đăng xuất chủ động xóa nháp; nếu có lần gửi chưa rõ, hộp xác nhận cảnh báo riêng.
- Trình duyệt chặn storage: cảnh báo rằng tải lại trang sẽ mất khả năng gửi lại an toàn.
- Nhân bản tab chép cả `requestId`: cùng nội dung chỉ ghi một phiếu.
- Nháp không chứa mật khẩu, token.
- Nháp **chưa gửi**: được sửa; vai trò bị hạ xuống STAFF thì ẩn và bỏ `unitCost` trước lần gửi đầu.
- Payload **đã gửi, chưa rõ**: bất biến (đúng thân request và `requestId`). Vai trò bị hạ cũng không sửa; gửi lại nguyên văn, nếu Backend từ chối thì vẫn coi là chưa rõ và hướng dẫn kiểm Chứng từ.

### 5.4 `CONFIRMATION_REQUIRED` và idempotency (đọc từ `InboundService`)
Backend khóa theo `requestId`, tra phiếu đã ghi, rồi mới kiểm nghiệp vụ; `confirmLargeQuantity` và `requestId` không nằm trong `payload_hash`. Lần bị từ chối không lưu gì, nên gửi lại cùng `requestId` với `confirmLargeQuantity: true` là hợp lệ. Sẽ chứng minh bằng E2E ở 4.4b.

## 6. Màn hình (bảng chặt, ưu tiên bàn phím)
- Bảng dòng hàng: tìm SKU theo mã/tên, đơn vị, số lượng, cột riêng theo loại; thêm/xóa dòng bằng phím.
- Nhập, tồn đầu: chỉ chọn SKU đang hoạt động. Xuất, hủy: gồm cả SKU vô hiệu còn tồn.
- Xuất: preview hiện phân bổ lô, thiếu hàng, lô ứng viên; OWNER/MANAGER chọn lô từ ứng viên kèm lý do.
- Hủy: chọn lô từ `GET /api/inventory/lots?skuId=` (đọc hết các trang), kể cả lô hết hạn.

## 7. Chia đợt, thứ tự, checklist

Thứ tự: a → b → c → d → e → f. b cần a; c, d, e cần khung phiếu của b; f sau cùng. Mỗi đợt: duyệt → mã → commit → `Test-Web.ps1` → nghiệm thu → commit tài liệu + baseline → push (cải tiến B + C).

| Đợt | Nội dung | Checklist nghiệm thu riêng |
|---|---|---|
| 4.4a Số chính xác (O4) | Giải mã, serialize, gửi nguyên văn; áp dụng màn 4.2 | [ ] Số > 2^53 hiển thị đúng từng chữ số ở tồn, lô, sổ cái, phiếu, cảnh báo [ ] ID không an toàn bị chặn [ ] E2E gửi 18 chữ số qua proxy, đọc lại đúng [ ] Test 4.2 không đổi |
| 4.4b Khung phiếu + Nhập | Trang, dòng hàng, preview, xác nhận, nháp, chưa rõ kết quả | [ ] Quy đổi từ Backend [ ] Xác nhận số lượng lớn [ ] Lỗi đúng dòng [ ] Mất phản hồi rồi gửi lại chỉ có 1 phiếu [ ] Tải lại trang giữ `requestId` [ ] STAFF không thấy giá |
| 4.4c Tồn đầu | Dùng lại khung | [ ] STAFF bị chặn ở menu, URL, API [ ] Quy đổi đúng [ ] Gửi trùng 1 phiếu |
| 4.4d Xuất | Preview FEFO, chọn lô, thiếu hàng | [ ] Phân bổ khớp Backend [ ] STAFF không chọn được lô [ ] Thiếu tồn không ghi [ ] Gửi lại sau khi đã ghi vẫn trả phiếu cũ |
| 4.4e Hủy | Chọn lô, lý do | [ ] Lô hết hạn hủy được [ ] Thiếu lý do/lô bị chặn [ ] Gửi trùng 1 phiếu |
| 4.4f Tích hợp, đóng | Ma trận quyền, cache, phiên, tablet 768 px, tài liệu | [ ] `Test-Web` và `Test-Full` PASS cùng commit triển khai [ ] `CI`, `Web CI` xanh trên commit nghiệm thu |

## 8. File dự kiến

### 8.1 Mới (trong `admin-web/`)
- `src/lib/stock-write.ts`, `src/lib/form/quantity.ts`, `src/lib/exact-decode.ts`
- `src/components/stock-write/` (dòng hàng, chọn SKU, chọn lô, preview, khung gửi, chưa rõ kết quả; form 4 loại)
- `src/app/(app)/{receipts,openings,issues,wastes}/new/page.tsx`
- `tests/unit/{exact-decode,quantity-input,receipt-form,opening-form,issue-form,waste-form}.test.ts(x)`
- `e2e/zz-phase44-{precision,receipts,openings,issues,wastes,integration}.spec.ts`

### 8.2 Sửa file đã có (Q9)
| File | Thay đổi | Đợt |
|---|---|---|
| `src/lib/exact-json.ts`, `raw-fetch.ts` | Thêm hàm, giữ hàm cũ | a |
| `src/lib/{inventory,documents,alerts}.ts` | Kiểu số lượng thành chuỗi | a |
| `src/components/inventory/{stock-list,lot-list,movement-list,sku-detail}.tsx`, `documents/{document-detail,document-tables}.tsx`, `alerts/alert-list.tsx` | Đọc chính xác | a |
| `src/lib/use-draft.ts` | Trả thêm `unresolved` | b |
| `src/components/shell/user-actions.tsx` | Cảnh báo đăng xuất khi có lần gửi chưa rõ | b |
| `src/components/shell/nav.ts` | Bật từng mục và breadcrumb | b-e |
| `tests/unit/shell.test.tsx` | Danh sách link theo menu mới; ví dụ mục chưa triển khai đổi từ đợt 4.4 sang 4.5 | b-e |
| `e2e/support/backend.ts` | Chỉ thêm hàm chuẩn bị dữ liệu | a-e |
| `ops/web-test-baseline.json` | Chỉ tăng số | mỗi đợt |
| `docs/36`, `docs/43`, `PROJECT_PROGRESS.md`, `docs/55` trở đi | Tài liệu, bàn giao | mỗi đợt |

## 9. Kiểm thử

### 9.1 Unit
- Giải mã/serialize: 2^53−1, 2^53, 2^53+1, giá trị 64 bit lớn, 12+6 chữ số, ID không an toàn, chuỗi chứa số và ngoặc.
- Ô số: dấu chấm, phẩy, số 0 đầu/cuối, quá giới hạn, rỗng.
- Form: payload từng loại, lỗi theo dòng, bấm đúp, preview cũ bị bỏ, máy trạng thái mục 5.2, vai trò.

### 9.2 E2E (Backend thật, database dùng một lần)
- Mỗi loại: luồng chính, lỗi nghiệp vụ, quyền theo vai trò.
- Mất phản hồi **sau khi** Backend đã ghi (chuyển request rồi hủy phản hồi), gửi lại, đếm đúng 1 phiếu.
- Hết phiên giữa chừng; đổi tài khoản không thấy nháp của nhau.
- Tài khoản tạo riêng, không đổi OWNER khởi tạo. SKU mã `ZZ-`, spec tên `zz-` để chạy sau và không đẩy dữ liệu của test cũ khỏi trang đầu (bài học W3).

### 9.3 Số lượng (ước lượng, không phải cam kết)
| Đợt | Unit thêm | E2E thêm |
|---|---|---|
| a | 30 | 4 |
| b | 55 | 10 |
| c | 10 | 4 |
| d | 35 | 9 |
| e | 20 | 6 |
| f | 5 | 6 |

Từ 445/100 lên khoảng 600/139. Baseline chốt theo số thực, chỉ tăng. Backend giữ 859.

### 9.4 Tiêu chí nghiệm thu
- Đợt chỉ đổi tài liệu (cải tiến D): nghiệm thu bằng `git diff --name-only` chứng minh chỉ có tài liệu đổi, không cần chạy lại test; theo đúng điều kiện ở `docs/36` mục 13.
- Đợt nhỏ: `Test-Web.ps1` đầy đủ PASS, FAIL 0, SKIP 0, exit 0, đúng commit, `commitDirty = False`, chủ dự án xác nhận.
- Đóng 4.4: thêm `Test-Full.ps1` PASS cùng commit triển khai, `CI` và `Web CI` xanh, không còn lỗi nghiêm trọng.
- Thủ công: nhập phiếu chỉ bằng bàn phím; tablet 768 px không cuộn ngang.
- Không xóa, skip, làm yếu test cũ; thay đổi kỳ vọng chỉ ở chỗ đã duyệt (Q9).

## 10. Rủi ro

| Rủi ro | Mức | Giảm thiểu |
|---|---|---|
| Ghi trùng phiếu do đổi `requestId` sai lúc | Cao | Quy tắc 5.2, unit máy trạng thái, E2E mất phản hồi; đảo phiếu trên web chưa có đến 4.5 nên luôn xác nhận trước khi ghi |
| Đổi kiểu số làm hỏng màn 4.2 | Cao | Làm riêng ở 4.4a; trình biên dịch chỉ ra nơi dùng; test cũ phải qua nguyên vẹn |
| Backend không nhận đúng số 18 chữ số | Trung bình | E2E đầu tiên của 4.4a; không đạt thì dừng và báo |
| Preview khác kết quả ghi (người khác vừa xuất) | Trung bình | Ghi rõ "chỉ để tham khảo"; hiện lỗi thiếu tồn của Backend |
| Nháp mất khi đóng tab | Trung bình | Cảnh báo khi chưa rõ; hướng dẫn kiểm Chứng từ |
| Nhập nhầm trước khi có đảo phiếu trên web | Trung bình | Xác nhận kèm bảng quy đổi; khi cần đảo dùng API (BA 3.4, cần 2 người) |
| Dữ liệu test cũ bị đẩy khỏi trang đầu | Thấp | Tiền tố `ZZ-`, spec `zz-` |

## Trạng thái 4.4f
Đã triển khai, **chờ nghiệm thu** (xem `docs/64` mục 10). Test-Web, Test-Full: NOT RUN; CI: NO RUN. Chưa đóng Phase 4.4.
