# Phase 4.3e: Tích hợp và nghiệm thu Phase 4.3 (kế hoạch chi tiết)

Trạng thái: **ĐÃ DUYỆT 17/12/2026, ĐÃ TRIỂN KHAI VÀ ĐẠT LOCAL ACCEPTANCE PASS (17/12/2026) — CI PENDING.** Kết quả ở `docs/52` mục 10. Phase 4.3 chưa COMPLETED cho tới khi CI và Web CI xanh. Không làm Phase 4.4.
Nền: `origin/main` = `eda02b0` ("4.3d COMPLETED"; mã 4.3d ở `3b4838e`). Baseline Admin Web **384 unit / 91 E2E**, Backend `Test-All` **859**. Đọc cùng `docs/42` (mục 8, dòng 4.3e), `docs/43`, `docs/46`, `docs/48`, `docs/50`. Áp dụng cải tiến B + C và **quy trình push tổng một lần** (mục 8).

## 1. Phạm vi

Làm:
1. **Sửa dứt điểm B12** (`useListParams` và các ô lọc), kèm test hồi quy.
2. **Kiểm thử tích hợp chéo 4.3a-4.3d** (luồng nhiều module, ma trận vai trò, độ chính xác số, nháp giữa các tài khoản, đổi quyền giữa phiên).
3. **Rà soát** phân quyền, bảo mật, độ chính xác dữ liệu, cache, form, kết quả ghi chưa rõ (mục 4). Ghi kết quả vào `docs/52`.
4. **Xử lý lỗi CI còn tồn đọng** (mục 5).
5. Nghiệm thu bằng `Test-Web.ps1`, rồi **`Test-Full.ps1`**; đóng Phase 4.3 chỉ khi `Test-Full` PASS và CI + Web CI xanh trên commit nghiệm thu chính thức.

Không làm: Phase 4.4 (ghi kho); tính năng nghiệp vụ mới; sửa Backend, migration V1-V4, schema, API contract, allowlist, proxy, dependency, workflow CI (trừ khi lỗi CI buộc phải sửa và bạn duyệt riêng, mục 5); xóa, skip hay làm yếu test cũ.

## 2. B12: nguyên nhân và cách sửa

Tôi đã dựng thử ba tình huống (sandbox, tệp thử đã xóa, không có gì được lưu vào repo) và **cả ba đều tái hiện được**:

| # | Lỗi | Quan sát | Nguyên nhân |
|---|---|---|---|
| 1 | **B12 gốc:** hai thay đổi liên tiếp trước khi URL kịp cập nhật | Từ `?q=cu&role=OWNER`: `reset()` rồi `setFilter("q","moi")` ghi `?q=moi&role=OWNER`, **bộ lọc `role` đã xóa sống lại** | `replace()` dựng URL mới từ ảnh chụp `useSearchParams()` của lần render trước; `router.replace` chạy bất đồng bộ nên lần gọi thứ hai vẫn thấy URL cũ |
| 2 | Bộ đếm gõ của `SearchInput` chạy sau khi URL đổi từ bên ngoài | Gõ `abc` (chưa đủ 300 ms) rồi bấm "Xóa lọc" hoặc Back: sau 300 ms `onChange("abc")` vẫn gọi, **ghi đè bộ lọc vừa xóa** | Bộ đếm không bị hủy khi giá trị `value` đổi từ ngoài |
| 3 | Phản hồi URL của lần ghi trước đến muộn khi đang gõ tiếp | Gõ `ab`, 300 ms sau gõ thêm `c`, URL `q=ab` về trước khi lần ghi `abc`: **ô hiện lại `ab`, mất chữ `c`** | Nhánh đồng bộ chỉ so `value` với `text.trim()` nên không phân biệt "tiếng vọng" của chính mình với đổi từ bên ngoài |

Cách sửa đề xuất (không đổi API công khai của hook và component, nên 9 danh sách dùng chung không phải sửa):
- `useListParams`: giữ một ref các chuỗi truy vấn **đã ghi nhưng chưa thấy trên URL**; `replace()` dựng từ chuỗi ghi gần nhất (nếu có) thay vì ảnh chụp cũ; effect theo `useSearchParams()` bỏ các mục đã "đáp xuống", và xóa hết nếu URL đổi sang giá trị không phải do mình ghi (Back, liên kết).
- `SearchInput`: ghi nhớ giá trị đã gửi lần cuối; URL trả về đúng giá trị đó thì **bỏ qua** (không ghi đè chữ đang gõ); khác thì là đổi từ ngoài: đồng bộ ô và **hủy bộ đếm**. Giữ nguyên hành vi đã nghiệm thu: 300 ms, `Esc` xóa, phím `/`, giữ dấu cách đang gõ.
- `DateFilter` (cùng mẫu bộ đếm + đồng bộ) được rà và sửa tương tự nếu tái hiện cùng lỗi; `FilterCheckbox` không có bộ đếm nên không đụng.

## 3. Danh sách tệp dự kiến thay đổi

Sửa (mã đã nghiệm thu, **cần bạn duyệt: E2**):
- `admin-web/src/components/data/use-list-params.ts`
- `admin-web/src/components/data/filter-bar.tsx` (`SearchInput`, và `DateFilter` nếu tái hiện)

Mới:
- `admin-web/tests/unit/list-params.test.tsx` (hồi quy B12; **không sửa** `data.test.tsx`, giữ nguyên 100% assertion cũ)
- `admin-web/tests/unit/guards.test.ts` (kiểm tĩnh mã nguồn, mục 6)
- `admin-web/e2e/phase43-integration.spec.ts`
- `docs/51_phase_4_3e_plan.md`, `docs/52_phase_4_3e_handover.md` (bàn giao, nhật ký rà soát, bằng chứng đóng Phase 4.3)

Có thể sửa nhỏ (chỉ khi cần cho helper test): `admin-web/e2e/support/backend.ts` (thêm hàm, không đổi hàm cũ).
Tài liệu cập nhật khi nghiệm thu: `ops/web-test-baseline.json`, `docs/36`, `docs/42` (trạng thái), `docs/43` (nếu rà thấy lệch mã thực tế), `PROJECT_PROGRESS.md`.

Không đụng: Backend, migration, API contract, allowlist, proxy, dependency, workflow CI, `apiFetch`, `session-provider.tsx`, `query-client.ts`; mọi test cũ.
Các phát hiện từ rà soát (mục 4) nếu cần sửa mã web ngoài danh sách trên: **lập danh sách và xin duyệt từng mục trước khi sửa (E5).**

## 4. Rà soát tích hợp (kết quả ghi ở `docs/52`)

| Mã | Hạng mục | Cách kiểm |
|---|---|---|
| R1 | **Phân quyền:** ma trận 3 vai trò × mọi route 4.3 (`/suppliers`, `/skus`, `/users`, trang tạo, sửa, chi tiết) × thao tác ghi (qua giao diện và gọi thẳng BFF) | E2E (mục 6) + đối chiếu `docs/29` mục 4 và allowlist |
| R2 | **Bảo mật:** mọi request ghi có `X-SI-User`; không `useMutation`; không `localStorage`; mật khẩu không vào nháp/storage/URL/cache/log; thông báo lỗi không lặp lại giá trị nhạy cảm; nháp tách theo tài khoản và xóa khi đăng xuất | Test tĩnh (guard) + E2E + đọc mã |
| R3 | **Độ chính xác dữ liệu:** số lớn (hệ số, tồn tối thiểu) nguyên chữ số ở danh sách, chi tiết, form sửa, trang tồn kho; số thập phân vi-VN; không làm tròn | E2E + đọc mã `lib/skus.ts` |
| R4 | **Cache:** khóa `["users"]`, `[catalog]`, `["inventory"]`, `["me"]` được làm mới đúng sau ghi (NCC → SKU → tồn kho; đơn vị → SKU; người dùng → `me`); đổi vai trò giữa phiên bỏ dữ liệu theo quyền cũ | Unit hiện có + E2E đổi quyền (mục 6) |
| R5 | **Form:** mọi form 4.3 theo `docs/43` (chặn gửi đúp, khóa khi chờ, cảnh báo rời trang, nháp chỉ cho form tạo, lỗi đúng ô, 401/403 xử lý) | Lập bảng đối chiếu `docs/43` với mã thực tế |
| R6 | **Kết quả ghi chưa rõ:** mọi thao tác ghi 4.3 có đủ nhánh (khóa form, kiểm tra bằng đọc lại, không tự gửi lại, không khẳng định "do mình tạo", gửi lại phải xác nhận) | Lập bảng thao tác × nhánh, đối chiếu test hiện có; bổ sung test nếu thiếu |
| R7 | **Nhất quán thông báo và trợ năng:** `role="status"` cho thông báo, nhãn, focus vào lỗi đầu tiên, hộp thoại đóng/mở | Đọc mã + test hiện có |
| R8 | **Tài liệu:** `docs/43`, `docs/42`, `PROJECT_PROGRESS.md` khớp mã thực tế | Đối chiếu, sửa tài liệu |

Mỗi phát hiện ghi: mức độ, tệp, đề xuất, và có cần duyệt không. **Không tự sửa mã ngoài phạm vi mục 3.**

## 5. CI còn tồn đọng

Trợ lý trong sandbox **không đọc được kết quả GitHub Actions** (API từ chối, chỉ có quyền clone công khai), nên **chưa biết** `CI` và `Web CI` hiện xanh hay đỏ. Theo hồ sơ: `659b4e8` (4.3b) xanh; `5ed692d`, `8403eaa` (4.3c), `3b4838e`, `eda02b0` (4.3d) ghi **CI PENDING**.

Cần từ bạn (E8): ảnh trang Actions (hoặc số run và trạng thái) cho 4 commit trên. Với mỗi run đỏ: xem bước lỗi, phân loại (lỗi hạ tầng/chạy lại được, hay lỗi mã/test), rồi sửa ở 4.3e. Sửa workflow chỉ khi lỗi nằm ở workflow và **bạn duyệt riêng**. Lưu ý: khi push nhiều commit một lần, GitHub chạy workflow cho **commit đầu nhánh (đỉnh)**, nên CI xanh chỉ chứng minh cho commit đỉnh (mục 8).

## 6. Kế hoạch kiểm thử

Ước lượng (số thật báo sau khi làm): **+12 unit, +9 E2E**, baseline đề xuất **396 unit / 100 E2E**. Bảo toàn 384/91 và Backend 859.

**Unit (+12)**
- `list-params.test.tsx` (7): hook: `reset()` rồi `setFilter` ngay không làm sống lại bộ lọc cũ (lỗi 1); hai `setFilter` liên tiếp giữ cả hai; URL đổi từ ngoài (Back) thì bỏ trạng thái chờ; `SearchInput`: bộ đếm bị hủy khi giá trị đổi từ ngoài (lỗi 2); tiếng vọng của lần ghi trước không ghi đè chữ đang gõ (lỗi 3); `DateFilter` tương tự; một ca ở mức danh sách ("Xóa lọc rồi nhập ngay giá trị tìm kiếm mới" trên `/users` với router giả cập nhật URL bất đồng bộ).
- `guards.test.ts` (3): mọi `method: "POST|PUT|PATCH"` trong `src/components` có `userId` (trừ danh sách cho phép: đăng nhập, đăng nhập lại, đổi mật khẩu, đăng xuất); không có `useMutation` và không có `localStorage` trong `src`; mọi form tạo dùng `useFormDraft` và không có khóa `password` trong dữ liệu nháp.
- 2 ca bổ sung cho các bảng R5/R6 nếu rà thấy thiếu nhánh.

**E2E (+9, Backend thật)** trong `phase43-integration.spec.ts`:
1. B12: trên `/skus` bật hai bộ lọc, "Xóa lọc", nhập ngay giá trị mới: URL và kết quả chỉ có bộ lọc mới.
2. B12: gõ liên tục có độ trễ: giá trị cuối đầy đủ, không mất chữ.
3. Luồng chéo: tạo NCC, tạo SKU gán NCC đó, thêm đơn vị, mở `/inventory/{id}` thấy đơn vị và NCC; khóa NCC thì SKU giữ liên kết.
4. Số chính xác: hệ số lớn (`9007199254740993`) và tồn tối thiểu thập phân giống nhau ở danh sách, chi tiết, form sửa, trang tồn kho.
5-7. Ma trận vai trò (một test cho mỗi vai trò): truy cập từng route 4.3 (thấy hay "Không có quyền truy cập"), nút ghi hiện hay ẩn, gọi ghi trực tiếp qua BFF trả đúng 2xx/403.
8. Đổi quyền giữa phiên: MANAGER mở lô hàng có cột "Giá nhập / ĐVT", OWNER hạ xuống STAFF, MANAGER bấm "Làm mới": cột biến mất, không còn dữ liệu giá cũ.
9. Nháp giữa các tài khoản: A để dở form tạo SKU, đăng xuất, B đăng nhập cùng tab: không thấy nháp của A; A đăng nhập lại: nháp đã xóa.

Quy tắc giữ nguyên: test mới dùng database dùng một lần, mật khẩu ngẫu nhiên, không đụng OWNER khởi tạo; không `-Spec`, `-E2eOnly`, `-Jar` ở lượt nghiệm thu.

## 7. Tiêu chí nghiệm thu

1. Ba lỗi B12 có test hồi quy FAIL trên mã cũ và PASS trên mã mới (kiểm đột biến ở sandbox ghi lại).
2. `Test-Web.ps1` đầy đủ PASS: FAIL 0, SKIP 0, mã thoát 0; unit không dưới 384 và E2E không dưới 91 (nền được bảo toàn); đúng commit, `commitDirty = False`.
3. **`Test-Full.ps1` PASS**: Backend `Test-All` giữ 859 mục, Admin Web không dưới baseline mới, FAIL 0, SKIP 0, mã thoát 0, báo cáo `full-*` ghi đúng commit và `commitDirty = False`.
4. **`CI` và `Web CI` xanh trên commit nghiệm thu chính thức** (đỉnh nhánh sau khi push, mục 8). Mọi run đỏ cũ đã được giải thích hoặc sửa.
5. `docs/52` ghi đủ bảng R1-R8 và mọi phát hiện; không có phát hiện mức cao nào chưa xử lý hoặc chưa được bạn chấp nhận.
6. Không thay đổi ở vùng cấm; không test cũ nào bị xóa, skip hay làm yếu.
7. Tài liệu (`PROJECT_PROGRESS.md`, `docs/36`, `docs/42`, `docs/43` nếu lệch) khớp thực tế; baseline chốt đúng số thực tế.

Chỉ sau khi cả bảy mục đạt và bạn xác nhận thì mới đánh dấu **Phase 4.3 COMPLETED**.

## 8. Quy trình push tổng một lần (áp dụng chính thức từ 4.3e)

1. **Commit triển khai** local (cây sạch).
2. Chạy `Test-Web.ps1` đầy đủ (lặp lại cho tới PASS; mỗi lần sửa thì commit lại **trước** khi chạy, bằng chứng chỉ hợp lệ khi `info.commit` = commit hiện tại và `commitDirty = False`).
3. Chạy `Test-Full.ps1` trên **đúng commit triển khai** đó, không commit gì giữa hai lần chạy.
4. Bạn nghiệm thu; tôi cập nhật tài liệu và baseline (`ops/web-test-baseline.json`, `docs/36`, `docs/42`, `docs/52`, `PROJECT_PROGRESS.md`).
5. **Commit tài liệu và baseline** (commit thứ hai).
6. **Push cả hai commit một lần.** CI và Web CI chạy trên commit đỉnh (commit tài liệu).
7. Xác nhận CI và Web CI xanh trên commit đỉnh. Đóng Phase 4.3.

Kiểm tra đi kèm (chống lệch giữa commit được kiểm thử và commit được CI kiểm): trước khi push, `git diff --name-only <commit triển khai> HEAD` chỉ được liệt kê tệp tài liệu và `ops/web-test-baseline.json`. Có tệp mã nào khác thì phải chạy lại bước 2-3.

## 9. Quyết định cần bạn duyệt (mặc định in đậm)

| # | Câu hỏi | Mặc định đề xuất |
|---|---|---|
| E1 | Cách sửa B12 | **Ba sửa ở mục 2 (hook, `SearchInput`, `DateFilter`), giữ API công khai** |
| E2 | Duyệt sửa `use-list-params.ts` và `filter-bar.tsx`; không sửa `data.test.tsx` | **Duyệt** |
| E3 | Thêm test tĩnh `guards.test.ts` | **Thêm** |
| E4 | Phạm vi E2E tích hợp (9 ca ở mục 6) | **Như mục 6** |
| E5 | Phát hiện từ rà soát | **Phát hiện chỉ ở mã web, rủi ro thấp: lập danh sách, bạn duyệt từng mục rồi mới sửa. Phát hiện chạm Backend, hợp đồng API, dependency hay CI: chỉ báo cáo, chờ chỉ thị riêng** |
| E6 | Một commit triển khai duy nhất cho 4.3e | **Một commit** (B12 + test tích hợp + sửa đã duyệt) |
| E7 | Thứ tự nghiệm thu | **`Test-Web` lặp tới PASS, rồi `Test-Full` một lần trên cùng commit** |
| E8 | Bằng chứng CI | **Bạn gửi ảnh Actions cho `3b4838e`, `eda02b0`, `8403eaa`, `5ed692d`**; run đỏ nào thì sửa trong 4.3e |
| E9 | Baseline mới | **Chốt bằng số thực tế sau nghiệm thu** (đề xuất tạm 396/100) |
| E10 | Đánh số tài liệu | **`docs/51` kế hoạch, `docs/52` bàn giao và hồ sơ đóng Phase 4.3** |
| E11 | Điều kiện "commit nghiệm thu chính thức" cho CI | **Commit đỉnh sau khi push (commit tài liệu), kèm kiểm tra `git diff --name-only` ở mục 8** |

## 10. Rủi ro

- Sửa `useListParams` ảnh hưởng 9 danh sách: giảm rủi ro bằng giữ API, test hồi quy, và E2E có sẵn của các danh sách cũ (toàn bộ phải còn PASS).
- Ref "ghi chưa đáp xuống" có thể kẹt nếu `router.replace` bị hủy: đã tính bằng quy tắc xóa khi URL đổi sang giá trị lạ, và thêm test.
- E2E tích hợp chưa chạy được ở sandbox (không có Backend): assertion có thể cần chỉnh sau lần chạy đầu; `Test-Full` là lần kiểm cuối.
- CI chưa quan sát được từ sandbox: kế hoạch phụ thuộc ảnh Actions của bạn (E8).
