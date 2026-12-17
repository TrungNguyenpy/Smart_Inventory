# Phase 4.3e: Bàn giao Tích hợp và nghiệm thu Phase 4.3

Trạng thái: **COMPLETED 17/12/2026 (Phase 4.3 đã đóng).** LOCAL ACCEPTANCE PASS và CI xanh trên commit nghiệm thu chính thức `25b6eaa` (mục 10). Hồ sơ đóng giai đoạn và bàn giao sang 4.4: `docs/53`. Không làm Phase 4.4 trong chat này.
Nền: `origin/main` = `eda02b0`. Kế hoạch đã duyệt: `docs/51` (E1-E11 mặc định, kèm điều chỉnh 17/12/2026). Baseline đang có hiệu lực: Backend `Test-All` 859, Admin Web **384 unit / 91 E2E** (`ops/web-test-baseline.json` giữ nguyên cho tới khi nghiệm thu).

## 1. Những gì đã làm

| Hạng mục | File | Ghi chú |
|---|---|---|
| Sửa B12 (hook) | `admin-web/src/components/data/use-list-params.ts` | API công khai không đổi (`values, page, active, setFilter, setPage, reset`). Các lần ghi liên tiếp dựng từ **lần ghi gần nhất** chứ không từ ảnh chụp URL cũ; `reset()` không đổi URL thì không gọi `router.replace` |
| Sửa B12 (ô lọc) | `admin-web/src/components/data/filter-bar.tsx` | API công khai không đổi. `SearchInput`/`DateFilter`: hủy bộ đếm khi URL đổi từ bên ngoài, phân biệt tiếng vọng của chính ô (đến muộn/sai thứ tự) với thay đổi bên ngoài; "Xóa lọc" hủy lần gõ đang chờ và xóa ô |
| Sửa W1 (đọc số chính xác) | `src/lib/exact-json.ts` (mới, v3), `src/lib/raw-fetch.ts` (mới), `src/lib/skus.ts`, `src/lib/documents.ts`, `src/components/inventory/sku-detail.tsx`, `src/components/documents/document-detail.tsx`, `src/components/documents/document-tables.tsx` | Tái sử dụng cơ chế B5 cho trang tồn kho; thêm `fetchDocumentExact` + `scanRawLineFactors` cho dòng hàng của phiếu. **v3:** `scanRawNumbers`, `scanRawUnitFactors`, `scanRawLineFactors` đều đọc bằng bộ phân tích JSON nghiêm ngặt `exact-json.ts` (thay biểu thức chính quy trên văn bản thô); `unitFactorText`/`lineFactorText` không bao giờ trả số đã làm tròn như thể chính xác; `applySku` đọc lại nguyên văn khi phản hồi ghi có số có thể đã làm tròn. `fetchSkuExact` giữ hành vi, nay dùng chung `fetchJsonText`. `apiFetch` không đổi |
| Test hồi quy W1 | `admin-web/tests/unit/exact-factors.test.tsx` (mới, 7 test), `admin-web/tests/unit/exact-json.test.ts` (mới, v3, 24 test) | |
| Test hồi quy B12 | `admin-web/tests/unit/list-params.test.tsx` (mới, 19 test) | Không sửa `data.test.tsx` (git diff rỗng) |
| Lớp bảo vệ phụ | `admin-web/tests/unit/guards.test.ts` (mới, 4 test) | Chỉ là lớp phụ, không thay test hành vi và review mã |
| Test tích hợp E2E | `admin-web/e2e/phase43-integration.spec.ts` (mới, 9 test) | Dùng helper sẵn có, không sửa `e2e/support/backend.ts` |
| Tài liệu | `docs/51` (trạng thái "đã duyệt"), `docs/52` (file này), `docs/43` (chỉ sửa mục 10: khóa cache người dùng và khóa `sku-exact`), `PROJECT_PROGRESS.md` | |

Không đổi: Backend, migration V1-V4, database schema, API contract, dependency (`package.json`, lockfile), allowlist, proxy, CI workflow, `ops/web-test-baseline.json`, `data.test.tsx`. Không thêm dependency.

## 2. B12: nguyên nhân gốc và cách sửa

Ba lỗi đã tái hiện bằng test tạm trong sandbox (đã xóa), nay là test hồi quy:

1. **Ghi từ ảnh chụp URL cũ.** `replace()` dựng query từ `useSearchParams()` của lần render trước. `reset()` rồi `setFilter("q","moi")` ngay từ `?q=cu&role=OWNER` ghi `/x` rồi `/x?q=moi&role=OWNER` (bộ lọc `role` sống lại). Sửa: hook giữ danh sách "đã ghi, URL chưa về"; lần ghi sau dựng từ lần ghi gần nhất còn hiệu lực (hết hạn sau 2 giây).
2. **Bộ đếm gõ không bị hủy khi URL đổi từ ngoài.** Gõ `abc`, URL đổi sang `khac` (Back, "Xóa lọc") thì sau 300 ms `onChange("abc")` vẫn bắn. Sửa: effect theo `value` hủy bộ đếm khi giá trị không phải tiếng vọng của chính ô.
3. **Tiếng vọng đến muộn ghi đè chữ đang gõ.** Gõ `ab` (đã gửi), gõ tiếp `abc`, URL về `ab` thì ô lùi về `ab`. Sửa: ô nhớ các giá trị đã gửi; URL trả về giá trị đã gửi là tiếng vọng, không ghi đè.

Trạng thái chờ bị bỏ khi: URL đổi sang giá trị lạ (Back/Forward/liên kết), đổi `pathname`, gỡ hook, hoặc quá 2 giây. Không có trạng thái "URL chờ" sống sót sau điều hướng.

### Kiểm tra hồi quy B12 (sandbox, đã chạy)

| Kiểm tra | Kết quả |
|---|---|
| `list-params.test.tsx` trên mã mới | 19/19 PASS |
| `data.test.tsx` (không sửa) trên mã mới | 6/6 PASS |
| Hoàn tác mã sửa (về `eda02b0`), chạy lại `list-params.test.tsx` | **10 test FAIL**, 8 PASS (các case không phụ thuộc lỗi: hết hạn, đổi trang, gỡ hook, Back/Forward, gõ liên tục, rời trang, "Xóa lọc rồi gõ ngay" ở mức ô) |
| Bỏ `userId` ở một lệnh ghi SKU, chạy `guards.test.ts` | 1 FAIL đúng chỗ, khôi phục lại thì 4/4 PASS |
| Bỏ bản sửa W2 (`sent.remember("")` khi "Xóa lọc"), chạy `list-params.test.tsx` | 1 FAIL ("Xóa lọc rồi gõ ngay TRƯỚC khi URL kịp về"), khôi phục thì 19/19 PASS |
| Đưa lại bộ quét bằng biểu thức chính quy cho `scanRawLineFactors` và bỏ chặn số không an toàn ở `unitFactorText`, chạy `exact-json` + `exact-factors` | 5 FAIL đúng chỗ (tên chứa `{}`, thứ tự trường đảo, object khác có `id`/`factor`, `fetchDocumentExact`, `unitFactorText`), khôi phục thì PASS |
| Hoàn tác W1 ở 3 chỗ hiển thị (bảng dòng hàng, hệ số và tồn tối thiểu ở trang tồn kho), chạy `exact-factors.test.tsx` | 3 FAIL đúng chỗ, khôi phục thì 7/7 PASS |

Các case bao phủ yêu cầu bổ sung: nhiều lần cập nhật URL liên tiếp; phản hồi đến muộn/sai thứ tự; Back/Forward; reset khi URL không đổi (không `router.replace`, không để lại trạng thái chờ); điều hướng/gỡ khi bộ đếm đang chờ; ô theo URL ngoài; `DateFilter` tương đương. Ghi chú trung thực: hai case "phản hồi sai thứ tự" và "Xóa lọc rồi gõ ngay" ở mức ô vẫn PASS trên mã cũ do cách giả lập; chúng giữ lại như hành vi phải bảo toàn, còn lỗi 1 được chứng minh bằng case hook "Xóa lọc rồi nhập ngay" và E2E (chạy ở Windows).

## 3. Test tích hợp E2E (9 test, `phase43-integration.spec.ts`)

1. B12 trên `/skus`: lọc NCC + tìm, "Xóa lọc", gõ ngay mã mới (không chờ URL): URL/kết quả chỉ còn bộ lọc mới.
2. B12: gõ liên tục có độ trễ, giữ trọn giá trị cuối trong ô và URL.
3. Hành trình: NCC -> tạo SKU qua form (chọn NCC) -> thêm đơn vị -> chi tiết SKU và `/inventory/{id}`; ngừng NCC vẫn giữ liên kết SKU.
4. Hệ số `9007199254740993` nguyên chữ số ở chi tiết SKU và **trang tồn kho `/inventory/{id}` (W1)**; tồn tối thiểu nhất quán ở chi tiết SKU và form sửa.
5. Ma trận STAFF: menu, trang quản lý bị chặn, ghi trực tiếp qua BFF (SKU, NCC, người dùng) bị Backend 403.
6. Ma trận MANAGER: ghi danh mục được; `/users` bị chặn; ghi người dùng 403.
7. Ma trận OWNER (tài khoản OWNER thứ hai `createOwnerAccount()`, không đụng OWNER khởi tạo): đủ menu, ghi được.
8. MANAGER bị hạ STAFF: tải lại thì cột "Giá nhập / ĐVT" biến mất, `/api/auth/me` trả STAFF.
9. Nháp không lọt giữa các tài khoản trong cùng tab: đăng xuất hỏi "Còn bản nháp chưa gửi", xóa nháp, tài khoản khác không thấy nháp.

**Chưa chạy lại E2E sau bản v3** (sandbox không có Backend/PostgreSQL): chỉ `playwright test --list` (100 test, đủ 91 + 9), `tsc`, `eslint`. Lần chạy thật trước (`4ebd`): 3 FAIL, nguyên nhân và cách xử lý ở mục 5.1. Locator bám các test đã chạy xanh ở 4.3a-4.3d nhưng test mới có thể cần chỉnh khi chạy thật; nếu FAIL do locator thì chỉ sửa test.

## 4. Số test

| | Baseline hiện hành | Sau 4.3e v3 (đếm trong sandbox) |
|---|---|---|
| Unit (test case Vitest) | 384 | **445** (+19 `list-params`, +4 `guards`, +7 `exact-factors`, +31 `exact-json`) |
| E2E (test case Playwright) | 91 | **100** (+9; không đổi so với v2) |
| Backend `Test-All` | 859 | 859 (không đổi) |

Lịch sử số đếm: bản đầu (`4ebd`) 406 unit; v2 414 unit; v3 445 unit (+31 ở `exact-json.test.ts`, tính cả các case tham số hóa của `it.each`; test `scanRawLineFactors` ở `exact-factors.test.tsx` được sửa kỳ vọng theo hành vi mới nên không đổi số lượng). `Test-Web.ps1` đếm mục unit lệch +1 so với số test case (như các đợt trước). Baseline mới (kỳ vọng 445/100) chốt từ số thực của báo cáo nghiệm thu, không hạ, không làm yếu test cũ. **Baseline đã chốt 445/100 sau nghiệm thu local (mục 10); Backend 859.**

## 5. Rà soát R1-R8

Mức đã rà: đọc mã, grep toàn `src`, test hành vi hiện có và test mới, đối chiếu từng mục `docs/43` (5.4). Không có công cụ tự động đối chiếu tài liệu với mã.

| # | Chủ đề | Đã làm | Kết quả | Mức | Cần duyệt riêng |
|---|---|---|---|---|---|
| R1 | Ma trận quyền | Test E2E 5-8 (UI + BFF trực tiếp), `roles.spec`, `security.spec`, `users.spec` | Khớp `docs/29` mục 4: STAFF chỉ đọc, MANAGER ghi danh mục, chỉ OWNER quản lý người dùng; Backend từ chối 403 khi UI bị vượt | Không lỗi | Không |
| R2 | Bảo mật | Đọc `proxy-handler.ts`; grep `dangerouslySetInnerHTML/innerHTML/eval` (0); storage; `console.*` | Ghi chỉ qua proxy kiểm Origin + `X-SI-User` khớp subject token; log chỉ mã dò và loại lỗi; `localStorage` 0 chỗ, `sessionStorage` chỉ `draft-store.ts` (từ chối khóa password/token/secret/authorization). `X-SI-User` chỉ là ngữ cảnh chống nhầm tài khoản ở BFF, **không thay xác thực/phân quyền của Backend** | Không lỗi | Không |
| R3 | Độ chính xác số | `sku-numbers`, `sku-units`, `exact-factors` tests, E2E 4; rà mọi chỗ hiển thị hệ số (mục 5.3) | Chi tiết SKU và form sửa (4.3b/4.3c) đúng nhờ B5. **Tìm thấy W1**: trang tồn kho (4.2a) và bảng dòng hàng của phiếu (4.2b) đọc hệ số qua `Number` nên làm tròn khi hệ số > 2^53. Đã sửa ở v2 và hoàn thiện ở v3 (W4, W5; đã duyệt riêng 17/12/2026), có test hồi quy. Còn lại: mục O4 | Trung bình (đã sửa) | Đã duyệt |
| R4 | Cache | `query-client.ts` (xóa cache khi đổi phiên), `applyX`/invalidate sau ghi, test `session-role`, E2E 8-9 | Đổi tài khoản xóa cache; sau ghi cập nhật chi tiết và vô hiệu danh sách; đổi vai trò cần tải lại/làm mới để ẩn dữ liệu giá nhập (có test E2E 8) | Không lỗi | Không |
| R5 | Form so với `docs/43` | Đối chiếu từng mục (5.4); mọi form/dialog ghi dùng `classifyFailure`; không `useMutation`; `refreshRoleOnForbidden` ở các form/chi tiết/dialog 4.3 | Hành vi khớp; chỉ lệch tài liệu ở mục 10 (khóa cache người dùng), đã sửa `docs/43` | Thấp (tài liệu) | Không |
| R6 | Kết quả ghi chưa rõ | Ma trận thao tác x nhánh: NCC, SKU, đơn vị, khóa/mở, người dùng (tạo, họ tên, vai trò, khóa, đặt lại mật khẩu) đều có test "mất phản hồi" ở unit và/hoặc E2E; không tự gửi lại; đặt lại mật khẩu cho gửi lại thủ công sau xác nhận | Đủ bao phủ theo `docs/43` mục 6; không có tự retry ghi | Không lỗi đã biết | Không |
| R7 | Trạng thái và truy cập | Lỗi/tải/rỗng dùng chung `ErrorState/LoadingState`, `role=status/alert` ở 18 file; test axe/aria hiện có | Nhất quán; không thêm | Không lỗi đã biết | Không |
| R8 | Tài liệu | `PROJECT_PROGRESS.md`, `docs/36`, `docs/42`, `docs/43`, `docs/50` | Cập nhật hàng 4.3e; sửa `docs/43` mục 10; `docs/36` và baseline cập nhật ở commit docs sau nghiệm thu | Thấp | Không |

### 5.1 Lỗi web ngoài phạm vi đã duyệt (một danh sách để duyệt một lần)

**Không phát hiện** lỗi web nào khác ngoài B12 trong phạm vi rà ở bảng trên. Nếu nghiệm thu chạy thật lộ lỗi mới, sẽ gom vào danh sách này để duyệt một lần, không sửa lẻ.

**Phát hiện từ lần chạy `Test-Web` đầu tiên (`20261217-135748-4ebd`, 3 FAIL E2E, đã xử lý ở bản sửa lần 2):**

| Mã | Nội dung | Xử lý |
|---|---|---|
| W1 | `/inventory/{id}` (4.2a) hiển thị hệ số quy đổi (và tồn tối thiểu) qua `Number`, nên `9007199254740993` bị làm tròn (sai chữ số cuối). Chi tiết SKU và form sửa (4.3c) đúng. Rà tiếp thấy cùng lỗi ở cột "Hệ số" của bảng dòng hàng trong chi tiết phiếu (4.2b). **Lỗi hiển thị thật, ngoài phạm vi ban đầu; chủ dự án duyệt sửa 17/12/2026** | **Đã sửa (v2, hoàn thiện ở v3)** bằng cơ chế B5 (đọc văn bản JSON gốc) qua bộ phân tích JSON nghiêm ngặt (v3): `fetchSkuExact` cho trang tồn kho, `fetchDocumentExact` (`factorText` theo `id` dòng) cho dòng hàng. Khóa cache riêng `["inventory","sku-exact",id]`. Unit `exact-factors.test.tsx` (7 test, 3 test FAIL khi hoàn tác) và E2E 4 khôi phục assertion `1 siêu = 9.007.199.254.740.993 ml` ở trang tồn kho |
| W2 | Lỗi của chính bản sửa B12 lần 1: "Xóa lọc" rồi gõ ngay trước khi URL xóa lọc kịp về, URL về sau hủy luôn chữ mới gõ | Đã sửa: bấm "Xóa lọc" ghi nhận `""` là tiếng vọng của chính lần bấm; thêm test unit "Xóa lọc rồi gõ ngay TRƯỚC khi URL kịp về" (FAIL khi bỏ sửa, PASS khi có) |
| W3 | `skus.spec.ts` "nhân viên chỉ đọc" FAIL không do mã: Backend sắp SKU theo mã, trang 20 dòng; các SKU mới của 4.3e đẩy `NV-...` ra khỏi trang đầu của `/skus` không lọc | Không sửa test cũ. Mã SKU trong `phase43-integration.spec.ts` mang tiền tố `ZZ-` để xếp cuối |

Số test sau v3: unit 445, E2E 100 (mục 4).

**Bổ sung v3 (chủ dự án yêu cầu 17/12/2026):**

| Mã | Nội dung | Xử lý |
|---|---|---|
| W4 | `scanRawLineFactors` (v2) dùng biểu thức chính quy: phụ thuộc thứ tự trường, không đọc được dòng có tên SKU chứa `{` `}`, rơi về `Number` đã làm tròn. `scanRawNumbers` và `scanRawUnitFactors` dùng cùng kiểu quét thô, có rủi ro tương tự (khớp nhầm trong object lồng nhau, phụ thuộc thứ tự trường của đơn vị) | **Đã sửa:** `lib/exact-json.ts` là bộ phân tích JSON nghiêm ngặt giữ nguyên văn số; cả ba hàm đọc từ cây phân tích, chỉ từ đúng vị trí (`units[]`, `lines[]`, trường gốc), không phụ thuộc thứ tự trường, khoảng trắng, dấu nháy thoát hay ngoặc trong chuỗi. Văn bản sai cú pháp ném `SyntaxError`, không trả giá trị đoán. Không thêm dependency |
| W5 | Fallback hiển thị số đã làm tròn như thể chính xác: `unitFactorText` rơi về `String(unit.factor)`; bản ghi vừa ghi (`exactFromParsed`) có thể mang số đã làm tròn từ `response.json()`; bảng dòng hàng rơi về `factor` | **Đã sửa:** `unitFactorText` và `lineFactorText` chỉ dùng số đã phân tích khi là số nguyên an toàn, nếu không hiển thị "—"; `applySku` làm mới chi tiết SKU để đọc lại nguyên văn khi phản hồi ghi có số có thể đã làm tròn (hệ số, tồn tối thiểu, MOQ, quy cách đặt hàng ≥ 2^53, mức tiêu thụ ≥ 10^15). Trong khoảnh khắc chờ đọc lại, trường bị đánh dấu không chính xác vẫn chặn PUT như trước |

### 5.2 Quan sát cần duyệt riêng (chỉ ghi nhận, KHÔNG sửa)

| Mã | Nội dung | Vùng | Đề xuất |
|---|---|---|---|
| O1 | Allowlist của proxy (`docs/28`) đã chứa các endpoint ghi của Phase 4.4+ (phiếu, kiểm kê, đảo phiếu, import...) dù UI chưa dùng; người đã đăng nhập có thể gọi qua BFF. Backend phân quyền thật; `allowlist.test.ts` đối chiếu với tài liệu | Allowlist/proxy | Giữ nguyên; chỉ xem lại khi vào 4.4 nếu muốn chỉ mở dần |
| O2 | Khóa tài khoản chặn request kế tiếp nhưng không thu hồi token; đổi mật khẩu không đóng phiên cũ; mở lại có thể làm token chưa hết hạn dùng lại | Backend (JWT) | UI đã cảnh báo đúng; chỉ ghi nhận cho giai đoạn bảo mật sau |
| O3 | API 4.3 không có idempotency (`docs/42` F1) nên kết quả chưa rõ phải kiểm tra thủ công | Backend/API | Đã xử lý ở UI; không đổi |
| O4 | Các số nguyên 64 bit khác ở màn hình 4.2 (số lượng tồn, `enteredQty`, `baseQty`, `qtyDelta`, `unitCost`...) vẫn đi qua `Number`: giá trị > 2^53 sẽ bị làm tròn | Web 4.2 (không phải Backend) | **Vấn đề phải xử lý trước khi triển khai nghiệp vụ liên quan trong Phase 4.4** (nhập/xuất/hủy/kiểm kê hiển thị và gửi số lượng). Không mở rộng sửa O4 trong 4.3e (chủ dự án quyết định 17/12/2026). Có thể tái sử dụng `exact-json.ts` |

### 5.3 Rà soát các vị trí hiển thị hệ số (W1)

| Vị trí | Nguồn dữ liệu | Trạng thái |
|---|---|---|
| `skus/sku-detail.tsx` "Đơn vị tính" | `fetchSkuExact` + `unitFactorText` | Đúng từ 4.3c |
| Hộp xác nhận và xem trước ở `add-unit-dialog.tsx` | Số do người dùng nhập (≤ 15 chữ số) | Đúng |
| `inventory/sku-detail.tsx` "Đơn vị quy đổi", "Tồn tối thiểu" | Trước: `apiFetch` + `Number`. Nay: `fetchSkuExact` | **Đã sửa (W1)** |
| `documents/document-tables.tsx` cột "Hệ số" (chi tiết phiếu, cả phiếu gốc ở yêu cầu đảo) | Trước: `Number`. Nay: `fetchDocumentExact` → `factorText` | **Đã sửa (W1)** |
| `alerts/alert-list.tsx`, `documents/document-list.tsx`, `document-tables.tsx` (tra tên SKU) | Chỉ đọc mã/tên SKU, không hiển thị hệ số | Không liên quan |
| `Sku.units` ở `lib/inventory.ts` | Kiểu dữ liệu, chỉ còn dùng cho các trang chỉ đọc mã/tên | Không hiển thị hệ số |

Từ v3, `scanRawLineFactors` đọc bằng bộ phân tích JSON: đúng với tên SKU chứa `{` `}` hoặc dấu nháy thoát, mọi thứ tự trường, nhiều dòng có hệ số lớn (test `exact-json.test.ts`). Dòng không có chữ gốc và hệ số không an toàn hiển thị "—", không hiển thị số làm tròn.

### 5.4 Đối chiếu `docs/43`

Mức đối chiếu: đọc từng mục của `docs/43` và kiểm bằng grep/đọc mã/test hiện có; không có công cụ tự động. Kết quả:

| Mục `docs/43` | Nội dung | Kết quả |
|---|---|---|
| 2 | Phân loại idempotent, cách kiểm tra bằng đọc lại | Khớp: mọi thao tác ghi 4.3 có nhánh kiểm tra đọc lại; đặt lại mật khẩu không có (đúng quy ước) |
| 3.1-3.3 | Ô là chuỗi, `dirty`, khởi tạo form sửa một lần, trình tự gửi, `userId` bắt buộc, không tự thử lại | Khớp: `guards.test.ts` kiểm `userId`; không `useMutation`; không tự retry |
| 3.4 | Gợi ý không chặn (tên NCC gần trùng, nhóm hàng, "Để trống = xóa") | Khớp theo grep chuỗi giao diện ở form NCC/SKU; có test từng đợt |
| 3.5 | Kiểm tra thay đổi đồng thời khi PUT | Khớp: E2E `skus.spec` "người khác sửa trong lúc đang sửa" |
| 4 | Ánh xạ lỗi RFC 9457 | Khớp theo `classifyFailure`/`splitErrors`; các nhánh 401/403/409/422/5xx có test |
| 5 | Chống gửi lặp, trạng thái | Khớp (cờ `busy` ref, `loading`, khóa ô) |
| 6 | Kết quả chưa rõ | Khớp; ma trận thao tác x nhánh có test (R6) |
| 7 | Xác nhận | Khớp nội dung đã kiểm ở E2E/unit từng đợt (tạo SKU, thêm đơn vị, khóa/mở, đổi vai trò, đặt lại mật khẩu, thao tác với chính mình) |
| 8 | Rời form chưa lưu; Back/Forward không cảnh báo (giới hạn đã chấp nhận) | Khớp; `use-unsaved-changes.ts` ghi rõ không dùng `popstate` |
| 9 | Nháp | Khớp; E2E 9 kiểm nháp không lọt giữa tài khoản và xóa khi đăng xuất; `guards.test.ts` kiểm khóa nhạy cảm bị từ chối |
| 10 | Cache và khóa | **Lệch tài liệu, đã sửa `docs/43`:** mã dùng `["users"]` cho người dùng, không phải `["catalog","users"]`; thêm khóa `["inventory","sku-exact",id]` (W1) |
| 11 | Hết phiên, đổi tài khoản, đổi quyền | Khớp (`discardRoleScopedData`, `refreshRoleOnForbidden`); E2E 8 |
| 12 | Mật khẩu | Khớp: không vào nháp/storage/URL; `utf8Length`; `autoComplete="new-password"`; `guards.test.ts` |
| 13 | Nhập số | Khớp (`INT64_UI_MAX` = 15 chữ số, chỉ dấu phẩy); hiển thị chính xác nay đúng ở mọi vị trí hệ số (5.3) |
| 14 | Phân quyền giao diện | Khớp: `RequireRole`, `canManageCatalog`, `isOwner`; ma trận E2E 5-7; `src/proxy.ts` chỉ kiểm cookie |
| 15 | Cấu trúc mã đề xuất | Ghi chú: mô tả đề xuất ban đầu, cấu trúc thực tế có khác tên file (ví dụ `lib/form/text.ts`, `lib/form/failure.ts`); không ảnh hưởng hành vi, không sửa |

## 6. CI

Không đọc được Actions từ sandbox (HTTP 403); bảng dưới dựa trên ảnh Actions chủ dự án cung cấp. **Không ghi PASS khi chưa có bằng chứng.**

| Commit | `CI` | `Web CI` | Nguồn |
|---|---|---|---|
| `8403eaa` | PASS | PASS | ảnh Actions do chủ dự án cung cấp 17/12/2026 |
| `5ed692d` (4.3c) | PASS | PASS | ảnh Actions do chủ dự án cung cấp 17/12/2026 |
| `3b4838e` (4.3d) | NO RUN | NO RUN | không thấy run riêng cho commit này (đẩy cùng `eda02b0`) |
| `eda02b0` (4.3d acceptance) | PASS (CI #53) | PASS (Web CI #25) | ảnh Actions do chủ dự án cung cấp 17/12/2026 |
| `84a3745` (commit triển khai 4.3e) | NO RUN | NO RUN | không có run riêng được xác nhận; push tổng một lần nên CI chạy trên commit trên cùng |
| `25b6eaa` (commit nghiệm thu chính thức 4.3e, trên cùng) | **PASS (CI #54)** | **PASS (Web CI #26)** | ảnh Actions do chủ dự án cung cấp 17/12/2026 |

Không còn CI nào PENDING: CI #53 của `eda02b0` đã PASS (xác nhận 17/12/2026).

Ý nghĩa: PASS (có bằng chứng xanh), FAIL (đỏ), PENDING (chưa xác nhận), NO RUN (chưa chạy). Mọi lỗi CI chưa giải quyết phải sửa hoặc giải thích trước khi đóng Phase 4.3. Không sửa workflow nếu chưa được duyệt riêng.

## 7. Đã chạy / chưa chạy

| Kiểm tra | Môi trường | Kết quả |
|---|---|---|
| `tsc --noEmit` | sandbox, bản v3 | PASS |
| `eslint . --max-warnings=0` | sandbox, bản v3 | PASS |
| `vitest run` | sandbox, bản v3 | 444/445 PASS; 1 FAIL là `.nvmrc` (sandbox Node 22, máy bạn Node 24.24.0) |
| `next build` | sandbox, bản v3 | PASS |
| `playwright test --list` | sandbox, bản v3 | 100 test |
| Kiểm tra đột biến (B12, W2, W1, W4/W5, guards) | sandbox | Như mục 2 |
| `data.test.tsx` không đổi | sandbox | `git diff` rỗng |
| `Test-Web.ps1` bản đầu (`20261217-135748-4ebd`) | Windows | **FAIL**: unit 407 PASS; E2E 99/103 mục PASS, 3 test FAIL (B12 E2E, hệ số lớn, `skus.spec` nhân viên) + 1 mục baseline; nguyên nhân W1, W2, W3 (mục 5.1). Lịch sử, không phải bằng chứng nghiệm thu |
| `Test-Web.ps1` bản v3 (unit + E2E thật) | Windows | **NOT RUN** |
| `Test-Full.ps1` bản v3 (Backend + Web) | Windows | **NOT RUN** |
| CI, Web CI | GitHub | **NOT RUN / PENDING** |

## 8. Hướng dẫn tích hợp và nghiệm thu (PowerShell)

Quy trình push tổng một lần: commit triển khai trước, chạy test trên đúng commit đó, rồi mới commit docs + baseline, kiểm tra diff, push cả hai.

```powershell
cd D:\University\Project\Smart_Inventory
git checkout main
git pull
git rev-parse --short HEAD          # phải là eda02b0
git status --short                  # phải rỗng
Expand-Archive -Path .\phase43e.zip -DestinationPath . -Force
Expand-Archive -Path .\phase43e-fix-v3.zip -DestinationPath . -Force   # v3 chứa đủ bản sửa trước, W1 và W4/W5, ghi đè lên bản đầu
git status --short | Select-String -Pattern '^.. backend/|\.github/|package(-lock)?\.json|db/migration|allowlist|proxy|web-test-baseline'   # phải rỗng
cd admin-web
npm ci
npx tsc --noEmit
npx eslint . --max-warnings=0
npx vitest run                      # kỳ vọng 445 test case (444 + `.nvmrc` PASS trên Node 24.24.0)
cd ..
git add -A
git commit -m "4.3e: sua B12, test tich hop, ra soat Phase 4.3"
git status --short                  # phải rỗng TRƯỚC khi chạy test
git rev-parse --short HEAD          # ghi lại: commit triển khai
.\ops\Test-Web.ps1
```

Đọc kết quả (thay đường dẫn thật, không dùng chỗ giữ chỗ):

```powershell
$run = (Get-ChildItem .\ops\reports -Directory | Sort-Object LastWriteTime -Descending | Select-Object -First 1).Name
$r = Get-Content ".\ops\reports\$run\test-report.json" -Raw -Encoding UTF8 | ConvertFrom-Json
$run; $r.info.commit; $r.info.commitDirty; $r.summary
```

Nếu `Test-Web` FAIL: gửi mục FAIL; sửa, **commit**, chạy lại (không chạy khi cây còn bẩn). Khi `Test-Web` PASS (FAIL 0, SKIP 0, mã thoát 0, `commitDirty = False`, `info.commit` đúng commit triển khai), chạy trên **cùng commit**, không sửa gì ở giữa:

```powershell
.\ops\Test-Full.ps1
$full = (Get-ChildItem .\ops\reports -Directory -Filter 'full-*' | Sort-Object LastWriteTime -Descending | Select-Object -First 1).Name
Get-Content ".\ops\reports\$full\summary.json" -Raw -Encoding UTF8
```

Không dùng `-Spec`, `-E2eOnly`, `-Jar`. Sau khi bạn xác nhận kết quả, tôi gửi gói docs + baseline (chốt từ số thực); khi đó:

```powershell
git add -A
git commit -m "4.3e: cap nhat docs va baseline"
git diff --name-only <commit triển khai> HEAD   # chỉ được liệt kê docs/ và ops/web-test-baseline.json, PROJECT_PROGRESS.md
git push
```

(Thay `<commit triển khai>` bằng mã thật ghi ở bước trên.) CI chạy trên commit trên cùng (commit nghiệm thu chính thức). Chỉ xác nhận Phase 4.3 COMPLETED khi `CI` và `Web CI` xanh trên commit đó và không còn lỗi nghiêm trọng chưa xử lý.

## 9. Tiêu chí nghiệm thu 4.3e

- [x] `Test-Web.ps1` PASS: FAIL 0, SKIP 0, exit 0, `info.commit` = commit triển khai, `commitDirty = False`.
- [x] `Test-Full.ps1` PASS trên cùng commit (báo cáo Backend không có trường commit: mục 10).
- [x] Unit 445, E2E 100 (hoặc số thực, không thấp hơn 384/91); `data.test.tsx` và mọi test cũ không đổi.
- [x] 3 lỗi B12 (và W2) có test hồi quy xanh; W1, W4, W5 có test hồi quy xanh; E2E 1, 2, 4 xanh (assertion E2E đã khôi phục ở v2 giữ nguyên).
- [x] Docs + baseline ở commit riêng; `git diff --name-only` chỉ docs/baseline/PROGRESS.
- [x] CI và Web CI xanh trên commit nghiệm thu chính thức; mọi lỗi CI cũ đã xử lý hoặc giải thích.
- [x] Chủ dự án xác nhận. Chỉ khi đó mới đóng Phase 4.3.

## 10. Kết quả nghiệm thu local (chủ dự án xác nhận 17/12/2026)

| Mục | Giá trị |
|---|---|
| Commit triển khai | `84a3745`, working tree sạch |
| `Test-Web.ps1` | RunId `20261217-142222-f6ff`; `info.commit = 84a3745`; `info.commitDirty = False`; **561/561 PASS** (445 unit test case, 100 E2E test case); FAIL 0, SKIP 0, exit 0 |
| `Test-Full.ps1` | `full-20261217-142527`: Backend **859/859** PASS (`ops/reports/full-20261217-142527/backend/20261217-142527-b36c/test-report.json`), Admin Web **561/561** PASS (`20261217-143330-a77a`, `commit = 84a3745`, `commitDirty = False`); **tổng 1420/1420**; FAIL 0, SKIP 0, exit 0 |
| CI, Web CI trên commit nghiệm thu chính thức `25b6eaa` | **PASS**: `CI` #54, `Web CI` #26 (ảnh Actions 17/12/2026); `CI` #53 và `Web CI` #25 của `eda02b0` cũng PASS |
| Commit nghiệm thu (docs + baseline) | `25b6eaa`; `git diff --name-only 84a3745 HEAD` chỉ gồm tài liệu và `ops/web-test-baseline.json` |
| Baseline | **445 unit / 100 E2E**, Backend 859 (`ops/web-test-baseline.json`, `docs/36` mục 4) |

**Giới hạn metadata:** Báo cáo Backend: `Test-All.ps1` ghi `info` chỉ gồm `mode`, `suites`, `skipBuild`, `minUnitTests`, `postgresImage`, `backendPort`, `container`; **không có** `commit` và `commitDirty` (đối chiếu `ops/Test-All.ps1` dòng 242-250). `Test-Full.ps1` chỉ gom `exitCode`, `report`, `total/passed/failed/skipped` vào `summary.json`, cũng không ghi commit. Chỉ `Test-Web.ps1` ghi `info.commit` và `info.commitDirty` (dòng 250). Vì vậy báo cáo Backend **không tự chứng minh** commit; việc nó chạy trên `84a3745` dựa vào: cùng một lần `Test-Full` (`full-20261217-142527`) với báo cáo Admin Web ghi `commit = 84a3745`, `commitDirty = False`, và chủ dự án xác nhận working tree sạch trước khi chạy. Đây là bằng chứng gián tiếp, không phải trường báo cáo. Không sửa script chỉ để bổ sung metadata trong đợt này.

**Lịch sử:** `4ebd` FAIL (W1, W2, W3) rồi bản v2 và v3; `f6ff` là bằng chứng chính thức (`docs/36` mục 12).

**Đã xử lý trong 4.3e:** B12 (3 lỗi gốc), W1 (hệ số/tồn tối thiểu ở trang tồn kho, hệ số dòng hàng chứng từ), W2 (bản sửa B12 lần 1), W3 (mã SKU `ZZ-` trong test mới), W4 (bộ đọc JSON nguyên văn thay quét chính quy), W5 (không hiển thị số đã làm tròn như thể chính xác; `applySku` đọc lại nguyên văn).

**Bảo lưu cho Phase 4.4 (O4, phải xử lý trước khi triển khai nghiệp vụ liên quan):** các số nguyên 64 bit khác (số lượng, `enteredQty`, `baseQty`, `qtyDelta`, `unitCost`...) **và ID 64 bit** (`id`, `skuId`, `lotId`, `documentId`...) vẫn đi qua `Number`/`response.json()`; giá trị > 2^53 bị làm tròn. Đặc biệt `literalsById` của `exact-json.ts` ánh xạ `id` bằng `Number`, nên chỉ đúng khi ID ≤ 2^53. Chưa mở rộng sửa trong 4.3e.

**Đóng Phase 4.3 (17/12/2026):** đã push tổng một lần; `CI` #54 và `Web CI` #26 xanh trên `25b6eaa`; không còn lỗi CI tồn đọng. Phase 4.3 COMPLETED (`docs/53`).
