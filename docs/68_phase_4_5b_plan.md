# Phase 4.5b: Đảo phiếu (kế hoạch, CHỜ DUYỆT)

Ngày lập: 18/12/2026. Trạng thái: **ĐÃ DUYỆT 18/12/2026 (R1-R9 theo mặc định; R6 duyệt như khuyến nghị, đã ghi vào `docs/66` mục 4.1); ĐÃ TRIỂN KHAI VÀ NGHIỆM THU: COMPLETED local 18/12/2026 (`docs/69`).** Nguồn: `docs/66` mục 4.1 và 4.5b, `docs/28` mục 5.4-5.5, `docs/04` mục 23 (Backend 3.4.1), mã Backend `ReversalService`, `ReversalApiIT`, và mã web ở `origin/main` (7bb142e). Baseline khi lập kế hoạch: Backend 859, Web 640 unit / 162 E2E; sau nghiệm thu 4.5b: Web 673 unit / 181 E2E.

## 1. Phạm vi

Có trong 4.5b (chỉ Admin Web, không đổi Backend, API contract, allowlist, proxy, dependency, CI, migration V1-V4):
1. Nút **Yêu cầu đảo** trên chi tiết phiếu gốc, hộp thoại có lý do.
2. Nút **Duyệt đảo** trên chi tiết phiếu REVERSAL `DRAFT`, hộp thoại có lý do; vô hiệu cho người yêu cầu (Q4).
3. Trang `/reversals` (OWNER, MANAGER): danh sách phiếu đảo, lọc trạng thái.
4. Menu "Đảo phiếu" thành link. "Kiểm kê" vẫn mờ tới 4.5c.
5. Unit test và E2E Backend thật cho các tình huống ở mục 6.

Không có: từ chối / rút yêu cầu (đã xong ở 4.5a), kiểm kê (4.5c-4.5e), S1/S2 (4.5S), form tạo đảo từ `/reversals` (Q2).

## 2. Điều tra hiện trạng (kết quả đọc mã)

| # | Phát hiện | Ảnh hưởng |
|---|---|---|
| F1 | `allowlist.ts` đã có `POST /api/reversals` và `POST /api/reversals/{id}/approve` | Không đổi allowlist/proxy |
| F2 | `DocumentListItem` **không có** `reversesDocumentId` (chỉ `Document` chi tiết có) | `/reversals` không thể liên kết sang phiếu gốc nếu không đọc thêm từng phiếu. Xem quyết định R6 |
| F3 | Backend trả 409 `INSUFFICIENT_STOCK` (kèm `items[]`: `skuCode`, `lotCode`, `requested`, `availableNow`, `baseUnit`) **ở cả bước yêu cầu lẫn bước duyệt** cho đảo Nhập kho / Tồn đầu (`ReversalApiIT`) | Hộp thoại yêu cầu cũng phải hiện thiếu hàng, không chỉ hộp duyệt như `docs/66` ghi |
| F4 | `STOCKTAKE_CONFLICT` (`stocktakeIds`) cũng kiểm ở cả hai bước | Như F3 |
| F5 | Yêu cầu bị từ chối/rút (CANCELLED) thì `reversal` của phiếu gốc về `null`, có thể yêu cầu lại | Điều kiện nút "Yêu cầu đảo" chỉ cần `reversal === null` |
| F6 | Backend cho người tạo / người ghi sổ phiếu gốc duyệt (chỉ cấm người yêu cầu) | Web không thêm cấm; Backend quyết (`docs/04` D7) |
| F7 | **Đính chính khi triển khai:** kế hoạch ghi sai rằng bật menu không làm hỏng test cũ. `shell.test.tsx` ("mục chưa triển khai không phải link") liệt kê chính xác các link của OWNER nên FAIL khi "Đảo phiếu" thành link | Đã sửa **đúng một kỳ vọng** (thêm "Đảo phiếu" sau "Tồn đầu") theo Q12 đã duyệt; mọi kiểm tra khác của test giữ nguyên |
| F9 | Phát hiện khi triển khai: `e2e/documents.spec.ts` (đợt 4.2b) khẳng định trang yêu cầu đảo đang chờ **không có nút** khớp `/duyệt\|hủy\|đảo\|tạo/i`; từ 4.5b trang này có nút "Duyệt đảo" ("Từ chối" không khớp biểu thức) | Đã đổi đúng một dòng: kỳ vọng 0 nút thành đúng 1 nút và nút đó là "Duyệt đảo". Q12 chỉ nêu test đơn vị, nên **đây là thay đổi test cũ cần chủ dự án xem khi nghiệm thu** |
| F8 | Bài học 4.5a: hộp thoại đặt trong phần đọc phiếu bị gỡ khi `SessionProvider` đặt lại query lúc đổi vai trò | Cả hai hộp thoại mới đặt ở `DocumentView` (ngoài phần đọc phiếu) ngay từ đầu, kèm test hồi quy |

## 3. Quyết định cần chủ dự án chốt (mặc định in đậm)

| # | Câu hỏi | Khuyến nghị mặc định | Phương án khác |
|---|---|---|---|
| R1 | Khi nào hiện **Yêu cầu đảo**? | **Phiếu `POSTED`, loại OPENING/RECEIPT/ISSUE/WASTE, `reversal === null`, vai trò OWNER/MANAGER.** Mọi điều kiện khác (kiểm kê, thiếu hàng) do Backend quyết | Ẩn theo `REVERSED`/đã có yêu cầu: đã gộp trong điều kiện trên |
| R2 | Sau khi yêu cầu thành công? | **Chuyển sang `/documents/{id}` của phiếu đảo vừa tạo** (thấy dòng của phiếu gốc, trạng thái chờ duyệt, nút Rút yêu cầu; nút Duyệt bị vô hiệu cho chính mình) | Ở lại phiếu gốc kèm thông báo |
| R3 | Chưa rõ kết quả khi yêu cầu (mất mạng giữa chừng)? | **Kiểm tra = đọc lại phiếu gốc**: `reversal` có giá trị thì báo "Đã có yêu cầu đảo #N" (không khẳng định ai tạo), mở liên kết, không gửi lại; `reversal === null` thì cho Gửi lại với **cùng `requestId`, cùng lý do**; sửa lý do khi chưa rõ bị chặn (`write-intent`) | Gửi lại thẳng không kiểm tra: không khuyến nghị (trái `docs/43` mục 6) |
| R4 | Chưa rõ kết quả khi duyệt? | **Kiểm tra = đọc lại phiếu REVERSAL**: `POSTED` → "Đã duyệt" (hiện `decision`); `DRAFT` → Gửi lại cùng `requestId` và lý do; `CANCELLED` → báo đã bị hủy, không gửi lại | Như R3 |
| R5 | Nút **Duyệt đảo** khi chính mình là người yêu cầu? | **Hiện nhưng vô hiệu, kèm dòng "Người yêu cầu không tự duyệt được"** (Q4, đã duyệt). Backend vẫn là chốt chặn (403 `PERMISSION_DENIED`) và có E2E gọi thẳng API | Ẩn hẳn (đã loại ở Q4) |
| R6 | `/reversals` có liên kết sang phiếu gốc không? | **Không đọc thêm từng phiếu (tránh N+1).** Mỗi dòng liên kết sang phiếu đảo; phiếu gốc mở từ chi tiết phiếu đảo (đã có). **Đây lệch với `docs/66` 4.5b ("liên kết sang phiếu gốc") do F2**, cần chủ dự án duyệt | (a) Đọc chi tiết từng dòng của trang hiện tại (tối đa một trang, thêm tải và lỗi một phần); (b) thêm trường vào list API: cần đổi Backend, ngoài phạm vi |
| R7 | Cột và bộ lọc của `/reversals`? | **Cột: Phiếu đảo #, Trạng thái (Chờ duyệt / Đã duyệt / Đã hủy), Người yêu cầu, Lý do yêu cầu, Yêu cầu lúc, Ghi sổ lúc. Lọc: trạng thái (mặc định Chờ duyệt, chọn được tất cả), khoảng thời gian.** Dùng `GET /api/documents?type=REVERSAL`. Danh sách không phân biệt "Từ chối" với "Rút yêu cầu" (list không có `decision`); chi tiết phiếu có | Thêm cột "Phiếu gốc" sau khi chốt R6(a) |
| R8 | Tái dùng hay tách hộp thoại? | **Tách `ReversalRequestDialog` và `ReversalApproveDialog` mới; dùng lại `reasonProblem` và cách xử lý `UnknownOutcome` của 4.5a; KHÔNG refactor `cancel-dialog.tsx` đã nghiệm thu** (giảm rủi ro hồi quy) | Gộp thành một `ReasonDialog` chung: sạch hơn nhưng đụng mã đã nghiệm thu |
| R9 | Cách báo thiếu hàng / xung đột kiểm kê? | **Bảng thiếu hàng nguyên văn Backend** (SKU, lô, cần, còn, đơn vị gốc); `STOCKTAKE_CONFLICT` liệt kê liên kết tới các đợt (`stocktakeIds`, qua `canOpenDocument`); `REVERSAL_PENDING` liên kết tới `pendingReversalId`. Web **không tự tính** tồn sau đảo | Hiện thêm ước tính tồn sau đảo: loại, vì trái nguyên tắc Backend quyết |

## 4. Thiết kế

**Hộp thoại yêu cầu** (`POST /api/reversals`, `{requestId, documentId, reason}`)
- Lý do 3-200, đếm ký tự, kiểm độ dài phía web (`reasonProblem`), lỗi theo `errors[]` (`splitErrors`).
- `requestId` theo `write-intent` (`newIntent` / `prepareSend`); chống bấm đôi bằng ref; gửi bằng `apiFetch`, ID đọc qua đường kiểm chữ gốc.
- 201 hoặc replay 200 (`Idempotent-Replayed`): làm mới cache, chuyển sang phiếu đảo (R2). Không dùng lại `requestId` cho nội dung khác.
- 403 `FORBIDDEN`/`PERMISSION_DENIED`: làm mới `me` (hạ quyền giữa chừng); lỗi 409 theo R9.

**Hộp thoại duyệt** (`POST /api/reversals/{id}/approve`, `{requestId, reason}`)
- Cùng khuôn. Nhấn mạnh trong hộp: duyệt sẽ ghi sổ âm toàn bộ phiếu gốc và đổi phiếu gốc thành "Đã đảo".
- Thành công: làm mới chi tiết phiếu đảo, phiếu gốc, danh sách chứng từ, tồn kho, cảnh báo (như 4.5a, `NOT_ME`).

**Vị trí mã**: trạng thái cả ba hộp thoại (hủy, yêu cầu, duyệt) nằm ở `DocumentView` ngoài phần đọc phiếu (bài học F8); `DocumentActions` chỉ hiển thị nút. Mã mới: `lib/document-reversal.ts` (điều kiện hiện nút, hàm thuần), `components/documents/reversal-request-dialog.tsx`, `reversal-approve-dialog.tsx`, `components/reversals/reversal-list.tsx`, `app/(app)/reversals/page.tsx` (chặn vai trò theo mẫu `gate` hiện có); sửa `document-detail.tsx` (thêm nút), `nav.ts` (bỏ `batch` của "Đảo phiếu"). Mọi tệp khác không đổi.

## 5. Quy trình (B + C + D)

- **B**: kiểm nhanh bằng `Test-Web.ps1 -Spec zz-phase45-reversal.spec.ts` (kết quả PARTIAL, không dùng nghiệm thu).
- **C**: 4.5b chỉ đổi Web nên chạy `Test-Web.ps1` đầy đủ trên cây sạch để nghiệm thu, không cần `Test-Full.ps1`; CI chạy sau push, không chặn từng đợt nhỏ, nhưng phải xanh trước khi sang 4.5c.
- **D**: sau nghiệm thu, commit chỉ chứa tài liệu + `ops/web-test-baseline.json` (kiểm bằng `git diff --name-only <commit mã> HEAD`).
- Patch: `0001` mã + test, thử trên cây Windows, rồi `0002` tài liệu (hoặc bản sửa nếu có lỗi), như 4.5a. Không áp dụng bằng cách giải nén vào repo.
- Trung thực giới hạn: sandbox của mình chạy được lint, typecheck, unit; **không chạy được E2E** (cần Backend + PostgreSQL), nên mọi E2E chỉ có kết quả khi bạn chạy trên Windows.

## 6. Kiểm thử

**Unit** (ước tính +25-30, số chính thức chỉ có sau khi chạy): điều kiện hiện nút (loại, trạng thái, `reversal`, vai trò, STAFF); nhãn/trạng thái nút Duyệt cho người yêu cầu và người khác; hộp thoại: lý do 2/3/200/201 ký tự, bấm đôi chỉ một POST, thành công, 409 `REVERSAL_PENDING`/`REVERSAL_NOT_ALLOWED`/`INSUFFICIENT_STOCK`/`STOCKTAKE_CONFLICT`, 422, 403 làm mới `me`; mất phản hồi: Kiểm tra từng nhánh, gửi lại cùng `requestId` và thân, đổi lý do khi chưa rõ bị chặn; **hồi quy đổi vai trò giữa chừng** (hộp thoại không biến mất khi query về "đang tải"); `/reversals`: chặn STAFF, lọc mặc định "Chờ duyệt", cột, không N+1 (đếm số GET); menu bật cho MANAGE/OWNER, vẫn ẩn với STAFF.

**E2E Backend thật** (`e2e/zz-phase45-reversal.spec.ts`, ước tính 12-14 test; helper bổ sung ở `support/backend.ts`, chỉ thêm cuối tệp):
1. Đảo **Nhập kho**: yêu cầu, duyệt bởi OWNER khác người yêu cầu; phiếu gốc "Đã đảo"; tồn **trước/sau** đọc từ API tồn kho.
2. Đảo **Xuất kho** (hàng quay về đúng lô gốc).
3. Đảo **Tồn đầu nhầm** (đóng hạng mục bảo lưu).
4. Đảo Nhập kho khi lô đã xuất bớt: 409 `INSUFFICIENT_STOCK` hiện bảng thiếu hàng ở bước yêu cầu; và ở bước duyệt (tồn bị dùng bớt giữa hai bước); không ghi gì.
5. Người yêu cầu thấy Duyệt bị vô hiệu; gọi API trực tiếp bị 403.
6. Từ chối bởi người khác ("Từ chối") và rút bởi người yêu cầu ("Rút yêu cầu"); sau đó yêu cầu lại được.
7. **Tranh chấp đồng thời**: hai quản lý yêu cầu đảo cùng phiếu: đúng một thành công, bên kia nhận `REVERSAL_PENDING`; duyệt và hủy cùng lúc: đúng một thắng; hai lần duyệt đồng thời cùng phiếu: đúng một bản ghi duyệt.
8. **Đổi quyền giữa chừng**: MANAGER bị hạ STAFF khi đang mở hộp thoại yêu cầu và hộp thoại duyệt: bị từ chối, nút biến mất, hộp thoại và lỗi vẫn hiện.
9. **Chống ghi trùng**: mất phản hồi (abort sau khi gửi) ở yêu cầu và ở duyệt; Kiểm tra; gửi lại cùng `requestId`: đúng một phiếu đảo, đúng một audit `APPROVE`.
10. `/reversals`: STAFF bị chặn, lọc trạng thái, phiếu mới xuất hiện ở "Chờ duyệt".
11. `STOCKTAKE_CONFLICT`: chỉ làm E2E nếu dựng được đợt kiểm kê đã duyệt bằng helper với chi phí hợp lý; nếu không, ca này được phủ bằng unit (ánh xạ lỗi) và `ReversalApiIT` của Backend, và mình ghi rõ trong `docs/69`.

## 7. Checklist nghiệm thu 4.5b (chủ dự án)

- [ ] `git status` sạch; commit mã; `commitDirty=False`.
- [ ] `Test-Web.ps1 -Spec zz-phase45-reversal.spec.ts`: tất cả PASS (PARTIAL).
- [ ] `Test-Web.ps1` đầy đủ PASS, 0 FAIL, 0 SKIP; không test cũ nào bị xóa, skip, sửa; Backend 859 không đổi.
- [ ] Kiểm tay (OWNER, MANAGER, STAFF): nút theo vai trò; người yêu cầu không duyệt được; thông báo thiếu hàng; mất mạng lúc yêu cầu/duyệt; `/reversals` lọc và liên kết.
- [ ] `git diff --stat`: chỉ các tệp nêu ở mục 4 cộng test và tài liệu.
- [ ] Chủ dự án xác nhận, sau đó mới ghi COMPLETED và nâng baseline (commit chỉ tài liệu).

## 8. Rủi ro

| Rủi ro | Giảm thiểu |
|---|---|
| Danh sách không có phiếu gốc (F2) | R6; ghi rõ trong tài liệu |
| Hộp thoại bị gỡ khi đổi vai trò (đã gặp ở 4.5a) | F8 |
| Gửi lại sai `requestId` gây ghi trùng hoặc `IDEMPOTENCY_CONFLICT` | `write-intent`; test cho từng nhánh; E2E mất phản hồi |
| Web hiển thị số tồn tự tính | Không có; chỉ hiển thị nguyên văn Backend (R9) |
| E2E chỉ chạy được trên máy bạn | Vòng sửa lỗi có thể lặp như 4.5a; cung cấp bản vá nhỏ theo từng lần |

## 9. Điều cần bạn xác nhận

Duyệt R1-R9 theo mặc định, hoặc nêu điểm cần đổi. **Cần chú ý nhất: R6** (lệch với `docs/66`: không liên kết phiếu gốc trên danh sách). Sau khi duyệt mình mới viết mã.
