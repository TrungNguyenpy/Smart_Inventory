# Smart Inventory — 45. Kế hoạch chi tiết đợt 4.3b (Danh mục SKU)

Trạng thái: **ĐÃ DUYỆT 15/12/2026** (B1-B12 theo mặc định, kèm các yêu cầu bổ sung ở mục 13). Mã 4.3b đang/đã được triển khai trên `main` = `138b54f`; hướng dẫn bàn giao ở `docs/46`. Lập ngày 15/12/2026 sau khi 4.3a COMPLETED (commit `c950dda`). Kế hoạch này **chỉ chi tiết hóa** mục 3.3, 4, 5, 9 của `docs/42` và các quy ước `docs/43` đã duyệt; không đổi nghiệp vụ, phạm vi V1/V2, kiến trúc, công nghệ, Backend hay API contract. Điểm nào khác `docs/42` hay `docs/43` được nêu rõ ở mục 2 và mục 11.

Nguồn đối chiếu (đã đọc lại ở lượt này): `SkuController`, `SkuService`, `CatalogDtos`, trigger `guard_sku` (V1), `ReplenishmentService`/`ReplenishmentEngine` (cách dùng các thông số), `allowlist.ts`, và mã 4.3a (`lib/catalog.ts`, `lib/form/*`, `components/form/*`, `components/suppliers/*`).

## 1. Phạm vi

**Làm trong 4.3b:**
- Danh sách SKU (lọc `q`, `category`, `supplierId`, `active`; phân trang; bộ lọc trên URL).
- Chi tiết SKU (ba khối; khối "Đơn vị tính" chỉ **đọc**).
- Tạo SKU, sửa SKU, khóa/mở SKU, đủ luồng cho OWNER và MANAGER; STAFF chỉ đọc.
- Tên nhà cung cấp trên danh sách và chi tiết (bảng tra nhiều trang, Q14 đã duyệt).
- Liên kết sang `/inventory/{id}`, `/documents?skuId={id}`, `/alerts?skuId={id}`, và "SKU của nhà cung cấp này" ở chi tiết NCC.
- Bật mục menu "SKU"; breadcrumb mới.

**Không làm:** thêm đơn vị quy đổi (4.3c), người dùng (4.3d), ghi kho (4.4), import CSV (4.7), sửa Backend/migration/API/allowlist/proxy/dependency/CI, đổi nghiệp vụ. Không sửa `useListParams` hay `QueryCache` (xem mục 10).

## 2. Phát hiện khi chi tiết hóa

| # | Phát hiện | Hệ quả | Xử lý đề xuất |
|---|---|---|---|
| G1 | **Số lớn mất chính xác.** `minStock`, `orderPackQty`, `moqQty` là `Long` (đến 9,2 × 10^18), `manualDailyUsage` đến 18 chữ số. `apiFetch` đọc bằng `response.json()` và gửi bằng `JSON.stringify` nên chỉ đúng đến 15 chữ số. Backend không giới hạn 15 chữ số (dữ liệu có thể đến từ import CSV hoặc gọi API trực tiếp) | PUT là "thay toàn bộ": mở một SKU có `minStock` > 9.007.199.254.740.991 rồi bấm Lưu sẽ **ghi một số đã bị làm tròn, không báo lỗi** | Form sửa phát hiện giá trị không biểu diễn chính xác được và **không cho lưu** (mục 6.4, câu B5). Đây là hạn chế của nền tảng 4.3a nên mình nêu ở đây thay vì sửa lặng lẽ |
| G2 | `SkuListItem` không có `leadTimeDays`, `reviewDays`, `safetyDays`, `shelfLifeDays`, `manualDailyUsage`, `orderPackQty`, `moqQty`, `expiryWarnDays` (F2 của `docs/42`) | Form sửa không thể dựng từ dòng danh sách | Form sửa luôn đọc `GET /api/skus/{id}` mới (`refetchOnMount: "always"`, như `EditLoader` của NCC) |
| G3 | Không version/ETag (F3) | Như NCC: chỉ giảm nguy cơ ghi đè | Dùng lại cơ chế 4.3a: đọc lại trước PUT, so **12 trường sửa được** với bản lúc mở form, hộp thoại nêu các trường khác nhau |
| G4 | Chi tiết SKU của 4.2 dùng khóa `["inventory","sku",id]` với kiểu `Sku` thu gọn (F14) | Sau khi sửa/khóa SKU, trang tồn kho và chứng từ có thể hiện tên, ngưỡng cũ | `applySku` làm mới `["inventory"]` (như `applySupplier`); danh mục dùng khóa riêng `["catalog","sku",id]` |
| G5 | Đổi tên hay khóa NCC ở 4.3a chỉ làm mới `["catalog","suppliers"]` và `["inventory"]`; bảng tra tên NCC của SKU là dữ liệu thứ ba | Nếu bảng tra nằm ngoài tiền tố `["catalog","suppliers"]` thì tên NCC cũ còn nằm trong cache | Đặt khóa bảng tra là `["catalog","suppliers","options"]`: **bị làm mới tự động** bởi mã 4.3a hiện có, không phải sửa `applySupplier`. (Khác `docs/43` mục 10 ghi `["catalog","supplier-options"]`: chỉ sửa tài liệu) |
| G6 | `supplierId` của SKU có thể trỏ NCC đã khóa (giữ nguyên thì được, gán mới thì bị 422) | Select NCC phải hiển thị NCC khóa hiện tại, nhưng không cho chọn NCC khóa khác | Mục 5.3 |
| G7 | `trackExpiry` và `baseUnit` bị `guard_sku` khóa ngay khi tạo (đơn vị gốc được sinh cùng giao dịch, D1) | Nhập sai là không sửa được | Không có giá trị mặc định cho hai trường này; hộp xác nhận trước khi tạo (câu B2) |
| G8 | `expiryWarnDays` và `shelfLifeDays` vẫn bắt buộc/hợp lệ ở Backend dù `trackExpiry = false` | Ẩn đi sẽ làm PUT mất giá trị | Luôn hiển thị; khi `trackExpiry = false` ghi chú "không áp dụng cho hàng không theo dõi hạn" nhưng vẫn gửi (câu B7) |
| G9 | `category` là văn bản tự do; bộ lọc so khớp **đúng, không phân biệt hoa thường** | "Sữa" và "sữa " là một, nhưng "Sữa tươi" và "Sữa" là hai | Không thêm gợi ý nhóm ở 4.3b (câu B3); ghi vào giới hạn |
| G10 | Hộp lỗi 422 theo trường của Backend dùng tên trường như `minStock`, `manualDailyUsage` | Ánh xạ trực tiếp vào ô | `splitErrors` của 4.3a đủ dùng, không sửa |

Không phát hiện lỗi Backend, API contract hay migration cần xử lý.

## 3. Quyền và API (không đổi)

Bảng quyền như `docs/42` mục 2: mọi vai trò đọc; OWNER và MANAGER ghi; STAFF thấy nút ghi bị ẩn, URL ghi hiện "Không có quyền" (`RequireRole`), gọi ghi qua BFF nhận 403 từ Backend. Allowlist đã có đủ 8 endpoint SKU; **không đổi**. Dùng 6 trong 8: `GET /api/skus`, `GET /api/skus/{id}`, `POST /api/skus`, `PUT /api/skus/{id}`, `activate`, `deactivate`. `GET /api/skus/{id}/units` không cần (đơn vị đã có trong `SkuDetail.units`); `POST /api/skus/{id}/units` thuộc 4.3c.

Hợp đồng chi tiết từng trường: `docs/42` mục 3.3 (không lặp lại).

## 4. Màn hình

| Route | Quyền | Nội dung |
|---|---|---|
| `/skus` | xem: mọi vai trò | Bảng: Mã, Tên, Nhóm, ĐVT (nhãn "cái" cho `piece`), Theo dõi hạn (Có/Không), Tồn tối thiểu (kèm đơn vị), Nhà cung cấp (tên), Trạng thái. Lọc: ô tìm (mã hoặc tên), Nhóm (ô chữ, khớp đúng), Nhà cung cấp (chọn), Trạng thái. Nút "Thêm SKU" (chỉ OWNER, MANAGER), "Làm mới". Chip tên NCC khi vào từ liên kết `?supplierId=` |
| `/skus/{id}` | xem: mọi vai trò | **Thông tin chung** (mã, tên, nhóm, ĐVT gốc, theo dõi hạn, NCC kèm liên kết `/suppliers/{id}`, trạng thái); **Thông số bổ sung hàng** (tồn tối thiểu, thời gian giao: "Theo NCC (n ngày)" hoặc "Theo NCC" khi NCC cũng trống, chu kỳ rà soát, tồn an toàn, cảnh báo cận hạn, hạn dùng, mức tiêu thụ thủ công, quy cách đặt, MOQ; thiếu giá trị hiện "—"); **Đơn vị tính** (đơn vị gốc có nhãn, đơn vị quy đổi dạng "1 thùng = 12.000 ml"; không có nút ở 4.3b). Liên kết: Tồn kho, Chứng từ, Cảnh báo. Nút Sửa, Ngừng dùng / Kích hoạt lại (chỉ OWNER, MANAGER). Banner thành công `role="status"`. 404 hiện "Không tìm thấy" |
| `/skus/new` | OWNER, MANAGER | Form tạo (mục 5) |
| `/skus/{id}/edit` | OWNER, MANAGER | Form sửa (mục 5); `code`, `baseUnit`, `trackExpiry` chỉ đọc kèm giải thích |

Menu: bỏ `batch` ở mục "SKU" (`nav.ts`), thêm breadcrumb `Danh mục / SKU / Thêm mới | Chi tiết | Sửa`. Id trong route kiểm `/^[1-9]\d{0,14}$/` hoặc `notFound()`. Giao diện giữ Design System 4.1/4.2: bảng chặt, không thẻ phình to; form hai cột từ 1024 px, một cột dưới đó; vùng chạm 44 px cho tablet; phím `/` để tìm.

## 5. Form SKU

### 5.1 Trường và quy tắc (theo `docs/42` mục 3.3 và `docs/43` mục 13)

| Nhóm | Trường (nhãn) | Kiểu ô | Tạo | Sửa | Mặc định khi tạo |
|---|---|---|---|---|---|
| Thông tin chung | `code` ("Mã SKU") | chữ; hiển thị **chữ hoa** ngay khi gõ; kiểm `^[A-Z0-9][A-Z0-9._-]{1,39}$` | có | chỉ đọc | |
| | `name` ("Tên") | chữ, 1-150 ký tự | có | có | |
| | `category` ("Nhóm hàng") | chữ, ≤ 60, rỗng là không có | có | có | rỗng |
| | `baseUnit` ("Đơn vị gốc") | chọn **g / ml / cái (piece)**, không chọn sẵn | có | chỉ đọc | **không** |
| | `trackExpiry` ("Theo dõi hạn dùng") | chọn Có/Không, không chọn sẵn | có | chỉ đọc | **không** |
| | `supplierId` ("Nhà cung cấp") | chọn (mục 5.3) | có | có | không có NCC |
| Bổ sung hàng | `minStock` ("Tồn tối thiểu", theo đơn vị gốc) | số nguyên ≤ 15 chữ số | có | có | 0 |
| | `leadTimeDays` ("Thời gian giao (ngày)") | số nguyên 32 bit; rỗng = theo NCC | có | có | rỗng |
| | `reviewDays` ("Chu kỳ rà soát (ngày)") | số nguyên ≥ 1 | có | có | 7 |
| | `safetyDays` ("Tồn an toàn (ngày)") | số nguyên ≥ 0 | có | có | 2 |
| | `expiryWarnDays` ("Cảnh báo cận hạn (ngày)") | số nguyên ≥ 0 | có | có | 7 |
| | `shelfLifeDays` ("Hạn dùng (ngày)") | số nguyên ≥ 1, tùy chọn | có | có | rỗng |
| | `manualDailyUsage` ("Mức tiêu thụ thủ công / ngày") | thập phân, dấu phẩy, ≤ 3 chữ số thập phân | có | có | rỗng |
| | `orderPackQty` ("Quy cách đặt hàng") | số nguyên ≥ 1, theo đơn vị gốc | có | có | rỗng |
| | `moqQty` ("Đặt tối thiểu (MOQ)") | số nguyên ≥ 1, theo đơn vị gốc | có | có | rỗng |

Mỗi ô có đơn vị/ghi chú ngắn dưới nhãn ("theo đơn vị gốc", "để trống: theo thời gian giao của nhà cung cấp"). Quy tắc nhập số, dấu phẩy, bỏ số 0 đầu, kiểm vòng tròn: **đúng `docs/43` mục 13, không đổi**. Phần mã mới cho số (thêm vào `lib/form/text.ts`, chỉ **thêm hàm**, không đổi hàm cũ): `parseRequiredInteger`, `parseDecimal`.

### 5.2 Hành vi (dùng lại nền tảng 4.3a, không dựng abstraction mới)

| Chủ đề | Tạo | Sửa |
|---|---|---|
| Kiểm hình thức | Trước khi gửi, lỗi hiện đúng ô; không gửi request khi còn lỗi; mã SKU hiện dạng đã chuẩn hóa | như tạo |
| **Xác nhận trước khi tạo** | Hộp thoại nêu 3 giá trị **không đổi được sau khi tạo**: Mã, Đơn vị gốc, Theo dõi hạn; nút "Quay lại" và "Tạo SKU" (câu B2) | không |
| Gửi | `POST` với `code`, `name`, `category`, `baseUnit`, `trackExpiry` và các thông số; không bao giờ gửi `code`/`baseUnit`/`trackExpiry` ở PUT | `PUT` với 12 trường sửa được, luôn đủ (thay toàn bộ) |
| Xóa trường tùy chọn | | Trường từng có giá trị mà nay để trống (`category`, `supplierId`, `leadTimeDays`, `shelfLifeDays`, `manualDailyUsage`, `orderPackQty`, `moqQty`): **một** hộp xác nhận liệt kê từng trường và giá trị sẽ mất (câu B6) |
| Thay đổi đồng thời | | Trước PUT đọc lại `GET /api/skus/{id}`; khác với bản lúc mở form thì hộp "Dữ liệu đã được thay đổi" (`ConcurrencyDialog` hiện có, đã nhận danh sách hàng tổng quát) với các trường khác nhau, Tải lại / Ghi đè (đọc lại lần nữa ngay trước PUT); đọc lại lỗi thì không gửi. Chỉ giảm nguy cơ (G3) |
| 409 `SKU_CODE_TAKEN` | Lỗi ở ô `code`, mọi ô khác giữ nguyên; câu trung tính như 4.3a | |
| 422 | Ánh xạ theo tên trường (`splitErrors`) kể cả `supplierId` | như tạo |
| 401 / `SESSION_CHANGED` | Im lặng như 4.3a, form giữ nguyên | như tạo |
| 403 | Báo lỗi quyền và làm mới vai trò (`refreshRoleOnForbidden`) | như tạo |
| Kết quả chưa rõ (mạng, 5xx) | Khóa form, chỉ có "Kiểm tra": `GET /api/skus?q=<mã>` tìm dòng `code` đúng bằng mã đã chuẩn hóa. Thấy cũng **không** kết luận là lần gửi trước (như 4.3a); chỉ đưa liên kết mở SKU. Gửi lại chỉ khi không thấy. Không tự retry | `GET /api/skus/{id}` và so với nội dung đã gửi: khớp thì coi là đã lưu; khác thì cho gửi lại |
| Gửi lặp | Khóa tức thì và nút `loading` (như 4.3a) | như tạo |
| Nháp | Chỉ form tạo, khóa `si:draft:<userId>:sku-new`, `sessionStorage`; chứa các ô chữ và số, không có dữ liệu nhạy cảm | không |
| Rời form chưa lưu | Như 4.3a (`beforeunload`, chặn link nội bộ, xác nhận Hủy); không cảnh báo Back/Forward (giới hạn đã duyệt) | như tạo |
| Sau khi lưu | `/skus/{id}?notice=created` kèm câu nhắc "Thêm đơn vị quy đổi" (ở 4.3b chỉ là câu chữ, nút ở 4.3c; câu B8) | `/skus/{id}?notice=updated` |
| Cache | `applySku`: `setQueryData(["catalog","sku",id])`; làm mới `["catalog","skus"]` và `["inventory"]` | như tạo |

### 5.3 Chọn nhà cung cấp

- Nguồn: `GET /api/suppliers?size=100&page=n`, gom tối đa **20 trang** (Q14 đã duyệt) thành bảng tra `id → {name, active}`, khóa `["catalog","suppliers","options"]`, dùng chung cho danh sách, chi tiết, bộ lọc và form.
- Ô chọn dùng `<select>` gốc (không thêm thư viện), xếp theo tên; mục đầu "Không có nhà cung cấp". Chỉ liệt kê NCC **đang hoạt động**, cộng NCC **hiện tại** của SKU (nếu đã khóa) ghi "(ngừng hoạt động)" để giữ được nhưng không chọn mới NCC khóa khác.
- Chưa tải xong: ô chọn bị vô hiệu, giá trị hiện tại giữ nguyên.
- Tải lỗi hoặc **vượt 20 trang** (danh sách chưa đầy đủ): hiện thông báo "Danh sách nhà cung cấp chưa đầy đủ". Nếu NCC hiện tại của SKU không có trong bảng tra, hiển thị `Nhà cung cấp #id` (không đoán tên) và **vẫn gửi đúng `supplierId` cũ**; không bao giờ tự xóa liên kết. Đổi NCC chỉ cho chọn trong danh sách đã tải.
- Trên danh sách: cột NCC hiện `#id` khi chưa có tên; không hiện tên sai.

### 5.4 Giá trị số vượt khả năng biểu diễn (G1)

Khi mở form sửa (và khi hiển thị), nếu `minStock`, `orderPackQty`, `moqQty` không phải số nguyên an toàn (`Number.isSafeInteger` sai) hoặc `manualDailyUsage` có hơn 15 chữ số có nghĩa / dạng mũ: hiển thị cảnh báo "Giá trị … vượt phạm vi mà giao diện này ghi đúng được (15 chữ số)", **vô hiệu nút Lưu** và các ô liên quan, kèm hướng dẫn sửa bằng công cụ khác. Chi tiết SKU vẫn hiển thị (chuỗi từ JSON có thể đã mất độ chính xác: ghi chú "có thể không chính xác"). Không sửa `apiFetch` (ngoài phạm vi). Đây là câu B5.

## 6. Khóa/mở SKU

Hộp xác nhận nêu **đúng các tác động đã xác minh ở Backend**: nhập kho và đơn đã đặt bị chặn (422 `SKU_INACTIVE`), gợi ý nhập chỉ xét SKU hoạt động, tồn hiện có vẫn hiển thị nhãn "Ngừng dùng"; không nêu điều nào khác. Kích hoạt lại có xác nhận ngắn. Thao tác idempotent (Backend trả trạng thái hiện tại nếu không đổi); kết quả chưa rõ thì "Kiểm tra" bằng GET chi tiết, như 4.3a.

## 7. Cấu trúc mã

Mới:
| File | Vai trò |
|---|---|
| `lib/skus.ts` | Kiểu `SkuDetail`, `SkuListItem`, `SkuPayload`, khóa cache, `toSkuPayload`, `sameSkuPayload`, `skuDiff` (liệt kê trường khác nhau, dùng cho hộp xung đột), `findSkuByCode`, `applySku`, `unsafeNumbers(detail)` |
| `lib/catalog.ts` (mở rộng) | `fetchSupplierOptions` và hook bảng tra NCC (thêm hàm, không đổi hàm 4.3a) |
| `lib/form/text.ts` (mở rộng) | `parseRequiredInteger`, `parseDecimal` (thêm hàm) |
| `components/skus/{sku-list,sku-detail,sku-form,sku-pages,supplier-select,sku-units}.tsx` | Màn hình và form |
| `app/(app)/skus/{page,new/page,[skuId]/page,[skuId]/edit/page}.tsx` | Route |
| Tests: `tests/unit/{skus.test.tsx,sku-numbers.test.ts,supplier-options.test.tsx}`, `e2e/skus.spec.ts`; `e2e/support/backend.ts` thêm `createSku`, `readSku`, `updateSku`, `setSkuActive` | |

Sửa mã đã nghiệm thu 4.3a (**cần duyệt**, câu B9): (a) `nav.ts`: bỏ `batch` của "SKU" và thêm breadcrumb; (b) `shell.test.tsx`: cập nhật các kỳ vọng liên quan (link "SKU"; mục mờ còn lại không đổi) và thêm kiểm tra, không xóa assertion; (c) `supplier-detail.tsx`: thêm liên kết "SKU của nhà cung cấp này" (`/skus?supplierId={id}`, đã quy định ở `docs/42` mục 4) và test. Không sửa hàm nào khác của 4.1, 4.2 hay 4.3a.

Không đổi: `backend/`, migration, `docs/28`, `allowlist.ts`, `proxy*`, `package.json`, lockfile, CI, `ops/*.ps1`.

## 8. Kiểm thử

Mục tiêu theo `docs/42` mục 5 (+40 unit, +12 E2E) và baseline sau 4.3b đề xuất **292 unit / 67 E2E** (từ 252/55); chỉ có hiệu lực khi bạn nghiệm thu, như 4.3a. Số cuối cùng báo sau khi viết xong.

**Unit (Vitest):** biên của mọi quy tắc ở mục 5.1 (mã 2/40/41 ký tự và ký tự không hợp lệ; tên 1/150/151; số 15/16 chữ số; `reviewDays` 0/1; thập phân 3/4 chữ số, dấu chấm bị từ chối; số 0 đầu); danh sách (cột, lọc trên URL, NCC chưa có tên, STAFF không có nút); tạo (mặc định, không chọn sẵn đơn vị gốc/theo dõi hạn, hộp xác nhận, gửi đúng body, 409, 422 vào ô, gửi lặp); sửa (PUT đủ 12 trường và **không có** `code`/`baseUnit`/`trackExpiry`, không mất trường tùy chọn, hộp xóa trường, hộp xung đột, đọc lại lỗi thì không PUT); NCC (đang khóa giữ được, không chọn mới, danh sách chưa đầy đủ không xóa liên kết, tên sai không hiển thị); số không an toàn khóa nút Lưu; kết quả chưa rõ (tạo và sửa); nháp; khóa/mở; cache (`applySku` làm mới `["inventory"]`; đổi tên NCC làm mới bảng tra); menu và breadcrumb; chống truy cập (`RequireRole`).

**E2E (Playwright, Backend thật, `skus.spec.ts`):** (1) OWNER tạo → chi tiết đúng, đơn vị gốc có sẵn; (2) mã viết thường được chuẩn hóa; (3) mã trùng; (4) sửa giữ nguyên trường tùy chọn đã có (đối chiếu bằng `readSku`); (5) xóa trường tùy chọn có xác nhận; (6) đổi qua API rồi lưu → hộp xung đột; (7) NCC khóa giữ được, không chọn mới; (8) lọc theo NCC từ liên kết ở chi tiết NCC; (9) khóa SKU → nhãn "Ngừng dùng" ở tồn kho; (10) liên kết sang tồn kho, chứng từ, cảnh báo; (11) STAFF chỉ đọc và URL ghi bị chặn; (12) mất phản hồi sau khi ghi → kiểm tra, không tự gửi lại. Dữ liệu tạo qua API thật, tên có thẻ ngẫu nhiên, tự độc lập thứ tự; không đụng tài khoản OWNER bootstrap.

**Quy trình:** giữ nguyên `docs/36` và baseline hiện hành (252/55 đã nghiệm thu); không xóa, skip hay làm yếu test cũ; database dùng một lần; `-Spec` chỉ khi phát triển (PARTIAL); nghiệm thu bằng `Test-Web.ps1` đầy đủ trên Windows, `CI` và `Web CI` xanh trên đúng commit. `Test-Full.ps1` ở cuối 4.3e. Môi trường của mình chỉ chạy được lint, typecheck, unit và build; **E2E mình không chạy được** và sẽ báo NOT RUN như ở 4.3a. Để tránh lặp lại lỗi `Xóa lọc` rồi gõ ngay của 4.3a, mọi E2E có bộ lọc sẽ chờ URL cập nhật trước thao tác tiếp theo.

## 9. Tiêu chí nghiệm thu 4.3b (đề xuất)

- [ ] `Test-Web.ps1` đầy đủ PASS; `CI`, `Web CI` xanh; không đổi Backend, migration, API contract, allowlist, proxy, dependency, CI.
- [ ] OWNER và MANAGER: tạo, xem, sửa, khóa, mở lại SKU; SKU tạo xong có đơn vị gốc.
- [ ] Hộp xác nhận tạo nêu rõ mã, đơn vị gốc, theo dõi hạn không đổi được; chưa chọn hai trường này thì không tạo được.
- [ ] Mã trùng báo ở ô mã; số sai báo đúng ô; không có request khi còn lỗi hình thức.
- [ ] Sửa không làm mất bất kỳ trường tùy chọn nào; xóa trường có xác nhận nêu giá trị cũ; `code`, `baseUnit`, `trackExpiry` chỉ đọc và không có trong body PUT.
- [ ] Hai cửa sổ cùng sửa: hộp xung đột nêu trường khác nhau.
- [ ] NCC khóa của SKU giữ được khi lưu; không chọn mới được NCC khóa; tên NCC không sai; danh sách NCC chưa đầy đủ có thông báo và không xóa liên kết.
- [ ] Giá trị vượt 15 chữ số được phát hiện, không cho lưu.
- [ ] Sau khi sửa/khóa, Tồn kho (4.2) hiển thị đúng bản mới.
- [ ] STAFF chỉ đọc; bàn phím và tablet 768 px dùng được.
- [ ] 4.1, 4.2, 4.3a không đổi hành vi.

## 10. Rủi ro, giới hạn và việc ngoài phạm vi

| Mục | Nội dung |
|---|---|
| Hạn chế kế thừa | Back/Forward không có cảnh báo; kiểm tra đồng thời chỉ giảm nguy cơ; khóa tự nhiên không phải idempotency hoàn chỉnh (`docs/43`) |
| Nhóm hàng tự do | Có thể phân mảnh ("Sữa" và "Sữa tươi"); lọc khớp đúng (G9) |
| `<select>` NCC | Dùng tốt đến vài trăm NCC; nhiều hơn nên có ô tìm (làm riêng nếu cần) |
| Số lớn | Chỉ chặn ghi từ form (G1); sửa `apiFetch` để đọc/gửi số lớn chính xác là thay đổi nền tảng, cần duyệt riêng |
| `useListParams` | Đã báo ở lượt nghiệm thu 4.3a: bấm "Xóa lọc" rồi gõ ngay có thể ghi lại bộ lọc cũ. Không sửa trong 4.3b; chờ bạn quyết định xếp đợt riêng |
| `QueryCache` 403 | Giữ cách xử lý cục bộ `refreshRoleOnForbidden` như 4.3a |
| Không chạy được E2E | Như trên; mọi chi tiết giao diện chỉ kiểm bằng jsdom cho đến khi bạn chạy `Test-Web.ps1` |

## 11. Quyết định cần bạn chốt (mặc định = đề xuất; trả lời "đồng ý mặc định" là đủ)

| # | Câu hỏi | Mặc định đề xuất | Lý do | Phương án khác |
|---|---|---|---|---|
| B1 | Bố cục form tạo/sửa | Một trang, ba nhóm (Thông tin chung, Thông số bổ sung hàng, ghi chú bất biến), hai cột ≥ 1024 px | Xem hết trường, dễ Tab, dễ chặn rời trang | Nhiều bước (wizard): nhiều trạng thái dở dang hơn |
| B2 | Đơn vị gốc và Theo dõi hạn khi tạo | **Không chọn sẵn**; bắt buộc chọn; có hộp xác nhận trước khi tạo | Không đổi được sau khi tạo (G7) | Chọn sẵn "cái" và "Không": nhanh hơn nhưng dễ tạo sai vĩnh viễn |
| B3 | Gợi ý nhóm hàng | Không có; nhóm là ô chữ tự do, lọc khớp đúng | API không có danh sách nhóm; tránh N request phụ | Gợi ý từ các nhóm đã thấy trong danh sách (cần đọc nhiều trang) |
| B4 | Ô chọn NCC | `<select>` gốc, chỉ NCC hoạt động cộng NCC hiện tại | Không thêm thư viện | Combobox có tìm (thêm mã, test) |
| B5 | Giá trị số > 15 chữ số trên SKU đã có | **Chặn lưu** cả form sửa kèm cảnh báo | PUT thay toàn bộ sẽ ghi số bị làm tròn (G1) | Chỉ khóa các ô đó nhưng vẫn lưu được: không thể, vì PUT phải gửi đủ; hoặc sửa `apiFetch` (đợt riêng) |
| B6 | Xóa trường tùy chọn khi sửa | Một hộp xác nhận liệt kê mọi trường mất giá trị và giá trị cũ | Giống NCC, tránh mất dữ liệu | Xác nhận từng trường |
| B7 | `shelfLifeDays` và `expiryWarnDays` khi `trackExpiry = Không` | Vẫn hiển thị và gửi, kèm ghi chú "không áp dụng" | Backend vẫn lưu và kiểm tra; ẩn đi sẽ làm mất giá trị khi PUT | Ẩn khi không theo dõi hạn |
| B8 | Sau khi tạo SKU | Chuyển sang chi tiết, kèm lời nhắc thêm đơn vị quy đổi; nút thêm xuất hiện ở 4.3c | Q15 đã duyệt, không ghi hai pha | Chờ làm 4.3b và 4.3c cùng lúc |
| B9 | Sửa mã 4.3a đã nghiệm thu | Duyệt (a) `nav.ts`, (b) `shell.test.tsx` (chỉ thêm/cập nhật kỳ vọng), (c) `supplier-detail.tsx` thêm liên kết SKU của NCC. Không duyệt thêm điều gì khác | Cần để bật menu và liên kết đã quy định ở `docs/42` | Bỏ (c): liên kết lọc theo NCC chỉ vào từ danh sách SKU |
| B10 | Khóa cache bảng tra NCC | `["catalog","suppliers","options"]` (tự được làm mới bởi mã 4.3a) và sửa `docs/43` mục 10 cho khớp | Không phải sửa `applySupplier` (G5) | Giữ `["catalog","supplier-options"]` và sửa `applySupplier` (đụng mã đã nghiệm thu) |
| B11 | Baseline sau 4.3b | Đề xuất 292 / 67, hiệu lực khi nghiệm thu, báo số thực sau khi viết xong | Như 4.3a | Giữ 252/55 đến hết 4.3e |
| B12 | `useListParams` (lỗi đã báo) | **Không sửa** ở 4.3b; E2E chờ URL cập nhật | Giữ phạm vi; mã 4.1 đã nghiệm thu | Xếp một đợt bảo trì nhỏ riêng trước hoặc sau 4.3b |

## 12. Sau khi bạn duyệt

Mình triển khai **chỉ 4.3b** theo mục 1 đến 8, giao ZIP kèm `docs/46` (hướng dẫn, báo cáo PASS/FAIL/NOT RUN thật thà, danh sách file, lệnh PowerShell, tiêu chí nghiệm thu, commit message), cập nhật `PROJECT_PROGRESS.md` ở trạng thái "ĐÃ BÀN GIAO, CHỜ nghiệm thu" (không COMPLETED), rồi dừng. Không làm 4.3c trước khi bạn nghiệm thu.

## 13. Kết quả duyệt 15/12/2026 (bổ sung vào kế hoạch)

B1-B12 đồng ý theo mặc định, kèm các yêu cầu sau (chúng thắng nếu khác nội dung ở trên):

| Chủ đề | Yêu cầu đã duyệt | Cách thực hiện |
|---|---|---|
| **B5 độ chính xác số** | Kiểm tra từ **văn bản JSON gốc**, không chỉ đối tượng sau `response.json()`; cơ chế riêng cho API chi tiết SKU, **không sửa `apiFetch`**; không bảo đảm round-trip chính xác thì **chặn PUT toàn bộ form**; kiểm cả khi mở form **và** khi đọc lại ngay trước PUT; test hồi quy cho số nguyên > `Number.MAX_SAFE_INTEGER` và số thập phân mất phần lẻ; không làm tròn hay cắt chữ số âm thầm | `lib/skus.ts`: `fetchSkuExact(id)` là lệnh `fetch` riêng tới `/api/skus/{id}` (qua cùng BFF), đọc `response.text()`, tự áp dụng xử lý phiên và lỗi giống `apiFetch` (401, `SESSION_CHANGED`, `NETWORK_ERROR`); `apiFetch` không đổi. `scanRawNumbers(text)` lấy chuỗi gốc của 4 trường số (`minStock`, `orderPackQty`, `moqQty`, `manualDailyUsage`); `literalIsExact` kiểm số nguyên bằng `Number.isSafeInteger` và số thập phân bằng chuỗi chuẩn hóa khứ hồi. Chi tiết ở `docs/46` mục "Độ chính xác số" |
| B2, B6, PUT | Không chọn sẵn `baseUnit`, `trackExpiry`; xác nhận ba trường bất biến; PUT đủ 12 trường; không mất trường tùy chọn hay liên kết NCC; giữ xác nhận xóa trường, kiểm tra đồng thời, kết quả chưa rõ như 4.3a | Như mục 5 |
| B9 | Duyệt sửa `nav.ts`, `shell.test.tsx` (giữ nguyên ý nghĩa kiểm thử), `supplier-detail.tsx` (liên kết "SKU của nhà cung cấp này" và test) | Như mục 7 |
| B10 | Duyệt khóa `["catalog","suppliers","options"]`, sửa `docs/43` mục 10 | Đã sửa `docs/43` |
| B12 | `useListParams` **không sửa trong 4.3b**; ghi nhận là hạng mục bảo trì **phải xử lý trước khi đóng Phase 4.3, ưu tiên trong 4.3e**, kèm test hồi quy "Xóa lọc rồi nhập ngay giá trị tìm kiếm mới" | Ghi ở `PROJECT_PROGRESS.md` |
| Kiểm thử | Baseline hiện hành 252/55; mục tiêu 292/67, báo số thực sau khi làm; kiểm đủ quyền ghi OWNER, MANAGER và chỉ đọc STAFF; không xóa/skip/làm yếu test cũ; theo `docs/36`; nghiệm thu bằng `Test-Web.ps1` đầy đủ, **phải commit trước, cây sạch, báo cáo ghi đúng commit và `commitDirty = False`**; `CI` và `Web CI` xanh trên đúng commit; `-Spec` chỉ để phát triển | `docs/46` |
