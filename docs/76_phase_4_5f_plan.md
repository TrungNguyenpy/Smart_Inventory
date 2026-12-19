# Phase 4.5f: Tích hợp và đóng Phase 4.5 (kế hoạch ĐÃ DUYỆT kèm 7 điều chỉnh, đang triển khai)

Ngày lập: 19/12/2026. Trạng thái: **ĐÃ DUYỆT P0-P15 kèm 7 điều chỉnh của chủ dự án (19/12/2026 14:13); 4.5f COMPLETED local 19/12/2026 16:06** (commit `e5986c9`; kết quả, lịch sử fix1-fix5 và bàn giao S1-S3 ở `docs/77`). Số E2E tích hợp thực tế: **18** (bản đầu ghi 19 là nhầm). Chưa triển khai 4.5S. Mục 0 bên dưới ghi 7 điều chỉnh và các chỗ chúng thay thế nội dung cũ; khi mâu thuẫn, mục 0 thắng.

Baseline hiện hành: Backend **859**, Web **833 unit / 221 E2E**. Bốn đợt 4.5a-4.5e đã COMPLETED local; kiểm tay trình duyệt/tablet của cả năm đợt **chưa được ghi nhận**; `CI` và `Web CI` của các commit 4.5 chưa được ghi nhận trong hồ sơ.

## 0. Bảy điều chỉnh đã duyệt (thắng nội dung cũ nếu mâu thuẫn)

1. **P1:** gói 4.5f không sửa `src/`. Nếu gặp lỗi nghiệp vụ, quyền, toàn vẹn dữ liệu hoặc hồi quy, báo cáo và chờ duyệt riêng việc sửa; không đóng Phase 4.5 khi còn lỗi nghiêm trọng.
2. **P2 idempotency:** ghim requestId bằng `addInitScript` được chấp nhận; xung đột phải thật ở Backend (không mock 409); đợt phải còn DRAFT trước khi gửi; kiểm thân POST thật để chứng minh UUID ghim là requestId đích; requestId không tự đổi; tồn và sổ cái không có biến động thừa. (Ghi chú triển khai: `submitApprove` gọi `uuid()` hai lần liên tiếp qua `newIntent()` và `prepareSend`; kết quả bắt buộc vẫn được xác nhận bằng chính thân POST, và ca kiểm tra này là bằng chứng.)
3. **P5 sổ cái:** đọc MỌI trang lô (kể cả lô hết tồn, `hasStock=false`) và biến động; so bằng số nguyên/BigInt, không Number; so trước/sau theo ID, số lượng, chứng từ, lô; thao tác nghiệp vụ thất bại không ghi sổ và không tạo audit thành công ngoài dự kiến.
4. **P7 64 bit:** xem F7/P7 đã sửa.
5. **P8 đếm mù/cache/nháp:** kiểm DOM/cache sau khi từ đối chiếu quay về màn đếm, khi đổi quyền và khi đăng xuất; tách nháp chưa rõ `approve:<id>` khỏi thông tin replay `approved:<id>`; không đòi sessionStorage rỗng khi còn metadata replay hợp lệ; sau hoàn tất không còn nháp chưa rõ, không lưu phản hồi duyệt đầy đủ; đăng xuất xóa dữ liệu phiên.
6. **P10:** 44 CSS px, hai hướng tablet, bàn phím, bẫy tiêu điểm, trả tiêu điểm, Enter/Esc; không tự ghi PASS mục thủ công/cảm ứng thật.
7. **Nghiệm thu và đóng:** bốn E2E của 4.5e là bắt buộc; Backend giữ 859; baseline Web 833/221 chỉ nâng theo kết quả nghiệm thu thật; Test-Web và Test-Full phải PASS trên cùng một commit sạch; phân biệt COMPLETED local và COMPLETED toàn giai đoạn; CI/Web CI ghi PENDING nếu chưa có bằng chứng; S1/S2 vẫn chặn production và chuyển sang 4.5S (không triển khai ở đây).


## 1. Những điều tìm thấy khi đọc mã (sự thật, không phải đề xuất)

| # | Phát hiện | Hệ quả cho 4.5f |
|---|---|---|
| F1 | `STOCKTAKE_HISTORY_NEGATIVE` đã có công thức dựng dữ liệu ở Backend (`StocktakeApprovalIT`, test "an adjustment that makes a past stock level negative…"): lô tồn 100; đếm 50 kèm ghi chú (delta -50); sau lúc đếm xuất 80; nhập thêm 100 (tồn hiện tại 120, không âm); duyệt → 409. `worstPoint` chạy tổng chạy theo `occurred_at` rồi `id`, chèn điều chỉnh tại `counted_at`; mốc xuất 80 cho running = 100 - 50 - 80 = -30. **Phải nhập thêm sau khi xuất** để tồn hiện tại không âm, nếu không `post_document` bị chặn bằng lỗi khác. Đếm lại lô làm `counted_at` dời về hiện tại nên duyệt được | E2E dựng đúng công thức bằng helper có sẵn (`issueDirect`, `receiveLot` vào đúng lô) |
| F2 | `IDEMPOTENCY_CONFLICT` của duyệt chỉ xảy ra khi `requestId` đã gắn với payload khác (lý do khác, người khác, hoặc loại thao tác khác: `idem.find != null` ở đường tạo). `lib/uuid.ts` dùng `crypto.randomUUID` khi có (localhost có), nên E2E có thể ghim `requestId` bằng `page.addInitScript` mà **không sửa mã sản phẩm** | Dựng xung đột thật: gọi API với `requestId` R (người/lý do khác hoặc thao tác khác), rồi để giao diện sinh đúng R. Không sửa `sessionStorage` bằng tay |
| F3 | Thứ tự kiểm tra duyệt ở Backend: vai trò → replay → trạng thái → **người từng đếm** → pre-V2 → INCOMPLETE → RETROACTIVE → HISTORY_NEGATIVE. Đợt bị hủy trước khi duyệt (lần gửi đầu, `requestId` mới) trả `STATE_CONFLICT`; người từng đếm (kể cả số bị ghi đè) trả 403 `PERMISSION_DENIED`, lần gửi đầu bị phân loại "từ chối", hộp giữ lý do, nháp không thành "chưa rõ" | Hai ca E2E còn lại có kỳ vọng xác định; thêm khẳng định tồn và sổ cái không đổi |
| F4 | Rào cản đảo sau kiểm kê (`checkStocktakeBarrier`): chặn đảo phiếu gốc P khi có đợt kiểm kê **POSTED** có dòng `counted_at >= P.postedAt` trên SKU có biến động của P (`STOCKTAKE_CONFLICT`, `extras.stocktakeIds`). Đợt kiểm kê POSTED không đảo được (`REVERSAL_NOT_ALLOWED`). Đợt DRAFT hoặc CANCELLED không chặn | Chuỗi tích hợp: nhập → đếm → duyệt → đảo phiếu nhập bị chặn; ngược lại đảo phiếu xuất sau duyệt vẫn được (nếu không vi phạm rào cản) |
| F5 | Hủy đợt kiểm kê (4.5a) giữ dữ liệu đếm, giải phóng SKU khỏi đợt; một SKU chỉ nằm trong một đợt DRAFT (`STOCKTAKE_SKU_BUSY`) | Chuỗi: hủy đợt rồi tạo đợt mới cùng SKU phải thành công; đếm/duyệt đợt đã hủy bị `STATE_CONFLICT` |
| F6 | Đọc sổ cái từ E2E không cần Backend/allowlist mới: `GET /api/inventory/lots` (tồn theo lô) và `GET /api/inventory/movements` (biến động), cả hai có trong allowlist; `auditCount` có sẵn | Bất biến sổ cái kiểm bằng API có sẵn: tồn từng lô = tổng `qtyDelta` của lô; số bản ghi `APPROVE` đúng một; không tồn âm |
| F7 (ĐÃ SỬA) | `enteredQty` giới hạn 12 chữ số nguyên, scale 6 (`QuantityMath.MAX_INTEGER_DIGITS`, `MAX_SCALE`). Nhưng `factor` của đơn vị là bigint (chỉ cần >= 2, `SkuService.unitViolations`) và `toBaseQty` chỉ đòi tích số nguyên trong 63 bit. Nên **lượng đơn vị gốc vượt 2^53 tới Long.MAX tạo được hợp lệ** (1 đơn vị có hệ số lớn). Lời khẳng định cũ "không thể vượt 2^53" là SAI. Giới hạn đã chấp nhận: chứng từ có ID 16+ chữ số không mở được trang chi tiết (Q13 của `docs/66`) | E2E dùng giá trị lớn nhất Backend thực sự nhận (2^53+1 và Long.MAX qua đơn vị hệ số lớn). Không tuyên bố E2E phủ toàn miền 64 bit; giá trị vượt Long chỉ có unit test với chuỗi giả lập |
| F8 | `Test-Full.ps1` chạy `Test-All.ps1` (Backend, hiện 859) rồi `Test-Web.ps1` (cả hai trên cùng checkout, mỗi phần một tiến trình riêng), ghi `summary.json`; Backend FAIL vẫn chạy phần web; thoát 0 khi cả hai PASS | "Cùng commit sạch" = `git status` rỗng, một lần chạy `Test-Full.ps1` trên đúng commit nghiệm thu; ghi RunId, commit, `commitDirty=False` của cả hai phần |
| F9 | CI: `ci.yml` (migration hash, Gradle, Test-All) và `web.yml` (lint, typecheck, unit, build, E2E). Hồ sơ nghiệm thu 4.5a-4.5e đều ghi "NO RUN (chưa push)"; chủ dự án báo đã push và đồng bộ sau 4.5e nhưng **chưa báo kết quả CI** | Hồ sơ đóng chỉ ghi `CI`/`Web CI` xanh khi chủ dự án cung cấp số lần chạy và commit; không tự suy ra |
| F10 | Không có thư viện kiểm truy cập tự động (không `axe`, không thêm dependency được). Playwright 1.66 có `toMatchAriaSnapshot`, `getByRole`, bàn phím và `setViewportSize` | Rà truy cập bằng khẳng định vai trò/nhãn/thứ tự Tab và cây ARIA bằng công cụ có sẵn; phần cảm ứng thật vẫn phải do người kiểm |
| F11 | Điểm còn mở chuyển sang 4.5S/đợt riêng: S1 (Backend từ chối `unitCost` của STAFF), S2 (`stripPrices` vào `session-provider`), refactor gộp `issue-form`/`waste-form` (R6), ID 16+ chữ số (Q13), đề xuất Backend trả `adjustments` ở GET (drift sau tải lại, `docs/75` mục 8) | Ghi vào hồ sơ đóng, không làm trong 4.5f |

## 2. Quyết định cần duyệt (khuyến nghị mặc định ở cột giữa)

| # | Câu hỏi | Khuyến nghị mặc định | Nếu không đồng ý |
|---|---|---|---|
| P0 | Chia đợt? | **Một đợt 4.5f, hai bước:** (1) spec tích hợp và bốn ca bắt buộc cùng test tĩnh/unit của rà soát (patch `0001`, chỉ test và, nếu cần, helper E2E); (2) rà soát và hồ sơ đóng (patch `0002` tài liệu). Nghiệm thu bằng `Test-Web.ps1` rồi `Test-Full.ps1` trên **cùng commit sạch**. B + C + D như 4.5e | Tách 4.5f-1 (E2E) và 4.5f-2 (rà soát/đóng): thêm một vòng nghiệm thu |
| P1 | Có sửa mã sản phẩm không? | **Mặc định không.** 4.5f chỉ thêm test, helper E2E ở cuối `support/backend.ts`, tài liệu. Nếu rà soát (P8-P10) phát hiện lỗi thật: **báo cáo kèm đề xuất, chờ duyệt riêng** trước khi sửa (đúng quy tắc dự án), không sửa im lặng, không gộp vào patch 0001 | Cho phép sửa lỗi nhỏ ngay trong 4.5f: nhanh hơn nhưng trộn sửa lỗi với đóng giai đoạn |
| P2 | Hai ca HISTORY_NEGATIVE và IDEMPOTENCY_CONFLICT qua giao diện (bắt buộc 1, 2) | **HISTORY_NEGATIVE:** dựng theo F1 (lô tồn 10; đếm 5 kèm ghi chú; xuất 8; nhập thêm 10 vào đúng lô; tồn hiện tại 12). Duyệt qua giao diện: hộp hiện đúng tiêu đề "Điều chỉnh làm tồn lịch sử âm", tên SKU/lô tra từ dữ liệu toàn đợt (không đoán theo vị trí), `at` và `running` nguyên văn Backend, hộp giữ lý do; tồn, số `APPROVE`, đợt DRAFT không đổi; đếm lại lô qua màn đếm rồi duyệt thành công (running dương). **IDEMPOTENCY_CONFLICT:** ghim `requestId` R bằng `addInitScript`; trước đó API ghi R cho thao tác khác (duyệt một đợt khác bằng cùng R hoặc cùng đợt với lý do khác bởi tài khoản khác); giao diện nhận 409, giữ "chưa rõ" kèm câu `IDEMPOTENCY_TEXT`, **không tự đổi `requestId`** (đọc kho nháp xác nhận R giữ nguyên sau tải lại), "Bỏ yêu cầu cũ" cần tích rồi mới có `requestId` mới và duyệt được | Chỉ unit test (như hiện nay): không đạt yêu cầu bắt buộc |
| P3 | Hai ca còn lại (bắt buộc 3, 4) | **Đợt bị hủy ở nơi khác:** mở màn đối chiếu, hủy đợt bằng API (OWNER), bấm duyệt: hộp báo `STATE_CONFLICT` với liên kết sang kết quả/trạng thái, không còn nút duyệt sau làm mới, tồn không đổi, không `APPROVE`; thêm biến thể duyệt đợt đã POSTED bởi người khác. **Người từng đếm bị ghi đè:** A đếm lô X; B (khác) đếm lại X ghi đè; A (MANAGER) mở `/review` và duyệt: 403 `PERMISSION_DENIED` hiển thị nguyên văn `detail`, đợt còn DRAFT, tồn không đổi, nháp không thành "chưa rõ"; B cũng bị chặn; người thứ ba duyệt được | Bỏ biến thể phụ: ít test hơn |
| P4 | Chuỗi tích hợp xuyên suốt | `zz-phase45-integration.spec.ts`, **ba chuỗi** (mỗi chuỗi tự dựng dữ liệu, nhiều người dùng): **I1** Nhập kho (API) → tạo đợt (UI, OWNER) → STAFF đếm (UI, có lô sinh sau khi tạo đợt) → MANAGER đối chiếu và duyệt (UI) → khẳng định tồn mỗi lô, điều chỉnh, kết quả (tồn lúc đếm, trước duyệt, drift) khớp Backend → yêu cầu đảo phiếu nhập (UI) bị chặn `STOCKTAKE_CONFLICT` với liên kết tới đợt; đợt POSTED không có nút đảo/duyệt lại. **I2** Xuất kho (API) sau khi duyệt → yêu cầu đảo (UI, MANAGER A) → người yêu cầu không tự duyệt được → MANAGER B duyệt đảo → tồn về lại, `APPROVE` đúng một cho mỗi phiếu. **I3** Hủy: hủy yêu cầu đảo nháp ("Rút yêu cầu"/"Từ chối"), hủy đợt kiểm kê đang đếm (số đếm còn trong lịch sử, SKU được giải phóng) rồi tạo đợt mới cùng SKU, đếm và duyệt thành công. Mỗi chuỗi kết thúc bằng kiểm bất bản biến sổ cái (P5) | Một chuỗi dài duy nhất: ít thiết lập, nhưng một lỗi che hết các bước sau |
| P5 | Bất biến sổ cái, phân quyền, idempotency, chống ghi trùng | Helper mới ở cuối `support/backend.ts`: `ledgerInvariants(skuIds)` đọc `GET /api/inventory/lots` và `/movements` (qua allowlist hiện có): tồn từng lô = tổng `qtyDelta`; không lô âm; không movement bị sửa/xóa (số bản ghi chỉ tăng, các bản ghi cũ giữ nguyên `id` và `qtyDelta` giữa hai lần đọc); số `APPROVE`/`CANCEL`/`REVERSAL` đúng. Phân quyền theo ma trận (STAFF, MANAGER, OWNER) cho: tạo đợt, đếm, duyệt, hủy, yêu cầu/duyệt đảo, bằng gọi API thật **và** kiểm hiện/ẩn nút. Idempotency: replay cùng `requestId` của đếm, duyệt, yêu cầu đảo và duyệt đảo không tạo thêm bản ghi (đếm `stock_movements` và audit trước/sau); đồng thời: hai người duyệt cùng đợt và hai người duyệt cùng phiếu đảo, đúng một thành công | Chỉ kiểm tồn cuối: bắt được ít lỗi hơn |
| P6 | Quy mô và tính xác định của E2E | Mỗi test độc lập (tài khoản, SKU, tiền tố riêng, như 4.5c-4.5e); `expect.poll`, không `waitForTimeout`, không nới timeout; ngoại lệ duy nhất có sẵn là test đợt lớn của 4.5e. Dự kiến **14-18 E2E mới** (4 ca bắt buộc + 3 chuỗi + ma trận quyền + replay/đồng thời + hai ca bàn phím/khung nhìn của P10) | Giảm còn 8-10 E2E bằng cách gộp: nhanh hơn nhưng ít tách lỗi |
| P7 (ĐÃ SỬA) | Hai E2E biên: (a) hệ thống 9007199254740998 (2^53+5), đếm 1 đơn vị BIG hệ số 9007199254740993, biến động -5; (b) hệ thống 9223372036854775807 (Long.MAX), đếm 1 đơn vị BIG2 hệ số 9223372036854775802, biến động -5. Đối chiếu chữ số ở bảng đối chiếu, kết quả và sau tải lại; so Backend bằng BigInt; DOM không có dạng mũ. Nếu Backend từ chối dữ liệu biên ở bước dựng, đó là phát hiện cần báo cáo, không tự hạ giá trị. Rà tĩnh `tests/unit/phase45-audit.test.ts`: không `Number(`/`parseFloat(`/`parseInt(` trên trường số lượng trong mã kiểm kê. Vượt Long chỉ unit test | Bỏ E2E biên: mất bằng chứng chữ số thật qua Backend |
| P8 | Rà soát đếm mù, cache, nháp (R1-R8 của `docs/64`, cập nhật cho 4.5) | Báo cáo **chỉ đọc + test**, mỗi mục kèm bằng chứng (đường dẫn mã hoặc tên test): (1) đếm mù: test tĩnh nhóm `count-*` không import `stocktake-review`/`stocktake-approve`, khóa cache tách, DOM màn đếm không có số hệ thống sau khi đã mở đối chiếu và kết quả (E2E I1); (2) cache: truy vấn đối chiếu `gcTime: 0`, bị hủy/xóa khi rời màn, khi mất quyền, khi đăng xuất; (3) nháp: chỉ `sessionStorage` theo tab, khóa gắn tài khoản, đăng xuất xóa, không lưu phản hồi duyệt đầy đủ, không có bí mật (liệt kê mọi khóa `si:draft:*` sau chuỗi I1-I3 và khẳng định tập khóa mong đợi, rỗng khi hoàn tất); (4) R7 đối chiếu allowlist với mọi đường gọi web của 4.5 (không thừa, không thiếu); (5) R3 khóa gửi hai lần cho mọi nút ghi của 4.5 | Rà bằng mắt, không test: nhanh, không có bằng chứng lặp lại |
| P9 | Chốt giới hạn đã chấp nhận | Hồ sơ đóng liệt kê: đếm mù là quy ước giao diện không phải bảo mật; drift sau tải lại chỉ có khi còn `requestId` trong tab; ID 16+ chữ số không mở được chi tiết; Backend không có kiểm tra lạc quan khi hai người đếm cùng dòng; tra tên lỗi tối đa 20 trang; vượt 2^53 chỉ unit; **S1, S2 chặn production** | Không ghi: hồ sơ thiếu |
| P10 (ĐÃ SỬA) | **Tự động:** E2E bàn phím (Tab/Shift+Tab giữ tiêu điểm trong hộp, Enter, Esc trả tiêu điểm về nút mở) cho hộp duyệt, hộp đảo, hộp hủy; màn đếm (Enter, mũi tên, Esc, Alt+H); tablet 768x1024 và 1024x768 với `hasTouch`+`isMobile`: mục tiêu chính của màn đếm >= **44 CSS px** (nhất quán 4.5d, tiêu chí thiết kế nội bộ, không phải chứng nhận truy cập), không cuộn ngang trang, hộp duyệt nằm trong khung nhìn. Nếu không đạt: báo cáo trước khi sửa mã sản phẩm. **Thủ công (không tự ghi PASS):** cảm ứng thật, bàn phím ảo, trình đọc màn hình | Chỉ thủ công |
| P11 | Kiểm tay | Gộp checklist kiểm tay còn mở của `docs/67`, `docs/69`, `docs/71`, `docs/73`, `docs/75` thành **một checklist duy nhất** trong hồ sơ đóng (mục theo vai trò OWNER/MANAGER/STAFF và theo máy: PC, tablet). **Tôi không tích mục nào**; chủ dự án ghi kết quả. Đóng 4.5 không bắt buộc đã kiểm tay hết nhưng hồ sơ ghi rõ mục nào chưa làm | Bắt buộc kiểm tay xong mới đóng: chặt hơn, chậm hơn |
| P12 (ĐÃ SỬA) | Hồ sơ đóng ghi `CI`/`Web CI` theo số lần chạy và commit chủ dự án báo. Không có bằng chứng thì ghi **PENDING/chưa xác minh** (không ghi NO RUN mặc định sau khi đã push). Không coi giai đoạn COMPLETED khi CI đỏ | Bỏ yêu cầu CI |
| P13 | Nghiệm thu và baseline | (1) Áp patch 0001 trên cây sạch; (2) spec riêng `zz-phase45-integration.spec.ts` (PARTIAL); (3) `Test-Web.ps1` đầy đủ trên cây sạch; (4) **`Test-Full.ps1` trên cùng commit sạch** (Backend phải giữ 859, web theo baseline mới); (5) chủ dự án báo RunId, rồi tôi giao patch docs/baseline nghiệm thu thay patch 0002. Baseline Web nâng theo số test thực tế sau nghiệm thu (ước tính: unit +10-20, E2E +14-18); Backend 859 không đổi | Chỉ `Test-Web`: không đáp ứng yêu cầu "cùng commit" |
| P14 | Hồ sơ đóng và bàn giao 4.5S | `docs/77_phase_4_5_closing_and_4_5S_handover.md` (mẫu `docs/65`): tóm tắt 4.5a-4.5f, bảng bằng chứng theo đợt, danh sách đổi kỳ vọng test cũ (nếu có), giới hạn đã chấp nhận (P9), hạng mục còn mở S1, S2 và điều kiện vào 4.5S (S2 chỉ web; **S1 đụng Backend, cần duyệt phương án riêng**, baseline Backend 859 sẽ đổi), thứ tự đọc cho đoạn chat 4.5S. Cập nhật `PROJECT_PROGRESS.md`, `docs/66` (đóng 4.5), `docs/65` mục 4 chỉ khi 4.5S xong (không đổi ở 4.5f) | Gộp vào `docs/76`: ít tệp hơn nhưng khó đọc khi bàn giao |
| P15 | Ngoài phạm vi | Không đổi Backend, migration V1-V4, API contract, allowlist, proxy, dependency, CI. Không làm 4.5S, S1, S2, refactor R6, sửa route ID 16+ chữ số, đề xuất Backend trả `adjustments` ở GET. Không đổi kỳ vọng test cũ (nếu buộc phải đổi: nêu riêng trước, như các đợt trước) | |

## 3. Phạm vi thay đổi (dự kiến)

Mới: `e2e/zz-phase45-integration.spec.ts`; test tĩnh/unit của rà soát ở `tests/unit/` (dự kiến một tệp, ví dụ `phase45-audit.test.ts`: guard số chính xác mở rộng, tập khóa nháp mong đợi, tách import đếm mù, đối chiếu allowlist với đường gọi); `docs/76` (bản duyệt), `docs/77` (hồ sơ đóng, ở patch tài liệu).
Sửa: `e2e/support/backend.ts` (**chỉ thêm ở cuối**: `ledgerInvariants`, `readMovements`, `pinRequestId` và helper dựng HISTORY_NEGATIVE nếu cần), `PROJECT_PROGRESS.md`, `docs/66`, `ops/web-test-baseline.json` (chỉ ở patch nghiệm thu).
Không sửa mã trong `src/` (P1).

## 4. Rủi ro và cách giảm

| # | Rủi ro | Giảm |
|---|---|---|
| R1 | Dữ liệu E2E sai như 4.5d, 4.5e (quy tắc ghi chú, tồn nguyên, thứ tự chụp `systemQty`) | Đối chiếu công thức từ `StocktakeApprovalIT` (F1); chỉ dùng số đếm 9/10/11 hoặc đếm kèm ghi chú; **nhớ `systemQty`/`variance` là null trước lần đếm đầu** (4.5e fix1); dùng `expect.poll` sau mỗi thao tác Backend; báo trước là spec chưa chạy ở sandbox |
| R2 | Ghim `requestId` bằng `addInitScript` ảnh hưởng mọi lần sinh UUID trên trang | Ghim chỉ cho lần gọi đầu rồi trả về hàm gốc; hoặc bao `randomUUID` một lần; test khẳng định R đã dùng đúng một lần |
| R3 | Đảo phiếu bị chặn bởi `STOCKTAKE_CONFLICT` hay `INSUFFICIENT_STOCK` ngoài ý (dữ liệu chuỗi I1, I2) | Mỗi chuỗi dùng SKU riêng; kiểm điều kiện trước (mốc `postedAt` so với `counted_at`) bằng đọc Backend trước khi khẳng định giao diện |
| R4 | Rà soát phát hiện lỗi sản phẩm | P1: báo cáo và chờ duyệt; nghiệm thu 4.5f có thể kèm danh sách lỗi mở thay vì sửa |
| R5 | `Test-Full.ps1` lâu, cần Docker/Gradle/Postgres; sandbox của tôi không chạy được | Ghi NOT RUN ở sandbox; chủ dự án chạy; hồ sơ không tuyên bố PASS thay |
| R6 | Ngưỡng cảm ứng 44px là tiêu chí thiết kế nội bộ | Ghi nguyên số đo; không tô thành chuẩn |
| R7 | Spec dài, nhiều người dùng, dễ flaky | Mỗi test độc lập, không phụ thuộc thứ tự, không dùng chung SKU; không đổi `retries`/timeout |

## 5. Kế hoạch kiểm thử

**Unit/tĩnh (jsdom, vitest):** guard số chính xác mở rộng (không `Number(`/`parseFloat`/`parseInt` trên `QUANTITY_KEYS` và ID ngoài thư viện exact); import đếm mù; tập khóa nháp mong đợi và khóa gắn tài khoản; mọi `fetch` đến `/api` trong mã web thuộc allowlist và mọi mục allowlist của 4.5 có đường gọi (R7); các nút ghi của 4.5 khóa khi `busy`/`unresolved` (R3).

**E2E (Backend thật, Postgres dùng một lần), dự kiến:**
1. HISTORY_NEGATIVE qua giao diện, rồi đếm lại và duyệt thành công (P2).
2. IDEMPOTENCY_CONFLICT qua giao diện, không tự đổi `requestId`, "Bỏ yêu cầu cũ" rồi duyệt (P2).
3. Đợt bị hủy ở nơi khác trước khi duyệt; đợt POSTED duyệt lại (P3).
4. Người từng đếm có số bị ghi đè: 403, cả hai người đếm bị chặn, người thứ ba duyệt được (P3).
5. I1 chuỗi nhập → kiểm kê → duyệt → đảo bị chặn (P4).
6. I2 chuỗi xuất → đảo hai người (P4).
7. I3 chuỗi hủy (rút yêu cầu đảo, hủy đợt, tạo lại đợt) (P4).
8. Ma trận quyền ba vai trò cho mọi thao tác ghi của 4.5 (P5).
9. Replay và đồng thời của đếm, duyệt kiểm kê, yêu cầu và duyệt đảo (P5).
10. Giá trị biên tới Long.MAX (P7 đã sửa).
11. Bàn phím: màn đếm, hộp duyệt, hộp đảo/hủy (P10).
12. Khung nhìn tablet hai hướng (P10).
13-18. Biến thể phụ (duyệt đợt đã POSTED, đảo khi lô đã dùng, mất phản hồi sau duyệt đảo, khóa tài khoản/hạ quyền giữa chừng theo `docs/66` 4.5f, tải lại giữa lúc đếm, tập khóa nháp rỗng sau khi hoàn tất).

Mỗi chuỗi kết thúc bằng `ledgerInvariants`. **Số liệu kỳ vọng** (ước, chưa cam kết): unit +10-20, E2E +14-18.

**Bằng chứng nghiệm thu:** `tsc`, `eslint --max-warnings=0 src e2e tests`, vitest toàn bộ ở sandbox của tôi (Node 22, `toolchain.test.ts` lỗi như baseline); E2E, `Test-Web.ps1`, `Test-Full.ps1`, `next build`, kiểm tay chỉ chủ dự án chạy: NOT RUN ở sandbox.

## 6. Tiêu chí nghiệm thu
- [ ] Bốn ca bắt buộc có E2E riêng PASS: `STOCKTAKE_HISTORY_NEGATIVE`, `IDEMPOTENCY_CONFLICT` qua giao diện, đợt bị hủy ở nơi khác trước khi duyệt, người từng đếm bị ghi đè vẫn không được duyệt.
- [ ] Ba chuỗi tích hợp I1-I3 PASS, mỗi chuỗi giữ bất biến sổ cái (tồn lô = tổng biến động, không lô âm, không movement bị sửa, đúng một bản ghi `APPROVE`/`CANCEL`/phiếu đảo).
- [ ] Ma trận phân quyền, replay và đồng thời PASS; không có hai lần ghi từ một ý định.
- [ ] Rà soát (P8) có báo cáo kèm bằng chứng cho từng mục; không có lỗi mở nào chưa được ghi, hoặc lỗi mở được chủ dự án quyết định riêng.
- [ ] Bàn phím và tablet: phần tự động PASS; phần thủ công ghi đúng "đã kiểm"/"chưa kiểm", không tự tích.
- [ ] `Test-Web.ps1` và `Test-Full.ps1` PASS trên **cùng commit sạch** (`commitDirty=False`), Backend 859 giữ nguyên.
- [ ] Không đổi Backend, migration V1-V4, API contract, allowlist, proxy, dependency, CI; không đổi `src/` (P1); không xóa, skip hay làm yếu test cũ.
- [ ] Hồ sơ đóng `docs/77` và cập nhật `PROJECT_PROGRESS.md`, `docs/66`; bàn giao 4.5S; chỉ ghi COMPLETED khi chủ dự án xác nhận; `CI`/`Web CI` ghi theo số liệu được báo.
- [ ] Bàn giao: `Smart_Inventory_4.5f.zip` (patch 0001 test + helper, patch 0002 tài liệu, hướng dẫn PowerShell, bảng PASS/NOT RUN), sau nghiệm thu `Smart_Inventory_4.5f_acceptance.zip` với một patch tổng hợp.

## 7. Câu hỏi cần chủ dự án chốt
Mặc định: duyệt P0-P15 theo cột khuyến nghị. Ba điểm tôi muốn anh xem kỹ:
- **P1:** 4.5f không sửa `src/`; lỗi tìm thấy khi rà soát sẽ được báo cáo và chờ duyệt riêng.
- **P2:** dựng `IDEMPOTENCY_CONFLICT` bằng cách ghim `requestId` qua `addInitScript` (không sửa mã sản phẩm, không sửa `sessionStorage` bằng tay).
- **P10:** đã chốt 44 CSS px (xem mục 0).

## 8. Kết quả thực hiện (ghi sau nghiệm thu)
- Hai sửa mã sản phẩm được duyệt như ngoại lệ có kiểm soát của P1 (19/12/2026 14:57): làm mới trạng thái đợt sau `STATE_CONFLICT`; trả tiêu điểm của `Dialog`/`ConfirmDialog`. Chi tiết `docs/77` mục 3c.
- P7: hai E2E số lớn (2^53+5 và Long.MAX) PASS; ca Long.MAX phát hiện khoảng hở Backend về tổng tồn SKU, chuyển thành S3 (`docs/77` mục 3d). Fixture đã được chỉnh (fix5); khoảng hở Backend chưa sửa.
- P10: mục tiêu cảm ứng 44 CSS px và bàn phím đã có E2E tự động PASS; kiểm tay/cảm ứng thật vẫn chưa ghi nhận.
- P12: `CI`/`Web CI` PENDING cho tới khi chủ dự án push và báo kết quả.
