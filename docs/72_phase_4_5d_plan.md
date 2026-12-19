# Phase 4.5d: Kiểm kê, màn đếm (kế hoạch, ĐÃ DUYỆT; COMPLETED local 19/12/2026)

Ngày lập: 19/12/2026. Trạng thái: **ĐÃ DUYỆT 19/12/2026 10:29** (N0 giữ một đợt, N1-N16 theo mặc định, kèm 8 yêu cầu bổ sung ở mục 0). 4.5d: **COMPLETED local 19/12/2026** (chủ dự án nghiệm thu 12:48; commit mã `c4fea53`, `commitDirty=False`, RunId `20261219-123920-f7d0`; chưa push/CI); hướng dẫn và kết quả: `docs/73`. Nguồn: `docs/66` mục 3.3, 4, 4.1 và 5 (4.5d, QĐ-B1, Q7-Q10), `docs/28` mục 5.6, mã Backend `StocktakeService` (ghi số đếm), `StocktakeReader` (đọc đợt, lịch sử), `StocktakeController`, `StocktakeModel` (parser), và mã web hiện có (`document-detail.tsx`, `stocktake-list.tsx`, `use-draft`, `write-intent`, `allowlist.ts`). Đã clone `main` tại `23103a7` ("docs: accept 4.5c"). Chưa biên dịch, chưa chạy test nào trong lượt lập kế hoạch này.

Baseline lúc lập kế hoạch: Backend **859**, Web **714 unit / 197 E2E**. Baseline sau nghiệm thu 4.5d: **784 unit / 209 E2E**. 4.5e chưa làm.


## 0. Phê duyệt và yêu cầu bổ sung của chủ dự án (19/12/2026 10:29)
Đồng ý N0 (một đợt) và mặc định N1-N16. Yêu cầu bổ sung, đã áp dụng trong mã và test (`docs/73`):
1. **N2 đếm mù:** loại số hệ thống và chênh lệch **trước khi** vào cache, state, kho nháp hay thông báo lỗi; kiểm tra cả lịch sử đếm và `StocktakeBlock` của phiếu DRAFT; không chỉ xử lý lỗi `NOTE_REQUIRED`.
2. **N6 phân trang:** `summary` tính trên toàn đợt; không so `totalItems` của kết quả đang lọc SKU với tổng toàn đợt; dòng "vừa lưu" được giữ lại không làm sai tiến độ.
3. **N9 idempotency:** giữ đúng thân và `requestId` của mọi lần gửi chưa rõ; `requestId` mới chỉ khi bắt đầu ý định mới hoặc sau lỗi đã xác định cộng nội dung đã sửa.
4. **N10 tranh chấp:** phản hồi replay là bản chụp lần đếm cũ, không ghi đè số hiện hành mới hơn; luôn đối chiếu lại Backend.
5. **N13 đợt đã đóng:** khóa đếm mới nhưng vẫn hiện khu vực đối soát, kể cả khi bảng đếm đã ẩn.
6. Cảnh báo khi đăng xuất còn lần đếm chưa rõ kết quả; không âm thầm làm mất thông tin đối soát.
7. Duyệt sửa kỳ vọng test cũ liên quan đến đếm mù và cột "Thao tác", không làm yếu test.
8. Giữ nguyên Backend, migration V1-V4, API contract, allowlist, proxy, dependency và CI.

**Sai khác so với kế hoạch khi triển khai:** lịch sử đếm của một dòng mở bằng **hộp thoại** (Dialog có sẵn), không phải ngăn bên như kế hoạch viết; cùng nội dung và cùng cách đóng bằng bàn phím, ít mã mới hơn. Không có tệp `count-table.tsx`/`unlisted-table.tsx` riêng: hai bảng nằm trong `count-screen.tsx`.

## 1. Những điều tìm thấy khi đọc mã (sự thật, không phải đề xuất)

| # | Phát hiện | Hệ quả cho 4.5d |
|---|---|---|
| F1 | `POST /api/stocktakes/{id}/counts` `{requestId, lotId, unitId, enteredQty, note?}` (mọi vai trò, kể cả STAFF). 201 lần đầu; gửi lại cùng `requestId` + cùng người + cùng phiếu + cùng lô + **cùng số quy về đơn vị gốc**: 200 + `Idempotent-Replayed: true`, trả bản chụp lần đếm gốc, **kể cả khi đợt đã bị hủy hoặc đã duyệt**. Khác người/lô/số: 409 `IDEMPOTENCY_CONFLICT` | Gửi lại luôn an toàn về trùng lặp. Replay **không so ghi chú và không so đơn vị nhập** (chỉ so số gốc): đổi ghi chú mà giữ số thì phải coi là ý định mới (`requestId` mới), không dựa vào replay |
| F2 | Lỗi ghi: 404 (không phải đợt kiểm kê), 422 `VALIDATION_FAILED` (`lotId`, `unitId`, `enteredQty`: âm, quá 6 chữ số thập phân, quá 12 chữ số nguyên, **quy đổi ra đơn vị gốc không nguyên, không làm tròn**; `note` 3-200 ký tự), 422 `LOT_NOT_IN_SCOPE`, 422 `NOTE_REQUIRED`, 409 `STATE_CONFLICT` (đợt không còn DRAFT) | Web không tự quy đổi và không tự kiểm tra tính nguyên: Backend quyết định (yêu cầu của chủ dự án) |
| F3 | **`NOTE_REQUIRED` mang `extras: systemQty, countedQty, variance`.** Thân 201/200 của lần đếm (`Count`) cũng mang `systemQty`, `variance`, `variancePercent`. `GET /api/stocktakes/{id}` mang `systemQty`, `variance`, `variancePercent`, `currentQty` cho mọi vai trò. `unlistedLots[].currentQty` cũng vậy | Đếm mù (QĐ-B1) chỉ là quy ước giao diện, nhưng mọi con số này đều **đi qua web**. Phải có chốt chặn ở biên dữ liệu (N2), không chỉ "không vẽ ra" |
| F4 | `Line` chỉ giữ **một** số đếm hiện hành (lần ghi sau cùng, kèm `countedBy`, `countedAt`, `countCount`, `note` của lần đó). Lịch sử đầy đủ ở `GET /api/stocktakes/{id}/counts?lotId=&page=&size=` (mới nhất trước, có `superseded`, `source`, `note`) | "Số đã đếm" trên bảng là số của lần ghi sau cùng, **của bất kỳ ai**, kèm tên người đếm. Hai người đếm cùng một lô: cả hai lần đều vào lịch sử, dòng lấy lần sau (F6) |
| F5 | Bảng dòng sắp xếp ổn định `sku.code, hạn dùng (NULL cuối), lotId`; `size` mặc định 50, tối đa 100 (riêng kiểm kê mặc định 50); lọc `counted`, `skuId`, `hasVariance`; `summary` `{lines, counted, uncounted, withVariance}` tính trên **cả đợt**, không theo trang/lọc | Đối chiếu được `totalItems` với `summary` (N6). **Không** dùng `hasVariance` và không hiện `withVariance` |
| F6 | **Không có kiểm tra phiên bản lạc quan.** Hai lần đếm cùng lô: khóa SKU tuần tự hóa chúng, lần sau thắng, lần trước thành `superseded`. Backend không báo "người khác vừa đếm" | Web chỉ **phát hiện sau khi lưu** (so `countCount`/`countedBy`/`countedAt` với lúc người dùng bắt đầu nhập) và báo trung tính (N10). Không thể chặn từ phía web, và không đổi Backend |
| F7 | Lịch sử đếm không trả `requestId` của từng lần | Nút "Kiểm tra" khi chưa rõ kết quả **không thể chứng minh** lần gửi nào đã vào; chỉ cho thấy có/không có lần đếm của chính mình sau thời điểm gửi. Dùng lời trung tính như 4.5c; "Gửi lại đúng nội dung cũ" mới là cách chắc chắn (F1) |
| F8 | `unlistedLots` bị Backend cắt ở `unlistedLimit` (100), kèm `unlistedTotal` thật; sắp theo `sku.code, lotId` | Hiện rõ "còn n lô chưa hiện"; đếm xong các lô đã hiện thì tải lại sẽ lộ tiếp (N12). E2E cần > 100 lô sinh sau khi tạo đợt |
| F9 | Khối "Tóm tắt kiểm kê" của `/documents/{id}` (4.2c) hiện "Có chênh lệch" cả khi đợt còn `DRAFT` | **Vi phạm đếm mù hiện hành.** Phải sửa ở 4.5d (hệ quả (a) của QĐ-B1, `docs/66`). Ảnh hưởng test cũ: xem mục 8 |
| F10 | `GET /api/skus/{id}/units` (mọi vai trò, đã nằm trong allowlist) trả `[{id, code, factor}]`; `Line.sku.baseUnit` có sẵn | Đơn vị khác đơn vị gốc đọc theo SKU, chỉ khi người dùng mở bộ chọn đơn vị (N7), tránh N+1 cho cả trang |
| F11 | Allowlist đã có đủ 4 endpoint kiểm kê; không cần đổi | Không đổi allowlist/proxy |
| F12 | `Line.countedQty` và `Count.countedQty` là số nguyên đơn vị gốc (Long) | Đọc và hiển thị theo chính sách ID/số chính xác 4.4a (`exact-decode`), không qua `Number` khi vượt giới hạn an toàn |

## 2. Quyết định cần duyệt

Mỗi quyết định có mặc định khuyến nghị; trả lời "Đồng ý mặc định N1-N16" nếu không có ý kiến khác.

| # | Câu hỏi | Mặc định đề xuất | Phương án khác |
|---|---|---|---|
| N1 | Trang và đợt không còn DRAFT? | Trang mới `/stocktakes/{id}` (menu "Kiểm kê" vẫn trỏ `/stocktakes`; đường vào: cột "Đếm" ở danh sách, nút trên `/documents/{id}`). Đợt **DRAFT**: màn đếm. Đợt **CANCELLED/POSTED**: chỉ tiêu đề, trạng thái, `summary` (không có số chênh lệch), liên kết `/documents/{id}`; **không** bảng dòng (kết quả là việc của 4.5e). Trang mở cho mọi vai trò kể cả STAFF | Dựng sẵn chế độ chỉ xem bảng dòng cho đợt đã đóng: dư và dễ lộ số hệ thống trước khi 4.5e có màn riêng |
| N2 | Đếm mù thực thi thế nào? | **Chốt chặn ở biên dữ liệu:** một bộ đọc danh sách trắng (`toBlindStocktake`, `toBlindCount`, bỏ `extras` của lỗi `NOTE_REQUIRED`) chỉ giữ trường được phép; `systemQty`, `currentQty`, `variance`, `variancePercent`, `withVariance` **không bao giờ vào state, cache React Query, props hay DOM**. Test dùng số "mồi" đặc trưng trong phản hồi giả và khẳng định chúng không có trong DOM, cache, `sessionStorage`, thông báo lỗi. Ghi rõ trong tài liệu: **không phải bảo mật** (DevTools vẫn thấy phản hồi mạng), không quảng bá như bảo mật | Chỉ không vẽ các trường đó: đơn giản hơn nhưng một thay đổi sau này có thể vô tình hiện số |
| N3 | Danh sách `/stocktakes` và `StocktakeBlock`? | Giữ nguyên liên kết `#id` → `/documents/{id}` (không đổi test 4.5c). Thêm cột "Thao tác" với liên kết **"Đếm"** → `/stocktakes/{id}` cho hàng DRAFT. `StocktakeBlock` khi đợt DRAFT: chỉ Tổng dòng / Đã đếm / Chưa đếm, **bỏ "Có chênh lệch"**, thêm nút "Mở màn đếm"; khi POSTED/CANCELLED giữ nguyên như hiện nay | Đổi liên kết `#id` sang màn đếm: gọn nhưng đổi kỳ vọng test 4.5c |
| N4 | Cột của bảng đếm? | SKU (mã, tên), Lô (mã), Hạn dùng, **Đã đếm** (số + đơn vị gốc; "Chưa đếm" nếu chưa), Người đếm và giờ, Số lần đếm, ô nhập. Không có cột số hệ thống, tồn hiện tại, chênh lệch | Gộp "Người đếm/giờ" vào ngăn chi tiết: bảng gọn hơn nhưng khó thấy ai đếm trước |
| N5 | Bộ lọc? | Trạng thái đếm: **Tất cả** (mặc định) / Chưa đếm / Đã đếm; SKU theo mã chính xác (tra qua `findSkuByCode` có sẵn, mã không có trong đợt thì bảng rỗng kèm giải thích); trạng thái nằm trên URL (`?counted=&sku=&page=`) để tải lại không mất. Không có lọc chênh lệch | Mặc định "Chưa đếm": nhanh hơn khi đếm, nhưng không đối chiếu được tổng với `summary.lines` ngay |
| N6 | Phân trang và không bỏ sót lô? | `size=50` (Q7). Luôn hiện "Dòng a-b / tổng, trang x/y" từ `totalItems`. **Đối chiếu:** không lọc thì `totalItems` phải bằng `summary.lines`; lọc "Chưa đếm"/"Đã đếm" phải bằng `summary.uncounted`/`summary.counted`; lệch thì hiện cảnh báo "Số dòng không khớp (dữ liệu vừa đổi), hãy tải lại" và không hiện chữ "đã đủ". **Không** nói "Đã đếm xong" khi `uncounted = 0` mà `unlistedTotal > 0`. Không bao giờ coi trang đầu là toàn bộ; nút Trước/Sau và nhảy tới trang cuối; trang vượt `totalPages` (do dòng đổi) tự về trang cuối hợp lệ | Cuộn vô hạn / ảo hóa: đợt 2000 dòng cần nhiều mã hơn, phân trang đủ dùng (Q7) |
| N7 | Nhập số và đơn vị? | Ô số (`inputMode="decimal"`), theo **quy tắc nhập số hiện có của Nhập kho (4.4b)** (dấu phẩy thập phân vi-VN; xác nhận lại trong lúc làm, không tự đặt quy tắc mới); 0 hợp lệ; gửi đúng chữ số người dùng nhập bằng `stringifyExact` (không qua `Number`). Đơn vị mặc định là đơn vị gốc; "đơn vị khác" nạp `GET /api/skus/{id}/units` theo SKU khi người dùng mở bộ chọn, cache theo SKU. Web không quy đổi; lỗi không nguyên (422 `enteredQty`) hiện ngay dưới dòng | Nạp đơn vị cho cả trang ngay: tiện hơn nhưng tới 50 request; thêm cột "đơn vị" chiếm chỗ trên tablet |
| N8 | Ghi chú bắt buộc? | Theo Q8 đã duyệt: gửi không ghi chú; nếu `NOTE_REQUIRED` thì mở ô ghi chú ngay tại dòng với câu cố định "Số đếm chênh lệch đáng kể so với hệ thống, cần ghi chú 3-200 ký tự" (**không số**), giữ nguyên số vừa nhập. Người dùng cũng có thể mở ô ghi chú chủ động bất kỳ lúc nào (Backend nhận ghi chú dù không bắt buộc). Có ghi chú thì nội dung gửi đổi nên `requestId` mới (F1). Web chỉ kiểm độ dài 3-200 ở ô đã mở | Tự tính ngưỡng 10% ở web: đã loại ở Q8 |
| N9 | `requestId` và chưa rõ kết quả theo từng dòng? | Mỗi dòng một ý định riêng theo (đợt, lô), lưu trong `sessionStorage` khóa `si:count:<userId>:<stocktakeId>` (map `lotId` → `{input, intent, sent}`), dùng `write-intent` (`newIntent`/`prepareSend`/`settleFailure`) và `stringifyExact`. Chưa rõ kết quả: **khóa đúng dòng đó**, không sửa số/đơn vị/ghi chú, thanh trên cùng hiện "n dòng chưa rõ kết quả" với nút **"Kiểm tra"** rồi **"Gửi lại đúng nội dung cũ"** (từng dòng, và "Gửi lại tất cả" chạy **tuần tự**, không song song). Không tự thử lại. Tải lại trang: trạng thái, `requestId`, nội dung còn nguyên, không tự gửi. Đếm lại sau khi đã rõ là ý định mới. Đăng xuất xóa nháp như cơ chế `clearDrafts` hiện có | Giữ trạng thái chưa rõ ở bộ nhớ: mất khi tải lại, có thể đếm trùng khi mất mạng |
| N10 | Hai người đếm cùng lúc? | Hiện rõ số hiện hành, người đếm, giờ ngay trên dòng (người đếm lại biết mình đang ghi đè). Sau khi lưu, tải lại trang hiện tại; nếu `countCount` tăng nhiều hơn 1 so với lúc bắt đầu nhập, hoặc `countedBy`/`countedAt` của dòng không phải lần vừa lưu, hiện thông báo trung tính "Có người khác cũng đếm dòng này trong lúc bạn nhập; số hiện hành là số của lần ghi sau cùng, xem lịch sử" (không số hệ thống). **Không chặn ghi** (Backend không có kiểm tra phiên bản, F6) | Thêm khóa lạc quan ở Backend: ngoài phạm vi 4.5 và bị cấm đổi Backend |
| N11 | Lịch sử đếm của một dòng? | Ngăn bên (Esc đóng) mở bằng nút/phím trên dòng: `GET .../counts?lotId=&size=20`, mới nhất trước, phân trang; cột giờ, người đếm, số đếm (đơn vị gốc), ghi chú, nguồn, nhãn "Đã bị thay thế". **Không** hiện `systemQty`, `variance`, `variancePercent` (đã bỏ ở biên, N2) | Không có lịch sử trên giao diện: người duyệt 4.5e mất ngữ cảnh đếm lại |
| N12 | Lô chưa có dòng (`unlistedLots`)? | Bảng riêng phía trên, **không** hiện `currentQty`; tiêu đề "Còn **n** lô chưa có dòng" từ `unlistedTotal` (số thật); khi `unlistedTotal` lớn hơn số đã liệt kê ghi "đang hiện m trong n lô; đếm xong m lô này rồi bấm Tải lại để hiện tiếp". Mỗi lô có cùng ô nhập/đơn vị/ghi chú/ý định như dòng thường; đếm xong thì tải lại cả bảng dòng và bảng này | Chỉ cảnh báo, bắt tạo đợt mới (loại ở Q10) |
| N13 | Đợt đổi trạng thái khi đang đếm? | Mọi `STATE_CONFLICT` (hoặc tải lại thấy đợt không còn DRAFT) khóa toàn bộ ô nhập, hiện "Đợt kiểm kê không còn ở trạng thái đang kiểm" kèm liên kết `/documents/{id}`; **không xóa** nháp/trạng thái chưa rõ (Gửi lại vẫn dùng được và Backend replay theo F1). Làm mới khi quay lại tab; không polling định kỳ | Polling 30 giây: thêm tải, ít giá trị |
| N14 | Bàn phím và tablet? | Xem mục 4 (Enter lưu và nhảy dòng chưa đếm kế tiếp, ↑/↓ di chuyển, Esc hủy sửa, phím tắt lịch sử; ô chạm ≥ 44 px trên `pointer: coarse`, `enterkeyhint`, nút "Lưu" luôn hiện, không thao tác chỉ hover) | Chỉ bàn phím: tablet kho khó dùng |
| N15 | ID và số lớn? | Giữ chính sách 4.4a: `id`, `lotId`, `*Id` qua `safeId`; ID vượt `MAX_SAFE_INTEGER` thì dòng đó **không cho nhập** (thông báo `UNSAFE_ID`), không ép sang Number. `countedQty` đọc bằng chuỗi chữ số gốc (`literalsById`), không làm tròn | Ép Number: sai số với số lớn |
| N16 | Vai trò? | Mọi vai trò (OWNER, MANAGER, STAFF) mở và đếm; không có nút tạo đợt/duyệt ở màn này. Bị 403 từ Backend thì làm mới `me` và hiện lỗi, giữ nháp (như 4.5c) | Chặn STAFF: trái hợp đồng (`*`) |

Ngoài N1-N16, xin xác nhận một lựa chọn quy trình: **N0**: giữ 4.5d là **một đợt** (theo lộ trình `docs/66`) hay **tách** thành 4.5d1 (xem, lọc, phân trang, lô chưa có dòng, lịch sử, chỉ đọc) và 4.5d2 (ghi số đếm, chưa rõ kết quả, tranh chấp)? Mặc định **một đợt**; tách thì thêm một lần nghiệm thu nhưng giảm rủi ro trên màn rủi ro cao nhất của Phase 4.5.

## 3. Phạm vi và tệp

**Mới**
- `src/lib/stocktake-count.ts`: kiểu, bộ đọc danh sách trắng (N2), tham số lọc/phân trang, đối chiếu `summary` (N6), `countBody` (`stringifyExact`), ánh xạ lỗi (`NOTE_REQUIRED` không lấy `extras`, `LOT_NOT_IN_SCOPE`, `STATE_CONFLICT`, 422 theo trường).
- `src/lib/count-drafts.ts`: kho nháp theo dòng trong `sessionStorage` (N9).
- `src/components/stocktakes/count-screen.tsx` (khung, tóm tắt, thanh chưa rõ kết quả), `count-table.tsx`, `count-row.tsx` (ô nhập, đơn vị, ghi chú, trạng thái), `unlisted-table.tsx`, `count-history.tsx` (hộp thoại; xem mục 0).
- `src/app/(app)/stocktakes/[id]/page.tsx`.
- Test: `tests/unit/stocktake-count-*.test.tsx`, `tests/unit/stocktake-blind.test.ts`, `e2e/zz-phase45-stocktake-count.spec.ts`; trợ giúp E2E **chỉ thêm ở cuối** `e2e/support/backend.ts`.

**Sửa**: `shell/nav.ts` (đường dẫn `/stocktakes/{id}`), `documents/document-detail.tsx` (`StocktakeBlock`, F9), `stocktakes/stocktake-list.tsx` (cột "Thao tác").

**Không đổi:** Backend, migration V1-V4, API contract, allowlist, proxy, dependency, CI, `ops/web-test-baseline.json` (chỉ đổi khi chủ dự án nghiệm thu).

## 4. Bàn phím và tablet (N14)

| Thao tác | Hành vi |
|---|---|
| Enter trong ô số | Lưu dòng đó rồi chuyển tiêu điểm tới ô số của **dòng chưa đếm kế tiếp** trong trang; hết dòng chưa đếm trong trang thì giữ tiêu điểm và hiện "Hết dòng chưa đếm trong trang này" kèm nút sang trang kế (không tự lật trang) |
| ↑ / ↓ | Chuyển giữa các ô số mà không lưu |
| Esc | Hủy sửa dòng (khôi phục số đã lưu); đóng ngăn lịch sử nếu đang mở |
| Tab | Ô số → đơn vị → ghi chú → Lưu (thứ tự DOM, không `tabindex` dương) |
| Phím tắt lịch sử | Nút "Lịch sử" trên mỗi dòng (cũng là phím có thể tab tới); `Alt+H` khi tiêu điểm ở dòng |
| Dòng vừa lưu trong lúc đang lọc "Chưa đếm" | **Vẫn nằm trong bảng** (đánh dấu "vừa lưu") cho tới khi người dùng đổi lọc/trang/bấm Tải lại, để tiêu điểm và thứ tự không nhảy |
| Tablet (`pointer: coarse`) | Hàng cao ≥ 44 px, nút "Lưu" và "Lịch sử" luôn hiện, `inputMode="decimal"` và `enterkeyhint="next"` để phím Enter ảo gửi dòng, không thao tác chỉ có khi hover, tóm tắt tiến độ dính ở đầu trang, không đổi bố cục khi bàn phím ảo mở |
| Trợ năng | Mỗi ô có nhãn gồm mã SKU và mã lô; trạng thái lưu/lỗi trong vùng `role="status"`/`alert`; lỗi tại dòng gắn `aria-describedby` |

## 5. Xử lý lỗi (không số hệ thống ở bất kỳ nhánh nào)

| Lỗi | Hiển thị |
|---|---|
| Thành công 201/200 (replay) | Dòng cập nhật; replay ghi "Máy chủ đã nhận lần gửi trước, không ghi thêm" |
| 422 `NOTE_REQUIRED` | Mở ô ghi chú với câu cố định (N8); không số |
| 422 `VALIDATION_FAILED` (`enteredQty`, `note`, `unitId`, `lotId`) | Dưới ô tương ứng, nguyên văn `detail` của Backend |
| 422 `LOT_NOT_IN_SCOPE` | Dòng báo "Lô ngoài phạm vi đợt", nút Tải lại |
| 409 `STATE_CONFLICT` | Khóa màn (N13) |
| 409 `IDEMPOTENCY_CONFLICT` | "Mã yêu cầu đã dùng cho nội dung khác" + nút "Bỏ yêu cầu cũ, nhập lại" (có xác nhận như 4.5c) |
| 403 | Làm mới `me`, giữ nháp |
| 404 | "Không tìm thấy đợt kiểm kê" |
| Mất mạng/chưa rõ | Khóa dòng, N9 |

## 6. Kế hoạch kiểm thử

**Unit (mục tiêu khoảng 70-90 test mới; con số thật báo sau khi chạy)**
- Biên đếm mù: phản hồi giả chứa số mồi (ví dụ `systemQty: 987654`, `variance`, `currentQty`) ở `GET` đợt, `Count`, `unlistedLots`, `NOTE_REQUIRED.extras`: khẳng định không có trong DOM, trong cache React Query, trong `sessionStorage`, trong thông báo lỗi; không có cột/lọc chênh lệch; `hasVariance` không bao giờ được gửi; `StocktakeBlock` DRAFT không có "Có chênh lệch".
- Bảng: cột, URL ↔ bộ lọc, phân trang đúng `page/size`, **đợt 2000 dòng (40 trang)**: trang 1, trang giữa, trang cuối, trang vượt biên tự về trang cuối; `totalItems` ≠ `summary` thì cảnh báo; `uncounted = 0` nhưng `unlistedTotal > 0` thì không nói "đã xong"; lọc theo SKU (mã có/không có trong đợt).
- Ô nhập: 0 hợp lệ, số chính xác (không qua Number, ví dụ chuỗi 12 chữ số nguyên + 6 thập phân gửi đúng từng ký tự), đơn vị khác nạp `units` một lần/SKU, lỗi không nguyên hiện đúng dòng, ID không an toàn khóa dòng.
- Bàn phím: Enter lưu và nhảy dòng chưa đếm kế tiếp, hết trang, ↑/↓, Esc, dòng "vừa lưu" còn trong bộ lọc "Chưa đếm", thứ tự Tab.
- Ghi chú: `NOTE_REQUIRED` mở ô, câu cố định, giữ số nhập, thêm ghi chú đổi `requestId`, ghi chú 2/201 ký tự bị chặn.
- `requestId`/chưa rõ: một lần gửi = một POST, nhấn đôi = một POST, mất mạng khóa đúng dòng, Gửi lại byte-by-byte cùng `requestId`, tải lại giữ nguyên và không tự gửi, "Gửi lại tất cả" tuần tự, replay 200, sửa số khi chưa rõ bị chặn, đếm lại sau khi rõ = `requestId` mới, đợt hết DRAFT khi đang chưa rõ vẫn Gửi lại được.
- Tranh chấp: `countCount` tăng > 1 hoặc người đếm khác → thông báo trung tính; không chặn ghi.
- Lô chưa có dòng: không `currentQty`; `unlistedTotal` > liệt kê; đếm xong tải lại cả hai bảng.
- Lịch sử: mới nhất trước, `superseded`, phân trang, không số hệ thống.
- Đợt CANCELLED/POSTED: không có bảng dòng, có liên kết `/documents/{id}`; STAFF đếm được, không thấy nút tạo/duyệt.

**E2E** (trình duyệt thật + Backend thật; **tôi không chạy được trong sandbox, ghi NOT RUN**): đếm đúng một dòng; đếm lệch cần ghi chú (không số trong DOM); đếm 0; đếm lại và lịch sử; đếm theo thùng (quy đổi nguyên) và đơn vị không nguyên bị 422; hai người đếm cùng lô qua hai ngữ cảnh trình duyệt (lần sau thắng, lần trước `superseded`, thông báo xuất hiện); lô sinh sau khi tạo đợt (nhập kho rồi đếm từ bảng lô chưa có dòng); **đợt > 50 dòng** (26 SKU × 2 lô = 52 dòng, hai trang, không thiếu/không trùng so với đọc trực tiếp từ Backend); **> 100 lô chưa có dòng** (một SKU nhận 101 lô sau khi tạo đợt, `unlistedTotal` = 101, hiện đúng 100, đếm hết rồi tải lại thấy lô thứ 101); mất phản hồi khi Backend đã nhận (`route.fetch` rồi `abort`) rồi Kiểm tra và Gửi lại, đúng một lần đếm; mất phản hồi khi Backend chưa nhận; tải lại khi đang chưa rõ; đợt bị hủy trong lúc đang đếm (khóa màn); STAFF đếm được; phím Enter nhảy dòng; DOM không chứa số hệ thống (so với số đọc trực tiếp từ Backend). Trợ giúp mới: dựng đợt kèm nhiều lô, đếm trực tiếp qua API (`countDirect`), đọc dòng/lịch sử đúng từng chữ số.

**Giới hạn đã biết:** E2E đợt đúng 2000 dòng không thực tế (cần > 2000 lô thật): chỉ phủ bằng unit. Phản hồi mạng vẫn chứa số hệ thống (F3): đó là hạn chế đã được chủ dự án chấp nhận ở QĐ-B1, không phải lỗi của đợt này.

## 7. Quy trình B + C + D

- **B:** từng nhóm tệp, sau mỗi nhóm `tsc --noEmit` + `eslint --max-warnings=0` + test liên quan; `Test-Web.ps1 -Spec <spec>` chỉ là PARTIAL.
- **C:** commit mã (`feat(web): 4.5d stocktake counting`), `Test-Web.ps1` đầy đủ trên cây sạch (`commitDirty=False`) là bằng chứng nghiệm thu; CI không chặn đợt nhỏ.
- **D:** commit tài liệu (`docs/72` đã duyệt, `docs/73` hướng dẫn, `docs/66`, `PROJECT_PROGRESS.md`, `docs/43` nếu cần); baseline chỉ đổi khi nghiệm thu.
- Bàn giao: `Smart_Inventory_4.5d.zip` gồm `0001` (mã + test) và `0002` (tài liệu), kiểm chứng `git am` trên bản clone sạch. PASS và NOT RUN tách bạch. **Không tự đánh dấu COMPLETED.**
- Test cũ phải đổi kỳ vọng sẽ được nêu riêng trước khi nghiệm thu (mục 8).

## 8. Rủi ro và test cũ có thể bị ảnh hưởng

| Rủi ro | Xử lý |
|---|---|
| F9: `StocktakeBlock` bỏ "Có chênh lệch" cho đợt DRAFT | Test `documents.test.tsx` "kiểm kê: chỉ lấy phần tổng hợp" (chuỗi `Tổng dòng4Đã đếm3Chưa đếm1Có chênh lệch2`): cần xác minh đợt trong test là DRAFT hay POSTED khi triển khai; nếu DRAFT thì đổi **kỳ vọng** (không xóa/skip/nới) và báo chủ dự án. `e2e/documents.spec.ts` kiểm kê "đã duyệt" (POSTED) dự kiến không đổi |
| Thêm cột "Thao tác" ở `/stocktakes` | Test `stocktake-list.test.tsx` (4.5c) có thể kiểm tên cột; nếu có thì đổi kỳ vọng và báo |
| Ghi chú "Bảng đếm từng dòng sẽ có ở đợt 4.5d." trong `StocktakeBlock` | Đổi chữ; test nào kiểm chữ này sẽ đổi kỳ vọng và báo |
| Màn có nhiều request ghi song song/lẫn lộn trạng thái | Ý định theo từng dòng, gửi tuần tự cho "Gửi lại tất cả", tải lại sau mỗi lần lưu; unit + E2E nêu ở mục 6 |
| Trạng thái trên màn đếm lệch với Backend khi người khác đếm | Đối chiếu `summary` và thông báo trung tính (N6, N10); Backend vẫn là nguồn sự thật |
| Mạng kho chập chờn trên tablet | Khóa theo dòng, không tự thử lại, Gửi lại an toàn nhờ replay (F1) |

## 9. Tiêu chí nghiệm thu (checklist)

- [ ] Màn `/stocktakes/{id}` đúng N1: DRAFT đếm được; CANCELLED/POSTED không có bảng dòng.
- [ ] Đếm mù: không `systemQty`, `currentQty`, chênh lệch, `withVariance` ở DOM, cache, `sessionStorage`, lỗi; test mồi PASS; `StocktakeBlock` DRAFT không có "Có chênh lệch".
- [ ] Phân trang: không bỏ sót dòng (đối chiếu `totalItems` với `summary`), E2E > 50 dòng; unit 2000 dòng.
- [ ] Lô chưa có dòng: tổng thật, không `currentQty`, E2E > 100 lô sinh sau khi tạo đợt.
- [ ] Ghi chú: `NOTE_REQUIRED` không lộ số; ghi chú 3-200 ký tự.
- [ ] `requestId` từng lần đếm; một lần gửi = một ghi; mất phản hồi đã/chưa nhận, tải lại, Gửi lại đúng thân và `requestId`.
- [ ] Hai người đếm cùng lô: cả hai vào lịch sử, thông báo trung tính, không chặn.
- [ ] Lịch sử đếm lại (mới nhất trước, `superseded`).
- [ ] Bàn phím: Enter lưu và nhảy dòng chưa đếm, ↑/↓, Esc, Tab; tablet: mục tiêu ≥ 44 px, nút luôn hiện.
- [ ] Số chính xác và ID theo 4.4a.
- [ ] STAFF đếm được; đợt hết DRAFT khóa màn nhưng giữ thông tin đối soát.
- [ ] Backend, migration, API contract, allowlist, proxy, dependency, CI không đổi; test cũ chỉ đổi kỳ vọng đã được duyệt.
- [ ] Baseline Backend 859; Web ≥ 714 unit / 197 E2E cộng test mới; `Test-Web.ps1` đầy đủ PASS, `commitDirty=False`.
- [ ] Chủ dự án xác nhận COMPLETED (tôi không tự đánh dấu).
