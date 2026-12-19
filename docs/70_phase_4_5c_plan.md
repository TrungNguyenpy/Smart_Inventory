# Phase 4.5c: Kiểm kê, danh sách và tạo đợt (kế hoạch, ĐÃ DUYỆT)

Ngày lập: 18/12/2026. Trạng thái: **ĐÃ DUYỆT 19/12/2026** (C1-C13 theo mặc định, kèm yêu cầu bổ sung: C6 kiểm thử ≥101 SKU với size=100, C10-C11 nháp và đối soát sau tải lại, C13 giữ chính sách ID 4.4a, hạ quyền STAFF không gửi lại trái quyền và không xóa thông tin đối soát, giới hạn 200 SKU / 2000 dòng, SKU bận, SKU hết tồn giữa lúc chọn và gửi). Đã triển khai và **COMPLETED local 19/12/2026**: xem `docs/71`. Nguồn: `docs/66` mục 1, 3.3, 4, 4.1 và 5 (4.5c), `docs/28` mục 5.4 và 5.6, và mã Backend `StocktakeService` (tạo đợt), `StocktakeRequestParser`, `DocumentListService`, `InventoryQueryService`, cùng mã web ở `origin/main` `64ae718` (đã kéo lại từ GitHub và đối chiếu: nội dung `admin-web`, `docs`, `ops` trùng bản làm việc). Chưa biên dịch, chưa chạy test nào trong lượt lập kế hoạch này.

Baseline hiện hành: Backend **859**, Web **673 unit / 181 E2E** (`ops/web-test-baseline.json`). 4.5d chưa làm.

## 1. Phạm vi

Có trong 4.5c (chỉ Admin Web; không đổi Backend, migration V1-V4, `docs/28`, allowlist, proxy, dependency, CI):

| Hạng mục | Chi tiết |
|---|---|
| Trang `/stocktakes` | Danh sách đợt kiểm kê, mọi vai trò xem được. Lọc trạng thái và thời gian |
| Trang `/stocktakes/new` | Tạo đợt: chọn nhiều SKU, lý do, gửi `POST /api/stocktakes`. Chỉ OWNER, MANAGER |
| Menu "Kiểm kê" | Thành link thật (bỏ `batch: "4.5"` ở `nav.ts`), thêm breadcrumb |
| Chi tiết phiếu STOCKTAKE | Chỉ sửa dòng chú thích "sẽ có ở đợt 4.5" thành "đợt 4.5d". Không đổi hiển thị khác |

Ngoài phạm vi 4.5c: màn đếm, đếm mù, `unlistedLots`, duyệt và kết quả (4.5d-4.5e), E2E tổng hợp (4.5f), S1/S2 (4.5S), mọi thay đổi Backend.

## 2. Hiện trạng và phát hiện khi đối chiếu

| # | Phát hiện | Hệ quả cho thiết kế |
|---|---|---|
| F1 | Allowlist đã có `POST /api/stocktakes`, `GET /api/stocktakes/{id}`, `GET /api/inventory/stock`, `GET /api/documents` | Không cần sửa allowlist |
| F2 | `GET /api/documents` trả `lineCount` bằng số dòng `document_lines`; đợt kiểm kê không có dòng ở bảng đó nên `lineCount` **luôn 0** | Danh sách không hiện số dòng. Tiến độ (`summary`) chỉ có ở `GET /api/stocktakes/{id}`, đọc cho từng hàng là N+1 |
| F3 | `GET /api/inventory/stock` (mặc định `hasStock=true`) trả đúng các SKU còn lô tồn, kèm `lotCount` = số lô `quantity > 0`. Backend tạo mỗi lô còn tồn của SKU thành một dòng kiểm kê | Bộ chọn SKU dùng nguồn này sẽ tránh được `EMPTY_SCOPE` từ đầu; tổng `lotCount` của các SKU đã chọn chính là số dòng Backend sẽ tạo (tại thời điểm đọc) |
| F4 | Không có endpoint cho biết trước SKU nào đang nằm trong đợt `DRAFT` khác | `STOCKTAKE_SKU_BUSY` chỉ biết sau khi gửi; Backend trả `skuIds` và `stocktakeIds` |
| F5 | `POST /api/stocktakes` là idempotent theo `requestId`: gửi lại cùng `requestId` và cùng payload trả 200 + `Idempotent-Replayed`, không tạo đợt thứ hai (`StocktakeService.executeCreate`, `idem.find`). Cùng `requestId` khác payload: `IDEMPOTENCY_CONFLICT` | Gửi lại sau mất phản hồi an toàn nếu giữ đúng `requestId` và thân; không cần web đoán đợt đã tạo hay chưa |
| F6 | `POST /api/stocktakes` kiểm quyền OWNER/MANAGER sau khi khóa SKU; STAFF nhận 403 | Web ẩn nút và chặn trang cho STAFF, Backend vẫn là chốt chặn |
| F7 | Lỗi tạo đợt: 422 `VALIDATION_FAILED` (`skuIds[i]` không tồn tại, trùng, `skuIds` > 200, phạm vi > 2000 dòng, lý do 3-200), 422 `EMPTY_SCOPE` (`skuIds`), 409 `STOCKTAKE_SKU_BUSY` (`skuIds`, `stocktakeIds`) | Cần ánh xạ riêng (mục 5) |
| F8 | `Stocktake` trả về khi tạo gồm `lines` trang đầu (kích thước mặc định 50) | 4.5c chỉ dùng `id` để chuyển trang; không hiển thị dòng (đó là 4.5d) |
| F9 | Chưa có route `/stocktakes/{id}`; trang chi tiết phiếu `/documents/{id}` đã hiển thị `summary` và nút "Hủy đợt kiểm kê" (4.5a) | Sau khi tạo, tạm chuyển tới `/documents/{id}` (Q2) |
| F10 | `shell.test.tsx` có kiểm mục menu "chưa triển khai không phải link" | Mở menu "Kiểm kê" sẽ phải đổi một kỳ vọng ở đó, như Q12 của `docs/66` (xem C12 dưới đây) |

## 3. Quyết định cần duyệt (mỗi câu có khuyến nghị mặc định)

| # | Câu hỏi | Khuyến nghị mặc định | Phương án khác / đánh đổi |
|---|---|---|---|
| C1 | Chia nhỏ 4.5c? | **Một đợt**, hai nhóm commit mã: (1) menu, danh sách; (2) tạo đợt. Cùng một lần nghiệm thu | Tách 4.5c1 danh sách, 4.5c2 tạo: thêm một vòng nghiệm thu, danh sách quá nhỏ để tách |
| C2 | Sau khi tạo đợt thành công đi đâu? | Chuyển tới `/documents/{id}` (đã có `summary`, nút hủy), kèm thông báo "Đã tạo đợt kiểm kê #N". 4.5d đổi đích sang màn đếm `/stocktakes/{id}` | Ở lại form và hiện liên kết: thừa một bước. Dùng route mới chưa có: không được |
| C3 | Danh sách `/stocktakes` hiển thị gì? | Lọc **Trạng thái** (mặc định "Đang kiểm" = `DRAFT`; chọn được "Tất cả", "Đã ghi sổ", "Đã hủy") và **Từ ngày / Đến ngày**. Cột: Đợt #, Trạng thái, Lý do, Người tạo, Tạo lúc, Ghi sổ lúc. **Không có cột số dòng hay tiến độ** (F2). Dùng `GET /api/documents?type=STOCKTAKE`; mỗi hàng liên kết tới `/documents/{id}` (4.5d đổi sang `/stocktakes/{id}`) | Hiện tiến độ cho mỗi hàng đang kiểm bằng `GET /api/stocktakes/{id}?size=1`: tối đa 20 request mỗi trang, trái nguyên tắc không N+1 đã dùng ở R6. Có thể xem lại ở 4.5d nếu cần |
| C4 | Ai thấy gì? | STAFF xem danh sách, **không thấy nút "Tạo đợt kiểm kê"**; vào thẳng `/stocktakes/new` thì thấy trang chặn quyền (như `/reversals` với STAFF). OWNER/MANAGER có nút ở đầu danh sách | STAFF được thấy nút nhưng nhận 403: gây hiểu nhầm |
| C5 | Nguồn của bộ chọn SKU? | `GET /api/inventory/stock` với `q`, mặc định `hasStock=true`, **kể cả SKU đã ngừng hoạt động còn tồn** (đánh dấu "Ngừng hoạt động"): hàng đã nhập vẫn phải kiểm được. Hiện: mã, tên, nhóm, số lô còn tồn (`lotCount`). **Không hiện số lượng tồn** ở bộ chọn (giữ nhất quán với đếm mù QĐ-B1, tránh người tạo đợt rồi đi đếm đã biết số) | Dùng `GET /api/skus`: có thể chọn SKU hết tồn rồi nhận `EMPTY_SCOPE`. Hiện số tồn: tiện hơn nhưng phá tinh thần đếm mù cho người vừa tạo vừa đếm |
| C6 | Cách chọn nhiều SKU? | Ô tìm theo mã/tên (gõ, mũi tên, Enter để thêm, Esc đóng), danh sách đã chọn bên dưới có nút bỏ chọn từng SKU, đếm "n/200". Nút **"Thêm mọi kết quả đang lọc"** chỉ bật khi `totalItems` ≤ 200 và tổng sau khi thêm vẫn ≤ 200 (đọc từng trang size 100, không bỏ sót trang; nếu một trang lỗi thì không thêm gì và báo lỗi). Web chặn gửi khi 0 SKU hoặc > 200; Backend vẫn là chốt chặn | Chọn theo nhóm hàng: hoãn (cần quy tắc nhóm, như Q6 của `docs/66`) |
| C7 | Giới hạn 2000 dòng? | Hiện dòng tổng hợp "Tổng lô còn tồn của các SKU đã chọn: n" = **tổng cộng nguyên văn `lotCount`** do Backend trả (chỉ cộng để hiển thị, không suy luận gì khác); khi n > 2000 hiện cảnh báo "có thể vượt giới hạn 2000 dòng/đợt, chia thành nhiều đợt" **nhưng không chặn gửi**. Backend (422) là nguồn quyết định, lỗi hiện nguyên văn. Số liệu có thể đã cũ khi gửi (hàng nhập, xuất giữa chừng) | Chặn gửi khi n > 2000: web tự quyết nghiệp vụ, có thể lệch Backend. Không hiện tổng: người dùng chỉ biết sau lỗi 422 |
| C8 | `STOCKTAKE_SKU_BUSY`: web làm gì? | Hiện nguyên thông điệp Backend và liên kết tới từng đợt đang giữ SKU (`stocktakeIds` → `/documents/{id}`), đánh dấu các SKU bận (`skuIds`) trong danh sách đã chọn, kèm nút **"Bỏ các SKU bận khỏi danh sách"** (chỉ bỏ các `skuIds` Backend vừa trả; việc gửi lại sau đó là ý định mới, `requestId` mới vì payload đổi). Không tự gửi lại | Chỉ hiện lỗi: người dùng phải tự dò từng SKU |
| C9 | `EMPTY_SCOPE` (`skuIds`)? | Hiện thông điệp Backend, đánh dấu các SKU đó, nút "Bỏ các SKU này khỏi danh sách", như C8 | Như C8 |
| C10 | Lý do và nháp? | Lý do bắt buộc 3-200 ký tự (web kiểm độ dài, đếm ký tự). Dùng `useDraft` (sessionStorage, theo tài khoản và tab, như các form ghi kho `docs/43`): lưu **danh sách SKU đã chọn và lý do**; gỡ nháp khi gửi thành công. Đây là ngoại lệ có chủ ý của câu "không lưu lý do" ở Q5 của `docs/66` (Q5 nói về hộp thoại, không phải form một trang dài); không gửi gì lên máy chủ | Không lưu nháp: làm mất danh sách chọn dài khi tải lại trang |
| C11 | Mất phản hồi / lỗi 5xx khi tạo? | Dùng `write-intent` và `UnknownOutcome` như 4.4b-4.5b: khóa form, hiện "Chưa biết đợt kiểm kê đã được tạo hay chưa". **Kiểm tra** chỉ thông báo trung tính (có hay không có đợt `DRAFT` nào do tài khoản này tạo sau thời điểm gửi; nếu có, liệt kê liên kết, **không khẳng định là kết quả của lần gửi này**). **Gửi lại** dựng đúng thân và `requestId` cũ; nếu máy chủ đã nhận trước đó thì nhận 200 replay và chuyển tới đợt đó (bằng chứng là phản hồi Backend khớp `requestId`, không phải suy đoán của web). Không tự thử lại. Sửa danh sách/lý do bị khóa khi chưa rõ kết quả | Không có bước Kiểm tra: Gửi lại vẫn an toàn nhờ F5, nhưng người dùng không biết có đợt thừa hay không |
| C12 | Đổi test cũ khi mở menu? | Đồng ý chỉ đổi kỳ vọng ở `tests/unit/shell.test.tsx` (thêm "Kiểm kê" vào danh sách link của mọi vai trò, bỏ khỏi danh sách "chưa triển khai"), như Q12 của `docs/66`. Mình sẽ **chủ động rà** toàn bộ test cũ (unit và E2E, bằng `grep` mọi chỗ nhắc "Kiểm kê", `/stocktakes`, `batch`) **trước khi viết mã** và nêu hết các chỗ cần đổi trong cùng báo cáo (bài học F7, F9 của 4.5b). Không xóa, không skip, không thu hẹp bất kỳ kiểm tra nào | Không đồng ý: không bật được menu |
| C13 | Số liệu có đi qua xử lý chính xác 64 bit không? | **Có** cho mọi số trong luồng: `skuIds` và `stocktakeIds` trong thân gửi đi và trong `extensions` của lỗi dùng `sendBody`/`stringifyExact` như 4.5b; `id` đợt từ phản hồi 201 đi qua `canOpenDocument` (ID 16+ chữ số vẫn là hạng mục hoãn Q13 của `docs/66`). `lotCount` dùng để cộng là `number` an toàn (≤ 2000 mỗi SKU nhưng cộng 200 SKU vẫn rất nhỏ) | |

## 4. Thiết kế tóm tắt (sau khi duyệt)

**Danh sách `/stocktakes`.** Gate: mọi vai trò đăng nhập. `useListParams(["status","from","to"])`; trạng thái hiệu lực = `values.status || "DRAFT"`; `ALL` không gửi tham số `status`. Query `/api/documents?type=STOCKTAKE&status&from&to&page`, `queryKey [INVENTORY_KEY,"documents",path]` (cùng nhóm khóa với danh sách phiếu để các thao tác hủy 4.5a tự làm mới). Nút "Tạo đợt kiểm kê" (OWNER/MANAGER). Trạng thái rỗng: "Chưa có đợt kiểm kê nào" kèm liên kết tạo cho người có quyền.

**Tạo đợt `/stocktakes/new`.** Gate `RequireRole` OWNER/MANAGER. Thành phần: `StocktakePicker` (nhiều SKU), khối "Phạm vi" (danh sách đã chọn, tổng `lotCount`, cảnh báo C7), ô lý do, nút "Tạo đợt kiểm kê". Gửi: `newIntent`/`prepareSend`/`settleFailure`, thân `stringifyExact({requestId, reason, skuIds})`, `sendBody`. Thành công (201 hoặc 200 replay): xóa nháp, làm mới các query kho (không làm mới `me`), `router.push('/documents/{id}')` qua `canOpenDocument`. Lỗi 403 làm mới `me` và hiện chặn quyền (như 4.5a/4.5b).

**Tệp dự kiến.** Mới: `src/lib/stocktake.ts` (kiểu, quy tắc hiển thị, ánh xạ lỗi), `src/components/stocktakes/stocktake-list.tsx`, `stocktake-create.tsx`, `stocktake-picker.tsx`, `src/app/(app)/stocktakes/page.tsx`, `src/app/(app)/stocktakes/new/page.tsx`, test unit `tests/unit/stocktake-list.test.tsx`, `stocktake-create.test.tsx`, E2E `e2e/zz-phase45-stocktake-create.spec.ts`, thêm cuối `e2e/support/backend.ts`. Sửa: `nav.ts` (bỏ `batch`, thêm breadcrumb `/stocktakes`, `/stocktakes/new`), `document-detail.tsx` (một dòng chú thích), `tests/unit/shell.test.tsx` (một kỳ vọng). Tài liệu: `docs/66`, `docs/70`, `docs/71` (hướng dẫn), `PROJECT_PROGRESS.md`.

## 5. Ánh xạ lỗi

| Mã | Nơi hiện | Nội dung |
|---|---|---|
| 422 `VALIDATION_FAILED` `skuIds[i]` | khối danh sách đã chọn, đúng SKU i | thông điệp Backend (không tồn tại, trùng) |
| 422 `VALIDATION_FAILED` `skuIds` | khối phạm vi | nguyên văn (quá 200 SKU, quá 2000 dòng) |
| 422 `VALIDATION_FAILED` `reason` | dưới ô lý do | nguyên văn |
| 422 `EMPTY_SCOPE` | cảnh báo + đánh dấu SKU + nút bỏ (C9) | nguyên văn |
| 409 `STOCKTAKE_SKU_BUSY` | cảnh báo + liên kết đợt + đánh dấu SKU + nút bỏ (C8) | nguyên văn |
| 409 `IDEMPOTENCY_CONFLICT` | thông báo lỗi | không xảy ra trong luồng bình thường (sửa nội dung sau khi gửi bị chặn, `requestId` mới theo payload mới); hiển thị nguyên văn nếu gặp |
| 403 `FORBIDDEN`/`PERMISSION_DENIED` | chặn quyền, làm mới `me` | |
| mạng/5xx | `UnknownOutcome` (C11) | |

## 6. Kế hoạch kiểm thử

Quy ước: test mới dùng dữ liệu riêng (SKU duy nhất theo từng test; đợt `DRAFT` nào tạo ra thì hủy hoặc dùng SKU riêng để không chiếm SKU của test khác, vì mỗi SKU chỉ nằm trong một đợt `DRAFT`); không `waitForTimeout`; chờ POST bằng `waitForResponse` và chờ trạng thái bằng `expect.poll` (bài học fix1 của 4.5b).

**Unit (dự kiến khoảng 30).**
- Nav: "Kiểm kê" là link cho mọi vai trò; breadcrumb hai trang.
- Danh sách: mặc định `status=DRAFT`; `ALL` không gửi `status`; lọc ngày; không đọc thêm từng phiếu (đếm số request); STAFF xem được và không có nút tạo; OWNER/MANAGER có nút; trạng thái rỗng; liên kết tới `/documents/{id}`; lỗi 5xx có nút thử lại.
- Bộ chọn: tìm và thêm bằng bàn phím; bỏ chọn; không thêm trùng; giới hạn 200 (hiện báo, không thêm quá); SKU ngừng hoạt động có nhãn; "Thêm mọi kết quả đang lọc" bật/tắt theo `totalItems` và tổng đã chọn, đọc đủ nhiều trang, một trang lỗi thì không thêm gì.
- Phạm vi: tổng `lotCount` đúng; cảnh báo khi > 2000 và vẫn gửi được.
- Tạo đợt: payload đúng khóa `{requestId, reason, skuIds}` và đúng thứ tự `skuIds`; bấm đúp chỉ một request; lý do 2 hoặc 201 ký tự bị chặn; 0 SKU bị chặn; 201 chuyển trang; 200 replay cũng chuyển trang; ID quá lớn không tạo liên kết sai (`canOpenDocument`).
- Lỗi: `STOCKTAKE_SKU_BUSY` (liên kết, đánh dấu, nút bỏ, gửi lại là `requestId` mới sau khi payload đổi); `EMPTY_SCOPE`; `VALIDATION_FAILED` theo `skuIds[i]`, `skuIds`, `reason`; 403 làm mới `me`; số 64 bit trong `skuIds` và `stocktakeIds` giữ nguyên chữ số (ví dụ `9007199254740993`).
- Mất phản hồi: khóa form; Kiểm tra trung tính, **không khẳng định "do bạn tạo"**; Gửi lại dựng đúng thân và `requestId` cũ (so từng byte); sau khi sửa nội dung bị chặn khi chưa rõ kết quả; nháp khôi phục SKU đã chọn sau tải lại và gỡ khi thành công.
- Hồi quy: hộp thoại và trạng thái form không biến mất khi đổi vai trò (bài học 4.5a).

**E2E Backend thật (dự kiến khoảng 12-14).**
1. Tạo đợt từ một SKU có tồn: đợt `DRAFT` xuất hiện trong `/stocktakes`; số dòng khớp số lô còn tồn (đọc từ Backend, không do web tính); audit `STOCKTAKE_CREATE` đúng một.
2. Tạo đợt nhiều SKU, nhiều lô mỗi SKU; không SKU nào bị bỏ sót (so tập `skuId` của các dòng với tập đã chọn).
3. SKU ngừng hoạt động nhưng còn tồn: chọn được và tạo được.
4. SKU đã nằm trong đợt `DRAFT` khác: 409 `STOCKTAKE_SKU_BUSY`, liên kết đúng đợt; bấm "Bỏ các SKU bận" rồi gửi lại: thành công với SKU còn lại.
5. SKU hết tồn: không xuất hiện ở bộ chọn mặc định. Chọn SKU còn tồn, rồi xuất hết bằng API trước khi bấm tạo: nhận `EMPTY_SCOPE`, SKU được đánh dấu, nút "Bỏ các SKU này" hoạt động.
6. Tranh chấp: hai quản lý tạo đợt cùng một SKU gần như đồng thời: đúng một đợt thành công, bên kia nhận `STOCKTAKE_SKU_BUSY`; số đợt `DRAFT` của SKU đó đúng một.
7. Chống ghi trùng: bấm đúp; gửi lại cùng `requestId` qua API: replay 200 và vẫn một đợt.
8. Mất phản hồi (chặn phản hồi, máy chủ **đã** nhận): Kiểm tra trung tính; Gửi lại đúng thân và `requestId`: replay, không có đợt thứ hai.
9. Mất phản hồi (chặn request, máy chủ **chưa** nhận): Gửi lại tạo đúng một đợt.
10. Đổi quyền giữa chừng (MANAGER thành STAFF khi đang ở form): chặn quyền, không gửi được; Backend 403.
11. STAFF: xem được danh sách, không thấy nút tạo, `/stocktakes/new` bị chặn; API trực tiếp 403.
12. Lọc danh sách: mặc định "Đang kiểm"; hủy một đợt (4.5a) rồi thấy ở "Đã hủy"; phân trang khi có nhiều hơn 20 đợt.
13. Nhiều SKU (ít nhất 25) để kiểm bộ chọn nhiều trang và "Thêm mọi kết quả đang lọc".
14. Số 64 bit: SKU có ID rất lớn không có sẵn trong dữ liệu thật, nên phần này **chỉ kiểm ở unit** (nêu rõ giới hạn, như các đợt trước).

**Giới hạn đã biết của kế hoạch kiểm thử.**
- Lỗi "phạm vi vượt 2000 dòng" cần hơn 2000 lô tồn: không dựng được hợp lý ở E2E; chỉ kiểm bằng unit (phản hồi 422 giả lập) và nêu rõ trong báo cáo.
- Tôi không chạy được E2E trong môi trường lập trình (không có Docker, PostgreSQL, Gradle; Node 22 thay vì 24.24.0), nên mọi kết quả E2E chỉ có sau khi bạn chạy trên Windows; có thể phải sửa lặp như 4.5a, 4.5b.

Kỳ vọng sau nghiệm thu (**kỳ vọng, không phải kết quả**): khoảng 703 unit / 195 E2E; con số chính xác sẽ ghi theo kết quả bạn chạy. Baseline chính thức vẫn 673 / 181 cho tới khi bạn xác nhận.

## 7. Áp dụng B + C + D và quy trình bàn giao

- **B**: `Test-Web.ps1 -Spec zz-phase45-stocktake-create.spec.ts` và các spec cũ có thể bị ảnh hưởng, chỉ để chạy nhanh (PARTIAL, không dùng nghiệm thu).
- **C**: 4.5c chỉ đổi Web nên nghiệm thu bằng `Test-Web.ps1` đầy đủ trên cây sạch, `commitDirty=False`; không cần `Test-Full.ps1`. CI chưa xanh không chặn bắt đầu 4.5d, nhưng nếu `CI`/`Web CI` đỏ thì phải xử lý trước khi nghiệm thu đợt sau.
- **D**: commit nghiệm thu chỉ gồm tài liệu và `ops/web-test-baseline.json`; kiểm bằng `git diff --name-only <commit mã> HEAD`.
- Bàn giao ZIP dạng patch như 4.5b: `0001` mã và test, `0002` tài liệu. Tôi sẽ không đánh dấu COMPLETED trước khi bạn xác nhận kết quả chạy trên Windows.

## 8. Tiêu chí nghiệm thu 4.5c (chủ dự án)

- [ ] `git status` sạch; commit mã; `commitDirty=False`.
- [ ] `Test-Web.ps1 -Spec zz-phase45-stocktake-create.spec.ts`: tất cả PASS (PARTIAL là bình thường).
- [ ] `Test-Web.ps1` đầy đủ PASS: 0 FAIL, 0 SKIP; không test cũ nào bị xóa, skip hay thu hẹp; chỉ các đổi kỳ vọng đã nêu trong báo cáo; Backend 859 không đổi; số unit và E2E thực chạy không thấp hơn 673 / 181.
- [ ] Hủy đợt kiểm kê 4.5a, đảo phiếu 4.5b còn nguyên (`zz-phase45-cancel.spec.ts`, `zz-phase45-reversal.spec.ts` PASS trong lần chạy đầy đủ).
- [ ] Chủ dự án xem các đổi kỳ vọng test cũ (C12) và đồng ý.
- [ ] Kiểm tay (OWNER, MANAGER, STAFF):
  - [ ] Menu "Kiểm kê" bấm được; STAFF xem danh sách, không có nút tạo.
  - [ ] Tạo đợt nhiều SKU; SKU bận hiện liên kết và nút "Bỏ các SKU bận"; thiếu tồn hiện đúng thông báo.
  - [ ] Tắt mạng (DevTools → Offline) lúc gửi: Kiểm tra không khẳng định "do bạn"; Gửi lại chỉ tạo một đợt.
  - [ ] Tải lại trang giữa chừng: danh sách SKU đã chọn còn nguyên.
- [ ] `git diff --stat`: chỉ các tệp nêu ở mục 4, cộng test và tài liệu; không đổi Backend, migration, `docs/28`, allowlist, proxy, dependency, CI.
- [ ] Chủ dự án xác nhận. Chỉ khi đó mới ghi COMPLETED và nâng baseline (commit chỉ tài liệu).

## 9. Rủi ro

| Rủi ro | Giảm thiểu |
|---|---|
| Đổi menu làm hỏng test cũ ngoài `shell.test.tsx` (đã gặp F7, F9 ở 4.5b) | `grep` toàn bộ test cũ trước khi viết mã; nêu mọi chỗ trong báo cáo; chạy toàn bộ unit trước khi bàn giao |
| Hai test E2E cùng tạo đợt cho cùng SKU (mỗi SKU chỉ một đợt `DRAFT`) | SKU riêng cho từng test; hủy đợt sau mỗi test dùng chung dữ liệu |
| Gửi lại sai `requestId` hoặc đổi payload khi chưa rõ kết quả | `write-intent`; khóa form; so thân từng byte trong test |
| Người tạo đợt thấy số tồn rồi đi đếm (phá đếm mù) | Bộ chọn không hiện số lượng (C5); đếm mù chỉ là quy ước giao diện (QĐ-B1), không phải bảo mật Backend |
| `lotCount` đã cũ khi gửi | Chỉ là hiển thị tham khảo, Backend quyết định (C7) |
| Chọn 200 SKU làm form chậm | Danh sách đã chọn chia nhóm hiển thị, không cần ảo hóa ở mức 200; kiểm tay 200 mục |
