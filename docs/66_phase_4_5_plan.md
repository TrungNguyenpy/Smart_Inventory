# Smart Inventory — 66. Kế hoạch Phase 4.5: Kiểm kê, Đảo phiếu, Hủy phiếu nháp

Ngày lập: 18/12/2026. Trạng thái: **ĐÃ DUYỆT 18/12/2026** (Q1-Q14 theo khuyến nghị mặc định, kèm yêu cầu bổ sung ở mục 4.1). 4.5a: **COMPLETED local 18/12/2026** (`docs/67`); 4.5b: **COMPLETED local 18/12/2026** (`docs/68`, `docs/69`; baseline Web 673 unit / 181 E2E); 4.5c: **COMPLETED local 19/12/2026** (`docs/70`, `docs/71`; baseline Web 714 unit / 197 E2E); 4.5d: **COMPLETED local 19/12/2026** (`docs/72`, `docs/73`; baseline Web 784 unit / 209 E2E); 4.5e: **COMPLETED local 19/12/2026** (chủ dự án nghiệm thu 13:46; commit nghiệm thu `5147bce`, `commitDirty=False`, RunId `20261219-133325-09e5`) (`docs/74`, `docs/75`; baseline Web 833 unit / 221 E2E); 4.5S: **COMPLETED local 19/12/2026** (chủ dự án nghiệm thu 17:29; `docs/78`; baseline Web 851 unit / 239 E2E, Backend 872); 4.5f: **COMPLETED local 19/12/2026** (chủ dự án nghiệm thu 16:06; commit nghiệm thu `e5986c9`, `commitDirty=False`; `Test-Web` 1101/1101 RunId `20261219-153035-d49c`, `Test-Full` 1960/1960; `docs/76`, `docs/77`; baseline Web 846 unit / 239 E2E, Backend 859). **Phase 4.5 COMPLETED local, chưa đóng hoàn toàn cho tới khi `CI` và `Web CI` xanh.** 4.5S chưa làm. Thứ tự áp dụng patch: mã (`0001`) rồi test rồi tài liệu (`0002`), đã duyệt 18/12/2026.

Nền đã đối chiếu: nhánh `main` tại `f800952` ("4.4: COMPLETED, close Phase 4.4"), đọc bằng cách clone repo và đọc mã, tài liệu. Chưa biên dịch, chưa chạy test nào trong lượt lập kế hoạch này.

## 1. Phạm vi

| Nghiệp vụ | Trang đề xuất | API (đã có Backend, đã nằm trong allowlist) | Vai trò |
|---|---|---|---|
| Hủy phiếu nháp | nút trên `/documents/{id}` | `POST /api/documents/{id}/cancel` `{reason}` | người tạo, hoặc OWNER/MANAGER |
| Yêu cầu đảo | nút trên `/documents/{id}` của phiếu gốc | `POST /api/reversals` `{requestId, documentId, reason}` | OWNER, MANAGER |
| Duyệt / từ chối đảo | `/documents/{id}` của phiếu REVERSAL; danh sách ở `/reversals` | `POST /api/reversals/{id}/approve`; từ chối = cancel | OWNER, MANAGER, khác người yêu cầu |
| Danh sách đảo phiếu | `/reversals` | `GET /api/documents?type=REVERSAL` | OWNER, MANAGER |
| Kiểm kê: danh sách, tạo đợt | `/stocktakes`, `/stocktakes/new` | `GET /api/documents?type=STOCKTAKE`, `POST /api/stocktakes` | xem: mọi vai trò; tạo: OWNER, MANAGER |
| Kiểm kê: đếm | `/stocktakes/{id}` | `GET /api/stocktakes/{id}`, `POST .../counts`, `GET .../counts` | mọi vai trò |
| Kiểm kê: duyệt, kết quả | `/stocktakes/{id}` | `POST .../approve` | OWNER, MANAGER, chưa từng đếm trong đợt |

Ngoài phạm vi: gợi ý nhập, đơn đã đặt, nhật ký (4.6); import CSV (4.7); sửa Backend, schema, API, allowlist, proxy, dependency, workflow; các hạng mục S1, S2 (mục 8).

## 2. Hiện trạng đã đối chiếu

- Allowlist (`server/allowlist.ts`) đã có đủ 8 endpoint của 4.5. **Không cần sửa allowlist.**
- Menu (`components/shell/nav.ts`) đã có "Kiểm kê" (`/stocktakes`) và "Đảo phiếu" (`/reversals`, chỉ OWNER/MANAGER), đang mờ kèm `batch: "4.5"`.
- Trang chi tiết chứng từ (`document-detail.tsx`) đã hiển thị: phiếu liên quan (`reversesDocumentId`, `reversal`), `decision`, tóm tắt kiểm kê (`summary`), dòng của phiếu gốc khi yêu cầu đảo còn nháp. Chưa có nút hành động nào; ghi chú "Bảng đếm từng dòng sẽ có ở đợt 4.5" phải thay.
- Hạ tầng dùng lại được: `useDraft`/`write-intent` (requestId, gửi lại, chưa rõ kết quả), `useDocumentSubmit`, `sendBody`/`sendExact` (số chính xác), `classifyFailure`, `ConfirmDialog`, `Field`, `ErrorAlert`, `unknown-outcome`, `DataTable`, `FilterBar`, `useListParams`.
- Baseline: Admin Web **620 unit / 153 E2E**, Backend `Test-All` **859**.

## 3. Đối chiếu nghiệp vụ và API (từ `docs/04` mục 23-25, `docs/28` mục 5.4-5.6)

### 3.1 Hủy phiếu nháp
- Chỉ hủy `DRAFT`. Thực tế chỉ có hai loại có DRAFT: yêu cầu đảo (REVERSAL) và đợt kiểm kê (STOCKTAKE); các phiếu nhập/xuất/hủy/tồn đầu ghi sổ ngay nên không có nháp trên Backend.
- Lý do bắt buộc 3-200 ký tự. Không có `requestId`: thao tác tự idempotent theo trạng thái. Hủy lại phiếu đã hủy: 200 + `Idempotent-Replayed: true`.
- Lỗi: 403 `PERMISSION_DENIED` (STAFF không phải người tạo), 409 `STATE_CONFLICT` (không còn DRAFT: hướng dẫn dùng đảo phiếu), 404.
- Hủy đợt kiểm kê đã đếm giữ nguyên dữ liệu đếm, giải phóng các SKU khỏi đợt.

### 3.2 Đảo phiếu
- Đảo được `OPENING, RECEIPT, ISSUE, WASTE` đang `POSTED`; không đảo phiếu đảo, không đảo STOCKTAKE; mỗi phiếu đảo tối đa một lần, một yêu cầu mở tại một thời điểm.
- Hai bước: yêu cầu (tạo REVERSAL `DRAFT`, `requestId` + `reason`) rồi duyệt (`requestId` + `reason`). Người yêu cầu không tự duyệt (403). Phiếu đảo ghi sổ tại lúc duyệt.
- Lỗi cần hiển thị riêng: `REVERSAL_PENDING` (`pendingReversalId`), `REVERSAL_NOT_ALLOWED`, `INSUFFICIENT_STOCK` (`items[]`: lô đã bị dùng, không đảo được nhập/tồn đầu), `STOCKTAKE_CONFLICT` (`stocktakeIds`), `STATE_CONFLICT`, `IDEMPOTENCY_CONFLICT`.
- Đây là đường sửa cho Tồn đầu nhập nhầm (hạng mục bảo lưu ở `docs/65` mục 5).

### 3.3 Kiểm kê
- Tạo đợt: `skuIds` 1-200, `reason`; dòng = mọi lô còn tồn của các SKU đó, tối đa 2000 dòng; một SKU chỉ nằm trong một đợt DRAFT. Lỗi: `STOCKTAKE_SKU_BUSY`, `EMPTY_SCOPE`, `VALIDATION_FAILED`.
- Đếm: `lotId` + `unitId` + `enteredQty` (0 hợp lệ) + `note?`; `requestId` mỗi lần đếm; đếm lại ghi đè và giữ lịch sử. Ghi chú 3-200 ký tự bắt buộc khi lệch > 10%, hoặc một bên bằng 0 (`NOTE_REQUIRED`). Lô sinh sau khi tạo đợt vẫn đếm được nếu SKU trong phạm vi (`unlistedLots`), SKU ngoài phạm vi: `LOT_NOT_IN_SCOPE`.
- Xem: `GET /api/stocktakes/{id}` phân trang dòng (`counted`, `skuId`, `hasVariance`, `page`, `size`, mặc định 50), kèm `summary`, `unlistedLots` (tối đa 100, có `unlistedTotal`), khi POSTED có `approval`.
- Duyệt: mọi dòng đã đếm và không còn lô chưa có dòng; người từng đếm không được duyệt (kể cả số đếm đã bị ghi đè); có kiểm tra hồi tố và tồn lịch sử. Lỗi: `STOCKTAKE_INCOMPLETE`, `STOCKTAKE_RETROACTIVE`, `STOCKTAKE_HISTORY_NEGATIVE` (kèm danh sách tối đa 50 phần tử và `limit`), `STOCKTAKE_CONFLICT`. Phản hồi gồm toàn bộ `adjustments[]` (tới 2000 dòng, không phân trang) với `preQty`, `driftQty`.
- Phiếu kiểm kê đã ghi sổ không đảo được; sửa sai bằng đợt kiểm kê mới.
- `systemQty` là bản chụp lúc đếm, `currentQty` là tồn hiện tại: màn đếm phải hiện cả hai để người duyệt thấy độ lệch.

### 3.4 Giới hạn Backend cần ghi nhận (không sửa trong 4.5)
- Bộ lọc `skuId` của `GET /api/documents` không trả phiếu REVERSAL (phiếu đảo không có dòng); tra phiếu đảo qua phiếu gốc (`reversal`).
- `decision` đọc từ `audit_log`, chỉ một quyết định cuối.
- Web không biết chắc ai "từng đếm" trong đợt (chỉ thấy người đếm hiện tại ở từng dòng), nên **không chặn nút Duyệt ở web theo điều kiện này**; Backend quyết định và web hiển thị lỗi 403 rõ nghĩa.

## 4. Câu hỏi cần chốt (mỗi câu có khuyến nghị mặc định)

| # | Câu hỏi | Khuyến nghị mặc định | Phương án khác / đánh đổi |
|---|---|---|---|
| Q1 | Chia đợt thế nào? | 6 đợt a-f (mục 5). Hủy phiếu nháp làm trước vì cả đảo phiếu (từ chối) và kiểm kê (hủy đợt) cùng dùng | Gộp 4.5c-4.5e: ít đợt hơn nhưng khó nghiệm thu, rủi ro tập trung vào màn đếm |
| Q2 | Yêu cầu đảo bắt đầu từ đâu? | Nút "Yêu cầu đảo" trên `/documents/{id}` của phiếu gốc (khi `POSTED`, loại đảo được, chưa có `reversal`, vai trò OWNER/MANAGER). `/reversals` chỉ là danh sách (mặc định lọc "Chờ duyệt", chuyển được sang tất cả) | Thêm form "tìm phiếu rồi đảo" ở `/reversals`: thêm một đường vào, thêm test, ít giá trị |
| Q3 | "Từ chối yêu cầu đảo" trên giao diện? | Dùng `cancel` (Backend không có endpoint từ chối riêng) nhưng nhãn nút là **"Từ chối"** (khi người xem không phải người yêu cầu) hoặc **"Rút yêu cầu"** (khi là người yêu cầu); nhật ký ghi `CANCEL` | Một nhãn "Hủy" chung: đúng kỹ thuật, khó hiểu với người duyệt |
| Q4 | Nút "Duyệt đảo" khi chính mình là người yêu cầu? | Hiện nút bị vô hiệu kèm dòng "Người yêu cầu không tự duyệt được" (Backend vẫn là chốt chặn, 403) | Ẩn hẳn: ít rối, nhưng người dùng không biết vì sao không thấy |
| Q5 | Lý do 3-200 ký tự (yêu cầu, duyệt, hủy, tạo đợt, duyệt kiểm kê)? | Hộp thoại có ô lý do bắt buộc, đếm ký tự; web chỉ kiểm độ dài; lý do không lưu nháp cục bộ | Cho chọn lý do mẫu: thêm cấu hình, chưa cần |
| Q6 | Tạo đợt kiểm kê chọn SKU thế nào? | Bộ chọn **nhiều SKU** mới (tìm theo mã/tên, đánh dấu, danh sách đã chọn có nút bỏ chọn, đếm "n/200"), chỉ SKU đang hoạt động; thêm nút "Chọn mọi kết quả đang lọc" khi không vượt 200. Web không tự tính số dòng (Backend chặn > 2000 bằng 422) | Chọn theo nhóm hàng: tiện cho kiểm kê theo kệ, nhưng cần quy tắc nhóm; hoãn |
| Q7 | Màn đếm nhập số thế nào? | Bảng dòng ưu tiên bàn phím: mỗi dòng có ô số lượng + chọn đơn vị (mặc định đơn vị gốc) + ô ghi chú mở khi cần; **Enter lưu và nhảy sang dòng chưa đếm kế tiếp**; lọc "chưa đếm", "có chênh lệch", theo SKU; phân trang phía server (size 50) | Cuộn vô hạn / ảo hóa: nhiều mã hơn cho đợt tối đa 2000 dòng nhưng phân trang đủ dùng |
| Q8 | Ghi chú bắt buộc lúc đếm: web tự tính ngưỡng 10%? | **Không.** Web gửi, nếu Backend trả `NOTE_REQUIRED` thì mở ô ghi chú ngay tại dòng **không kèm số hệ thống hay chênh lệch** (đếm mù, QĐ-B1), chỉ báo "cần ghi chú"; người dùng nhập và gửi lại. Đúng nguyên tắc không tính lại nghiệp vụ ở web | Tính trước ở web: tiết kiệm một vòng gọi, nhưng lệch Backend khi quy tắc đổi |
| Q9 | `requestId` và "chưa rõ kết quả" cho từng lần đếm? | Mỗi lần đếm một ý định riêng theo (dòng, số, đơn vị); chưa rõ kết quả thì khóa dòng đó, cho **Gửi lại đúng nội dung cùng `requestId`** (Backend replay 200); không tự thử lại; sửa số trong lúc chưa rõ bị chặn như `docs/54` Q8. Đếm lại một dòng là ý định mới | Không giữ trạng thái chưa rõ theo dòng: đơn giản hơn nhưng có thể đếm trùng khi mất mạng |
| Q10 | Lô chưa có dòng (`unlistedLots`)? | Hiện bảng riêng phía trên màn đếm kèm tổng thật `unlistedTotal` và nút "Đếm" từng lô (dùng đúng API đếm); cảnh báo "còn n lô chưa có dòng, chưa duyệt được" | Chỉ hiện cảnh báo, hướng người dùng tạo đợt mới: không đủ dùng khi hàng nhập thêm giữa chừng |
| Q11 | Màn duyệt kiểm kê? | Hộp xác nhận có tóm tắt (`summary`), số lô chưa có dòng, ô lý do; khi 409 `STOCKTAKE_INCOMPLETE/RETROACTIVE/HISTORY_NEGATIVE`, hiện danh sách tối đa 50 mục Backend trả (kèm "và n mục khác" theo `total`), mỗi mục có liên kết tới dòng cần xử lý. Sau khi ghi sổ hiện kết quả (`approval`, `adjustments` có `preQty`, `driftQty`), chia trang phía web (100 dòng) vì Backend trả cả 2000 dòng một lần | Chỉ hiện thông báo lỗi chung: người duyệt không biết sửa dòng nào |
| Q12 | Được đổi các test đã nghiệm thu khi menu 4.5 thành link? | Đồng ý chỉ đổi kỳ vọng ở `tests/unit/shell.test.tsx` (ví dụ mục "chưa triển khai" đổi từ đợt 4.5 sang 4.6), và test của `document-detail` nếu có kiểm ghi chú "sẽ có ở đợt 4.5". Đổi kỳ vọng, không bỏ kiểm tra, như Q9 của `docs/54`. Test khác không đổi, không xóa, không skip | Không đồng ý thì không bật được menu |
| Q13 | Route chi tiết chứng từ ID 16+ chữ số (hạng mục bảo lưu)? | **Giữ hoãn** và ghi vào danh sách giới hạn đã chấp nhận ở hồ sơ đóng 4.5: ID là bigserial, 10^15 phiếu không thể đạt trong vận hành thực tế; sửa regex tuyến đi kèm rủi ro đụng nhiều chỗ (O4) | Làm trong 4.5f: thêm một đợt nhỏ chỉ để chặn một tình huống không xảy ra |
| Q14 | S1, S2 (bảo mật, chặn production) và gộp mã `issue-form`/`waste-form`? | **Không làm trong 4.5.** Đề xuất một đợt riêng "4.5S" ngay sau khi đóng 4.5, trước 4.6: S2 (chuyển `stripPrices` vào `session-provider`) chỉ ở web; S1 (Backend từ chối `unitCost` của STAFF) cần duyệt riêng vì đụng Backend và test Backend. Gộp mã lặp: đợt dọn dẹp riêng sau đó | Làm S2 sớm trong 4.5a: nhỏ nhưng làm lẫn tính năng và đổi baseline |

### 4.1 Quyết định và yêu cầu bổ sung của chủ dự án (18/12/2026, ưu tiên hơn cột khuyến nghị)

**Đảo phiếu**
- Người yêu cầu **không được tự duyệt**: web vô hiệu nút Duyệt kèm lời giải thích (Q4); Backend vẫn là chốt chặn (403 `PERMISSION_DENIED`) và có test.
- Nhãn phân biệt theo vai trò và hành động: người yêu cầu thấy **"Rút yêu cầu"**; người khác có quyền thấy **"Từ chối"**; hai nhãn cùng gọi `POST /api/documents/{id}/cancel`. Đã làm ở 4.5a.
- **Thay đổi R6 (chủ dự án duyệt 18/12/2026, `docs/68`):** danh sách `/reversals` **liên kết tới phiếu đảo**, không liên kết thẳng tới phiếu gốc; phiếu gốc mở từ chi tiết phiếu đảo. Lý do: `DocumentListItem` không có `reversesDocumentId`, và đọc thêm từng phiếu sẽ thành N+1. Thay đổi này thay cho dòng "liên kết sang phiếu gốc" của checklist 4.5b bên dưới.

**Kiểm kê**
- **Đếm mù (QĐ-B1, chủ dự án xác nhận 18/12/2026): quy ước giao diện, KHÔNG phải cơ chế bảo mật dữ liệu ở Backend.**
  - Backend và `docs/28` không đổi: `GET /api/stocktakes/{id}` vẫn trả `systemQty`, `variance`, `variancePercent`, `currentQty` cho mọi vai trò (Backend Q7, `docs/04` mục 24). Người xem phản hồi mạng (DevTools) vẫn thấy các số này; đếm mù chỉ bảo đảm người đếm **không bị giao diện cho thấy** số hệ thống khi đang đếm. Không được mô tả hay quảng bá đây là bảo mật.
  - **Màn đếm** (`/stocktakes/{id}` khi đợt `DRAFT`, dùng cho mọi vai trò kể cả OWNER/MANAGER): không hiển thị `systemQty`, `currentQty`, `variance`, `variancePercent`, cột hay bộ lọc "có chênh lệch" (`hasVariance`), và số "Có chênh lệch" của `summary`. Chỉ hiển thị: SKU, lô, hạn, số đã đếm của chính mình, đơn vị, trạng thái đã đếm/chưa đếm, số lần đếm.
  - **Ghi chú bắt buộc** (`NOTE_REQUIRED`): Backend trả kèm `systemQty`, `countedQty`, `variance`; màn đếm **không** hiện các số đó, chỉ hiện "Số đếm chênh lệch đáng kể so với hệ thống, cần ghi chú 3-200 ký tự" và mở ô ghi chú. Sửa Q8 theo đó.
  - **Màn duyệt và kết quả** (4.5e): hiển thị `systemQty`, `countedQty`, `variance`, `variancePercent`, `currentQty`, `driftQty`, `adjustments` đúng nguyên văn Backend, chỉ cho vai trò đã chốt có quyền duyệt (OWNER, MANAGER; STAFF không có màn duyệt). Người từng đếm trong đợt vẫn có thể thấy màn duyệt ở chế độ xem nhưng Backend từ chối duyệt (403); web không suy luận quyền này (mục 3.4).
  - **Hệ quả cần xử lý ở 4.5d:** (a) trang `/documents/{id}` của phiếu STOCKTAKE hiện có khối "Tóm tắt kiểm kê" với "Có chênh lệch" (đợt 4.2c); với đợt `DRAFT` khối này phải ẩn số chênh lệch và hướng người dùng sang màn đếm hoặc màn duyệt theo vai trò (sửa test cũ liên quan cần Q12-kiểu duyệt riêng khi tới 4.5d); (b) bảng `unlistedLots` không hiện `currentQty` trên màn đếm; (c) lịch sử đếm của dòng không hiện `systemQty`; (d) test unit xác nhận các trường bị che không xuất hiện trong DOM của màn đếm, và test E2E kiểm tra màn duyệt có hiện.
  - Không thêm endpoint, không đổi allowlist, không lọc phản hồi ở proxy (proxy lọc sẽ tạo cảm giác bảo mật không có thật ở Backend và nằm ngoài ràng buộc "giữ nguyên proxy").
- Backend quyết định yêu cầu ghi chú (`NOTE_REQUIRED`) và quyền duyệt (403); web không suy luận (Q8, mục 3.4).
- Mỗi lần đếm mới có `requestId` riêng. Gửi lại do mất phản hồi giữ **nguyên `requestId` và payload**; sửa số/đơn vị/ghi chú trong lúc chưa rõ kết quả bị chặn.
- **Phân trang và không bỏ sót lô** (4.5d, bắt buộc): hiển thị `totalItems` của bảng dòng và đối chiếu với `summary.lines`; không coi "trang đầu" là toàn bộ; `unlistedLots` bị Backend cắt ở `unlistedLimit` (100): khi `unlistedTotal` > số đã liệt kê, web phải nói rõ còn bao nhiêu lô chưa hiện và không để người dùng hiểu là đã đủ; E2E đợt có nhiều hơn một trang (> 50 dòng) và lô sinh sau khi tạo đợt.
- **Web không tự tính** điều chỉnh tồn hay độ lệch: hiển thị nguyên `variance`, `variancePercent`, `delta`, `driftQty`, `systemQty`, `currentQty` do Backend trả; không cộng, trừ, so sánh để suy ra số mới (chỉ định dạng hiển thị).
- Kiểm thử bắt buộc ở 4.5d-4.5f: tranh chấp đồng thời (hai người đếm cùng dòng, đếm trong lúc duyệt, duyệt đồng thời), đếm lại, thay đổi quyền giữa chừng, chống ghi trùng (replay cùng `requestId`; `requestId` mới cho lần đếm mới).

**Phạm vi, ràng buộc**
- Q14: **đợt 4.5S riêng** xử lý S1, S2; **bắt buộc hoàn tất trước khi triển khai production**. Chi tiết mục 5 (4.5S). Refactor gộp form Xuất/Hủy **chỉ làm khi được duyệt riêng**; không nằm trong 4.5 và không nằm trong 4.5S mặc định.
- Giữ baseline Backend **859** và baseline Web đã nghiệm thu ở `docs/65`: **620 unit / 153 E2E**. `ops/web-test-baseline.json` chỉ nâng ở commit docs/baseline sau khi chủ dự án nghiệm thu từng đợt.
- Giữ nguyên migration V1-V4, Backend, `docs/28`, allowlist, proxy, dependency, CI. Áp dụng cải tiến B + C + D (mục 5).
- Sửa ba điểm lệch tài liệu (mục 7) đã được duyệt và đã sửa trong commit docs của 4.5a.

## 5. Chia đợt và checklist nghiệm thu

Mỗi đợt: commit mã → `Test-Web.ps1` sạch (working tree sạch, `commitDirty = False`) → chủ dự án nghiệm thu → commit docs/baseline riêng theo cải tiến B + C + D. Đợt cuối bắt buộc `Test-Full.ps1` PASS và `CI`, `Web CI` xanh (đợt lớn theo cải tiến C).

### 4.5a Hủy phiếu nháp và khung quyết định chung (COMPLETED local 18/12/2026; hướng dẫn và checklist ở `docs/67`)
- [ ] Hộp thoại lý do dùng chung (3-200 ký tự, đếm ký tự, lỗi theo `errors[]`) cho hủy, yêu cầu, duyệt.
- [ ] Nút hủy trên `/documents/{id}` chỉ khi `DRAFT` (REVERSAL, STOCKTAKE); nhãn theo Q3.
- [ ] Lỗi 403/409/404 hiển thị rõ; hủy lại replay không báo lỗi; làm mới cache chứng từ, tồn kho, cảnh báo.
- [ ] Unit test (hộp thoại, ánh xạ lỗi, nhãn nút theo vai trò/người tạo) + E2E với Backend thật: hủy yêu cầu đảo; STAFF không thấy nút hoặc bị 403 khi không phải người tạo.

### 4.5b Đảo phiếu (COMPLETED local 18/12/2026; kế hoạch `docs/68`, hướng dẫn và checklist `docs/69`)
- [ ] Nút "Yêu cầu đảo" trên chi tiết phiếu gốc theo điều kiện Q2; hộp thoại có lý do; `requestId` theo `write-intent`; gửi lại / chưa rõ kết quả như `docs/43` mục 6.
- [ ] Trang `/reversals`: danh sách REVERSAL, lọc trạng thái, liên kết sang **phiếu đảo** (phiếu gốc mở từ chi tiết phiếu đảo; xem thay đổi R6 ở mục 4.1).
- [ ] Duyệt trên chi tiết REVERSAL `DRAFT`: nút theo Q4, hiển thị dòng của phiếu gốc (đã có), ánh xạ `INSUFFICIENT_STOCK`, `STOCKTAKE_CONFLICT`, `REVERSAL_PENDING`.
- [ ] E2E Backend thật: đảo Nhập kho, đảo Xuất kho, **đảo Tồn đầu nhầm** (đóng hạng mục bảo lưu), đảo khi lô đã bị xuất (409 `INSUFFICIENT_STOCK`), tự duyệt bị từ chối, từ chối yêu cầu, tồn trước/sau.
- [ ] Menu "Đảo phiếu" thành link; sửa kỳ vọng theo Q12.

### 4.5c Kiểm kê: danh sách và tạo đợt
- [ ] `/stocktakes`: danh sách (lọc trạng thái, thời gian), tiến độ `summary` mỗi đợt nếu rẻ (không N+1: chỉ đọc khi vào chi tiết nếu danh sách không có sẵn).
- [ ] `/stocktakes/new`: bộ chọn nhiều SKU (Q6), lý do, `requestId`, gửi lại; xử lý `STOCKTAKE_SKU_BUSY` (kèm liên kết tới đợt đang giữ SKU), `EMPTY_SCOPE`, `VALIDATION_FAILED`.
- [ ] STAFF xem được danh sách, không thấy nút tạo.
- [ ] E2E: tạo đợt từ lô có tồn (dựng bằng API nhập kho), SKU đã nằm trong đợt khác, SKU không có tồn.

### 4.5d Kiểm kê: màn đếm
_Trạng thái 19/12/2026: COMPLETED local (kế hoạch `docs/72`, hướng dẫn và kết quả `docs/73`). Các mục dưới đây không được tích riêng: phần kiểm tay trên trình duyệt/tablet chưa ghi nhận._
- [ ] `/stocktakes/{id}` (màn đếm, **đếm mù** QĐ-B1): tóm tắt (không có "Có chênh lệch"), bảng dòng phân trang phía server, lọc `counted` và SKU (không có lọc `hasVariance`); **không** hiện `systemQty`, `currentQty`, chênh lệch; hiện số đã đếm của người đếm và `totalItems` đối chiếu `summary.lines`.
- [ ] Nhập số + đơn vị + ghi chú; Enter lưu và nhảy dòng kế (Q7); `NOTE_REQUIRED` theo Q8; `requestId`/chưa rõ theo Q9; số chính xác bằng `sendBody`/`exact-decode` (O4).
- [ ] Bảng `unlistedLots` và nút đếm (Q10); lịch sử đếm một dòng (`GET .../counts?lotId`) trong ngăn chi tiết.
- [ ] STAFF đếm được; đợt không còn DRAFT thì khóa nhập.
- [ ] E2E: đếm đúng, đếm lệch cần ghi chú, đếm 0, đếm lại, đếm theo thùng (quy đổi), hai người đếm, lô sinh sau khi tạo đợt, mất phản hồi rồi gửi lại.

### 4.5e Kiểm kê: duyệt và kết quả
_Trạng thái 19/12/2026: COMPLETED local (kế hoạch `docs/74`, hướng dẫn và kết quả `docs/75`). Các mục dưới đây không được tích riêng: kiểm tay trên trình duyệt/tablet chưa ghi nhận; bốn ca E2E còn thiếu đã chuyển sang 4.5f._
- [ ] Màn duyệt/kết quả (chỉ OWNER, MANAGER): hiện `systemQty`, `currentQty`, `variance`, `variancePercent`, `driftQty` nguyên văn Backend, không tự tính (QĐ-B1).
- [ ] Hộp duyệt theo Q11; lỗi `STOCKTAKE_INCOMPLETE`, `RETROACTIVE`, `HISTORY_NEGATIVE`, 403 người từng đếm, `STATE_CONFLICT`.
- [ ] Kết quả sau duyệt: tóm tắt, `bySku`, bảng điều chỉnh chia trang 100 dòng, `driftQty`; liên kết sang sổ cái.
- [ ] Thay ghi chú "sẽ có ở đợt 4.5" của `StocktakeBlock` (đợt `DRAFT` phải ẩn số chênh lệch theo QĐ-B1) bằng liên kết tới `/stocktakes/{id}`.
- [ ] E2E: duyệt có chênh lệch (tồn khớp số đếm), duyệt không chênh lệch, người đếm tự duyệt bị từ chối, còn dòng chưa đếm, có hồi tố (nhập kho sau lúc đếm), đợt lớn (vài trăm dòng) không treo giao diện.

### 4.5S Bảo mật và an toàn dữ liệu trước production (đợt riêng, sau khi đóng 4.5, trước 4.6)
- [ ] S2: chuyển `stripPrices` vào `session-provider` (chạy khi vai trò đổi, xóa giá khỏi nháp khi hạ quyền, phủ toàn ứng dụng) + unit test. Chỉ ở web.
- [ ] S1: Backend từ chối `unitCost` của STAFF ở mọi trường hợp + test Backend. **Đụng Backend**: cần chủ dự án duyệt phương án riêng trước khi viết; baseline Backend 859 sẽ đổi và phải ghi rõ.
- [ ] **S3 (thêm ở 4.5f): Inventory Quantity Overflow Protection.** Tổng tồn SKU vượt Long.MAX làm hỏng `GET /api/inventory/stock` và cảnh báo của mọi SKU (`docs/77` mục 3d). Ưu tiên kiểm soát tổng tồn SKU trong giao dịch, kiểm tra đồng thời và dữ liệu hiện có; không chỉ đặt giới hạn `factor`. Đụng Backend: cần duyệt phạm vi riêng.
- [ ] Hồ sơ nghiệm thu riêng; **không triển khai production khi S1, S2, S3 chưa được nghiệm thu** (cập nhật `docs/65` mục 4 khi xong).
- Không gộp refactor `issue-form`/`waste-form` vào đợt này trừ khi chủ dự án duyệt riêng.

### 4.5f Tích hợp và đóng 4.5
- [x] **Bắt buộc (chuyển từ 4.5e):** (1) `STOCKTAKE_HISTORY_NEGATIVE`; (2) `IDEMPOTENCY_CONFLICT` thật qua giao diện; (3) đợt bị hủy ở nơi khác (`STATE_CONFLICT`); (4) người từng đếm bị ghi đè vẫn không được duyệt (403): **cả bốn E2E PASS** (18/18 E2E tích hợp PASS).
- [x] Spec tích hợp `zz-phase45-integration.spec.ts` (18 E2E: chuỗi I1-I3, phân quyền, replay/đồng thời, số lớn, đếm mù/nháp, bàn phím, tablet) PASS.
- [x] Rà soát tĩnh và hồi quy (`phase45-audit.test.ts`, `phase45-regression.test.tsx`); rà a11y thủ công: **chưa ghi nhận**.
- [x] `Test-Web.ps1` 1101/1101 và `Test-Full.ps1` 1960/1960 PASS trên commit sạch `e5986c9`. `CI` và `Web CI`: **PENDING** (chưa push).
- [x] Hồ sơ đóng và bàn giao sang 4.5S (S1, S2, S3): `docs/77`; `PROJECT_PROGRESS.md` đã cập nhật.

## 6. Test và tệp dự kiến chạm

- Mã mới (dự kiến): `lib/reversals.ts`, `lib/stocktakes.ts`, `components/documents/` (nút hành động, hộp lý do), `components/reversals/`, `components/stocktakes/`, trang `app/(app)/reversals`, `stocktakes`, `stocktakes/new`, `stocktakes/[id]`.
- Sửa mã cũ (cần Q12): `components/shell/nav.ts` (bỏ `batch` ở hai mục), `components/documents/document-detail.tsx`, `lib/documents.ts` nếu cần kiểu thêm; `breadcrumbsFor` cho trang mới.
- Test: unit cho `lib/*`, hộp thoại, máy trạng thái đếm; E2E với Backend thật (`zz-phase45-*.spec.ts`); cập nhật `ops/web-test-baseline.json` ở commit docs/baseline sau nghiệm thu, không trong commit mã.
- Không đổi: Backend, migration V1-V4, `docs/28`, allowlist, proxy, dependency, CI.
- Quy ước: test mới dùng database dùng một lần; không xóa, skip hay thu hẹp test cũ; báo cáo "đã có / thực chạy / PASS-FAIL-NOT RUN".

## 7. Điểm lệch tài liệu phát hiện khi đọc (báo cáo, chưa sửa)

- `PROJECT_PROGRESS.md` dòng "Cập nhật" ở đầu file còn ghi 17/12/2026 và chỉ nói tới 4.4b; bảng giai đoạn 04 (dòng "04 Admin Web") còn ghi 4.4b "chờ nghiệm thu `docs/57`" trong khi bảng đợt ghi 4.4b-4.4f COMPLETED.
- Mục "Bàn giao" cuối file vẫn trỏ "Phase 4.4: đọc trước `docs/53`", chưa trỏ `docs/65`.
- **Đã duyệt 18/12/2026 và đã sửa** trong commit docs của 4.5a (chỉ tài liệu, theo cải tiến D): đổi dòng "Cập nhật", dòng "04 Admin Web", mục "Bàn giao"; thêm ghi nhận Phase 4.4 COMPLETED, Phase 4.5 đang thực hiện và hàng 4.5a.

## 8. Rủi ro

| Rủi ro | Mức | Giảm thiểu |
|---|---|---|
| Đếm trùng hoặc mất số đếm do mất mạng giữa chừng | Cao | Q9: `requestId` theo ý định, khóa dòng khi chưa rõ, gửi lại cùng nội dung; E2E mất phản hồi |
| Đợt 2000 dòng làm chậm giao diện | Trung bình | Phân trang phía server cho dòng; chia trang phía web cho `adjustments`; E2E đợt vài trăm dòng |
| Người dùng duyệt nhầm do không thấy lệch tồn giữa lúc đếm và lúc duyệt | Trung bình | Hiện `systemQty` và `currentQty`; kết quả hiện `driftQty` |
| Web tự suy luận quyền "từng đếm" sai | Trung bình | Q8 và mục 3.4: không chặn ở web, hiển thị 403 của Backend |
| Hiển thị nhãn "Hủy" gây hiểu nhầm giữa từ chối và rút yêu cầu | Thấp | Q3 |
| Số lượng lớn mất chính xác | Thấp | Dùng đường `exact-json` đã nghiệm thu ở 4.4a |

## 9. Giới hạn của lượt lập kế hoạch này

- Chỉ đọc mã và tài liệu; chưa chạy `npm`, `Test-Web.ps1`, Gradle. Mức `size` tối đa của `GET /api/stocktakes/{id}` chưa xác nhận (mặc định 50); sẽ kiểm lại bằng mã Backend và E2E ở 4.5d.
- Claude không xem được `CI`/`Web CI`; trạng thái xanh của `f624d29` lấy từ `docs/65`.
- Chưa có kiểm tra bằng trình duyệt thật cho bất kỳ màn nào của 4.5.
