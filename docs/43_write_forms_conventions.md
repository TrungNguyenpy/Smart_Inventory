# Smart Inventory — 43. Quy ước form và thao tác ghi (từ Phase 4.3)

Trạng thái: **ĐÃ DUYỆT 15/12/2026** cùng `docs/42` (kèm điều chỉnh ở `docs/42` mục 11.0, đã phản ánh dưới đây). Áp dụng cho form danh mục và quản trị ở 4.3; các form ghi kho (4.4 trở đi) dùng thêm `requestId` theo `docs/30` và `docs/29` mục 6. Mọi quyết định mở được đánh số Q1-Q16 và nằm ở `docs/42` mục 11.

Nguyên tắc nền: Backend là nơi quyết định cuối cùng; kiểm tra ở web chỉ để người dùng sửa sớm. Web không tính lại nghiệp vụ, không tự thử lại thao tác ghi, không lưu bí mật ở bất kỳ nơi nào của trình duyệt.

## 1. Phạm vi
Form tạo và sửa NCC, SKU, người dùng; hộp thoại thêm đơn vị, đổi vai trò, sửa họ tên, đặt lại mật khẩu; các hành động khóa/mở.
Không áp dụng máy móc `requestId` của chứng từ: không endpoint nào ở 4.3 có `requestId` (`docs/28` mục 1.5). Thư viện form, schema hay dependency mới: **không thêm**.

## 2. Phân loại thao tác ghi theo tính idempotent
| Thao tác | Endpoint | Cơ chế bảo vệ gửi trùng | Gửi lại sau "chưa rõ" | Cách kiểm tra bằng đọc lại |
|---|---|---|---|---|
| Tạo NCC | `POST /api/suppliers` | Tên duy nhất (khớp chính xác sau khi cắt); trùng → 409 `SUPPLIER_NAME_TAKEN` | An toàn | `GET /api/suppliers?q=<tên>`, tìm dòng có `name` đúng bằng tên đã cắt |
| Sửa NCC | `PUT /api/suppliers/{id}` | PUT thay toàn bộ; cùng nội dung là no-op | An toàn (có thể ghi đè nếu người khác vừa sửa, xem mục 3.5) | `GET /api/suppliers/{id}`, so với nội dung đã gửi |
| Khóa, mở NCC, SKU, người dùng | `POST .../deactivate`, `.../activate` | Lặp lại là no-op, không audit lần hai | An toàn | `GET` chi tiết, đọc `active` |
| Tạo SKU | `POST /api/skus` | Mã duy nhất; trùng → 409 `SKU_CODE_TAKEN` | An toàn | `GET /api/skus?q=<mã>`, tìm `code` đúng |
| Sửa SKU | `PUT /api/skus/{id}` | như PUT NCC | An toàn (như trên) | `GET /api/skus/{id}` |
| Thêm đơn vị | `POST /api/skus/{id}/units` | `(SKU, mã đơn vị)` duy nhất; trùng → 409 `UNIT_CODE_TAKEN` | An toàn | `GET /api/skus/{id}/units`, tìm đúng mã và hệ số |
| Tạo người dùng | `POST /api/users` | Tên đăng nhập duy nhất; trùng → 409 `USERNAME_TAKEN` | An toàn | `GET /api/users?q=<username>`, tìm `username` đúng |
| Sửa họ tên, đổi vai trò | `PATCH /api/users/{id}`, `PUT .../role` | Cùng giá trị là no-op | An toàn | `GET /api/users/{id}` |
| Đặt lại mật khẩu | `POST .../reset-password` | Đặt lại cùng giá trị cho kết quả như nhau | An toàn **nếu hộp thoại còn giữ mật khẩu trong bộ nhớ**; không có cách đọc lại | Không có; hiện thông báo "không thể kiểm tra, đặt lại lần nữa nếu cần" |

Hệ quả: khóa duy nhất chỉ chặn tạo trùng, **không** phải cơ chế idempotency hoàn chỉnh (không phân biệt được lần gửi trước của mình với bản ghi do người khác tạo). Khi gặp 409 `*_TAKEN` (ở lần đầu hay lần gửi lại), web **không kết luận** lần trước thành công: báo "tên/mã này đã được dùng" ở ô khóa, và ở bước Kiểm tra thì kèm liên kết mở bản ghi để người dùng tự đối chiếu.

## 3. Cấu trúc form

### 3.1 Trạng thái
- Mọi ô là **chuỗi** (kể cả ô số). Chuyển sang số chỉ ở bước tạo payload, sau khi kiểm tra (mục 13).
- Mô hình form là object phẳng các chuỗi cộng boolean, một kiểu cho mỗi form. Mật khẩu **không nằm** trong mô hình có nháp (mục 9, 12).
- `baseline`: giá trị ban đầu (rỗng hoặc từ Backend); `dirty` = mô hình hiện tại khác `baseline` sau khi chuẩn hóa (cắt khoảng trắng, rỗng = `null`).
- Form sửa khởi tạo **một lần** từ `GET` chi tiết rồi giữ riêng; các lần tải lại nền của query (ví dụ sau đăng nhập lại) không ghi đè nội dung đang gõ.

### 3.2 Kiểm tra phía client
- Mỗi trường có hàm kiểm tra thuần (`lib/form/*`), không phụ thuộc React, có unit test tại biên. Quy tắc lấy từ bảng `docs/42` mục 3; thông báo lỗi tiếng Việt, ngắn.
- Thời điểm: khi rời ô (blur) cho ô đã chạm; toàn bộ khi bấm Lưu. Lỗi hiện dưới ô qua `Field` (`aria-invalid`, `aria-describedby` có sẵn); focus ô lỗi đầu tiên.
- Kiểm tra chỉ **chặn khi chắc chắn Backend sẽ từ chối** hoặc khi giá trị không biểu diễn được an toàn bằng JSON number của trình duyệt (mục 13). Không tự đặt thêm quy tắc nghiệp vụ.
- Chuẩn hóa hiển thị cho người dùng thấy giống Backend: mã SKU chữ hoa, mã đơn vị và tên đăng nhập chữ thường, cắt khoảng trắng. Ô giữ nguyên chữ người dùng gõ; một dòng "Sẽ lưu là: `ABC-1`" hiện bên dưới khi khác.

### 3.3 Trình tự gửi
1. Chặn nếu đang gửi (cờ `useRef`).
2. Kiểm tra client; lỗi thì dừng và focus.
3. Với PUT: kiểm tra thay đổi đồng thời (mục 3.5).
4. Với thao tác cần xác nhận (mục 7): hiện hộp xác nhận.
5. Đặt `submitting`, khóa nút Lưu, Hủy và mọi ô; `aria-busy` cho form.
6. Gọi `apiFetch(..., { method, json, userId })` (`userId` bắt buộc cho request ghi, nếu không proxy trả 409 `SESSION_CHANGED`).
7. Thành công: cập nhật cache (mục 10), xóa nháp, báo thành công (Q9), điều hướng.
8. Lỗi: phân loại và hiển thị theo mục 4 và 6; mở khóa form.
Không có tự động thử lại ở bất kỳ bước nào.

### 3.4 Gợi ý không chặn
- **Tên NCC gần trùng**: khi rời ô tên, tìm `GET /api/suppliers?q=<tên>`; có NCC cùng tên khác hoa thường hoặc khoảng trắng thì hiện gợi ý "Đã có 'Công ty a' (khác chữ hoa/thường)". Không chặn (Backend coi là khác nhau, F7).
- **Nhóm hàng**: ô nhập tự do; gợi ý bằng `datalist` từ các nhóm có trong dữ liệu SKU đã tải; cảnh báo mềm khi gõ trùng một nhóm khác chữ hoa/thường (F8).
- **Thời gian giao hàng của SKU**: nhãn gợi ý "Để trống: dùng thời gian giao của nhà cung cấp"; chi tiết SKU hiện "Theo NCC" khi trống.
- Ô tùy chọn trong form PUT: dưới ô ghi "Để trống = xóa giá trị".

### 3.5 Kiểm tra thay đổi đồng thời (Q5)
Chỉ cho PUT (NCC, SKU). Trước khi gửi: `GET` lại bản ghi, chuẩn hóa, so với `baseline`.
- Giống nhau: gửi.
- Khác (người khác đã sửa): **không gửi**; hộp thoại "Dữ liệu đã được thay đổi" nêu từng trường khác (tên trường, giá trị của bạn, giá trị hiện tại) với hai lựa chọn: **Tải lại** (bỏ thay đổi của bạn) và **Ghi đè bằng nội dung của tôi** (gửi đúng nội dung form hiện có, `baseline` được cập nhật). Hủy thì quay lại form.
- Chọn **Ghi đè** thì đọc lại thêm một lần ngay trước khi gửi; nếu dữ liệu lại vừa đổi so với bản vừa hiển thị thì hộp thoại hiện lại với giá trị mới, không gửi.
- Khoảng trống giữa `GET` và `PUT` vẫn tồn tại vì Backend không có version hay ETag (F3): đây chỉ là biện pháp giảm nguy cơ, web không hứa chống xung đột tuyệt đối. Không sửa Backend trong 4.3.
- `GET` thất bại: hiện lỗi, không gửi PUT.

## 4. Ánh xạ lỗi (RFC 9457)
Phân nhánh theo `code`, không theo `title`/`detail` (`docs/28` mục 1.7). `ApiError.errors[]` là `{field, message}`; tên `field` trùng tên thuộc tính DTO.

| Phản hồi | Hiển thị | Ghi chú |
|---|---|---|
| 422 `VALIDATION_FAILED` có `errors[]` | Mỗi lỗi vào ô cùng tên; focus lỗi đầu | `field` không có ô tương ứng (hoặc không có `field`) thì gom vào `ErrorAlert` đầu form |
| 422 mã khác (`SELF_RESET_NOT_ALLOWED`, `SKU_INACTIVE`, `VALUE_OUT_OF_RANGE`, `CONSTRAINT_VIOLATION`) | `ErrorAlert` | `VALUE_OUT_OF_RANGE`: con số vượt phạm vi; client đã chặn nên chỉ là lưới an toàn |
| 409 `SUPPLIER_NAME_TAKEN`, `SKU_CODE_TAKEN`, `USERNAME_TAKEN`, `UNIT_CODE_TAKEN` | Lỗi ở ô khóa (`name`, `code`, `username`, `code` của đơn vị) bằng `detail` của Backend | Giữ mọi ô; không mất nội dung |
| 409 `LAST_OWNER` | `ErrorAlert` trong hộp thoại đang mở: "Hệ thống phải còn ít nhất một OWNER đang hoạt động…" | Không đổi gì ở Backend |
| 409 `STATE_CONFLICT`, `DUPLICATE` và 409 khác | `ErrorAlert` | |
| 404 `NOT_FOUND` khi ghi | "Bản ghi không còn" + liên kết về danh sách | Bản ghi không bị xóa trong hệ thống; 404 thường do id sai |
| 401 `UNAUTHENTICATED` | **Không** hiện lỗi trên form | `apiFetch` đã phát tín hiệu; hộp đăng nhập lại hiện; form giữ nguyên; lần gửi này chắc chắn chưa ghi |
| 403 `FORBIDDEN` | `ErrorAlert` + `me` được tải lại | Menu, nút và form cập nhật khi có vai trò mới |
| 409 `SESSION_CHANGED` | Màn "Tài khoản trên trình duyệt đã đổi" (có sẵn) | Form bị hủy |
| 400 `BAD_REQUEST` | `ErrorAlert` kèm mã dò log | Không được xảy ra nếu kiểm tra client đúng |
| Mất kết nối (`status 0`), 502, 503, 504, 500 và 5xx khác | Bảng "Chưa rõ kết quả" (mục 6) | `BACKEND_TIMEOUT` nói rõ chưa biết đã ghi hay chưa |
| `StaleSessionError` | Bỏ im lặng | Phản hồi của phiên đã bỏ |

`ErrorAlert` có sẵn hiện `detail` và mã dò log (`X-Request-Id`/`requestId`) kèm nút chép; dùng nguyên. Phân loại chắc chắn/chưa chắc dùng lại `isDefinitiveRejection` của `lib/write-intent.ts` (4xx trừ `IDEMPOTENCY_CONFLICT` là chắc chắn thất bại).

## 5. Chống gửi lặp và trạng thái
- Cờ `useRef` ngăn lần gửi thứ hai trước khi React kịp cập nhật; nút dùng `loading` (có sẵn, có `Spinner`).
- Trong lúc gửi: khóa ô, khóa Hủy, không đóng hộp thoại (`ConfirmDialog` có `pending`), không điều hướng bằng liên kết nội bộ (hộp cảnh báo rời trang vẫn áp dụng).
- Đủ trạng thái: tải (skeleton), rỗng, lỗi (nút Thử lại), đang gửi, thành công, chưa rõ kết quả.
- Phím: Enter gửi (form), Esc đóng hộp thoại (Radix), focus quay lại nút kích hoạt khi đóng.

## 6. Kết quả chưa rõ
Máy trạng thái của một lần gửi: `idle → submitting → { applied | rejected | unknown }`; `unknown → verifying → { applied | notApplied | stillUnknown }`.

- **Bảng "Chưa rõ kết quả"** (thay vì chỉ lỗi): nói rõ "Chưa biết thao tác đã được thực hiện hay chưa" và nút **Kiểm tra**. **Không có "Gửi lại không kiểm tra"** với thao tác có API đọc để xác minh: nút Gửi lại chỉ dùng được sau khi Kiểm tra xong. Mọi ô nhập (kể cả khóa tự nhiên) bị khóa cho tới lúc đó. Riêng đặt lại mật khẩu (4.3d) không đọc lại được: giải thích giới hạn và xác nhận riêng trước khi gửi lại.
- **Kiểm tra** chạy đọc lại theo cột cuối bảng mục 2:
  - Tạo: thấy bản ghi → "Đã có bản ghi với mã/tên này" + liên kết mở; không thấy → "Chưa thấy bản ghi" + Gửi lại.
  - PUT: bản ghi khớp nội dung đã gửi → "Đã lưu" (xóa nháp nếu có, làm mới cache); khác → Gửi lại (kèm kiểm tra thay đổi đồng thời).
  - Khóa/mở, đổi vai trò, họ tên: đọc trạng thái hiện tại và báo.
  - Đặt lại mật khẩu: không có kiểm tra; giữ hộp thoại và nội dung trong bộ nhớ để Gửi lại.
- Chưa rõ kết quả thì khóa cả form (tạo lẫn sửa) tới khi Kiểm tra xong. Sau đó người dùng có thể đổi nội dung (kể cả tên) rồi gửi như một lần gửi mới.
- Nháp của form tạo **được giữ** khi chưa rõ kết quả; chỉ xóa sau khi biết chắc đã thành công.
- Không dùng `requestId`; không dùng `useDraft`/`write-intent` của kho cho danh mục (F1).

## 7. Xác nhận
Hộp `ConfirmDialog` có sẵn; nút nguy hiểm dùng `destructive`. Nội dung nêu hậu quả theo mã nguồn, không hứa quá.

| Thao tác | Xác nhận | Nội dung |
|---|---|---|
| Tạo SKU | Có | "Đơn vị gốc **ml** và Theo dõi hạn **Có** không đổi được sau khi tạo. Nếu nhập sai, phải ngừng dùng SKU này và tạo mã mới." |
| Sửa NCC/SKU | Không (Lưu là xác nhận), **trừ** khi xóa giá trị đang có | Liệt kê "Các giá trị sau sẽ bị xóa: thời gian giao, …" |
| Ngừng hoạt động NCC | Có | "NCC ngừng hoạt động sẽ không gán mới được cho SKU. SKU đang dùng NCC này giữ nguyên." |
| Kích hoạt lại NCC | Có | Nhắc ngắn kết quả |
| Ngừng dùng SKU | Có | "SKU không nhập kho hay đặt đơn đã đặt được nữa (lỗi SKU_INACTIVE); tồn hiện có vẫn hiển thị; gợi ý nhập bỏ qua SKU này." |
| Kích hoạt lại SKU | Có | |
| Thêm đơn vị | Có | "Đơn vị không sửa hoặc xóa được. 1 thùng = 12.000 ml." (hệ số hiển thị theo `formatWithUnit`) |
| Tạo người dùng vai trò OWNER | Có | "OWNER có toàn quyền, kể cả quản lý người dùng." |
| Đổi vai trò | Có | Từ vai trò nào sang vai trò nào; có hiệu lực ngay ở yêu cầu kế tiếp của người đó; nhắc luật OWNER cuối |
| Khóa tài khoản | Có | "Người này bị chặn ngay ở yêu cầu kế tiếp. Mở lại tài khoản sẽ cho token chưa hết hạn dùng được lại." |
| Mở tài khoản | Có | |
| Đặt lại mật khẩu | Hộp thoại có form; nút "Đặt lại mật khẩu" là xác nhận | "Token đang dùng của người này vẫn hiệu lực đến khi hết hạn (tối đa 8 giờ). Nếu nghi ngờ lộ tài khoản, hãy khóa tài khoản." |
| Thao tác với **chính mình** (Q8, duyệt 15/12/2026) | Có, thêm dòng cảnh báo mạnh | Tự hạ quyền: "Bạn sẽ mất quyền quản trị người dùng ngay sau khi lưu." **Không có** nút tự khóa trên giao diện (Backend vẫn cho phép khi còn OWNER khác; không đổi quy tắc Backend) |

Sau khi tự hạ quyền thành công: xử lý lại phiên, quyền, menu và cache (tải lại toàn trang `hardNavigate("/")`). Đặt lại mật khẩu của chính mình: không hiển thị, thay bằng liên kết `/account/password`.

## 8. Rời form chưa lưu (Q7)
Hook `useUnsavedChanges(dirty)` đăng ký khi `dirty` là true:
1. `beforeunload` (tải lại, đóng tab, rời sang trang ngoài): hộp thoại chung của trình duyệt.
2. Chặn click vào `a[href]` cùng origin (pha capture, bỏ qua Ctrl/Cmd/Shift, `target`, `download`): mở `ConfirmDialog` "Rời trang? Nội dung chưa lưu sẽ mất" với "Ở lại" / "Rời đi"; xác nhận thì `router.push`.
3. Nút Hủy và liên kết "quay về danh sách" của form: hỏi xác nhận khi chưa lưu (`requestLeave`).
- Không hỏi khi form chưa đổi hoặc sau khi lưu thành công (cờ `saved` đặt trước khi điều hướng).
- **Giới hạn đã chấp nhận (duyệt 15/12/2026):** không dùng kỹ thuật chèn lịch sử đệm bằng `popstate` để tránh ảnh hưởng hành vi Back/Forward. Vì vậy **nút Back/Forward của trình duyệt rời form chưa lưu mà không có cảnh báo** (nội dung của form tạo vẫn còn trong nháp). App Router cũng không có sự kiện chuyển trang chính thức để chặn mọi đường điều hướng.
- Hộp thoại (đổi vai trò, đặt lại mật khẩu) không cần cơ chế này: đóng hộp thoại là hủy; có nội dung đã nhập thì Esc vẫn đóng được (hộp nhỏ, nội dung ít).

## 9. Nháp
- Chỉ form **tạo** (Q6): `supplier-new`, `sku-new`, `user-new`. Lưu trong `sessionStorage` bằng `draft-store` (khóa `si:draft:<userId>:<form>`), nên gắn với tài khoản tạo, sống theo tab (C7).
- Hook mới `useFormDraft(userId, form, initial)`; **không** dùng `useDraft` (kho). Vì `Draft` có trường `intent` bắt buộc, hook truyền một giá trị cố định (`newIntent()` không bao giờ dùng); không sửa `draft-store`.
- Lưu khi nội dung đổi; khôi phục khi vào trang kèm dòng "Đã khôi phục bản nháp lúc HH:mm" và nút **Bỏ nháp**. Xóa khi lưu thành công hoặc khi bỏ nháp. Chưa rõ kết quả thì giữ (mục 6).
- **Mật khẩu không bao giờ vào nháp**: mô hình có nháp không có trường mật khẩu (kiểm ở compile time), mật khẩu nằm trong state riêng; `saveDraft` còn ném lỗi nếu khóa nào khớp `password|token|secret|authorization`.
- Khôi phục đúng tài khoản: `loadDraft` kiểm `userId`; test: nháp của tài khoản A không hiện ở B.
- Đăng xuất chủ động với nháp còn lại: hộp xác nhận xóa nháp (cơ chế sẵn có của `UserActions`); hết phiên thì giữ nháp và trang giữ nguyên (C7).
- Form sửa không có nháp (khác bản gốc khi khôi phục là rủi ro ghi đè). Hết phiên lúc sửa: hộp đăng nhập lại phủ lên trang, nội dung còn nguyên.

## 10. Cache và làm mới
Khóa riêng cho danh mục, **không dùng chung** với `["inventory", ...]`:
- `["catalog","suppliers","list",params]`, `["catalog","supplier",id]`, `["catalog","suppliers","options"]` (toàn bộ NCC, nhiều trang; nằm dưới tiền tố `["catalog","suppliers"]` nên mọi thao tác ghi NCC làm mới nó mà không cần mã riêng; duyệt 15/12/2026, docs/45 B10)
- `["catalog","skus","list",params]`, `["catalog","sku",id]`
- Người dùng (khác dự kiến ban đầu, theo mã 4.3d): `["users","list",params]` (`USER_LISTS_KEY` = `["users","list"]`), `["users",id]`. Không nằm dưới `["catalog", ...]`; vẫn tách khỏi `["inventory", ...]`

Sau thao tác thành công (phản hồi đã là bản ghi đầy đủ):
| Thao tác | `setQueryData` | `invalidateQueries` |
|---|---|---|
| Tạo, sửa, khóa/mở NCC | `["catalog","supplier",id]` | `["catalog","suppliers"]` (gồm cả `options`), `["inventory"]`; danh sách SKU lấy tên NCC từ bảng tra này nên không cần làm mới `["catalog","skus"]` |
| Tạo, sửa, khóa/mở SKU, thêm đơn vị | `["catalog","sku",id]` | `["catalog","skus"]`, `["inventory"]` (tồn kho, cảnh báo, chi tiết SKU 4.2, chứng từ) |
| Thao tác người dùng | `["users",id]` | `["users","list"]`; nếu đích là chính mình thì thêm `["me"]` |

Chi tiết SKU của trang tồn kho (4.2a) dùng khóa `["inventory","sku-exact",id]` (đọc số nguyên văn, W1 `docs/52`), nằm dưới `["inventory"]` nên mọi thao tác ghi SKU làm mới nó.
`invalidateQueries` chỉ tải lại query đang hiển thị; query khác tải khi mở lại. Mọi truy vấn đi qua `apiFetch` nên phản hồi của phiên cũ bị bỏ (epoch). `staleTime` mặc định 30 giây giữ nguyên; trang chi tiết có nút **Làm mới**.

## 11. Hết phiên, đổi tài khoản, đổi quyền
- **Hết phiên**: `apiFetch` phát tín hiệu → hộp đăng nhập lại; form giữ nguyên; sau đăng nhập, `invalidateQueries()` toàn cục không ghi đè nội dung đang gõ (mục 3.1).
- **Đổi tài khoản** (tab khác): `SessionGate` hủy query, bỏ cache, báo các tab; form bị hủy; nháp theo `userId` nên không lẫn.
- **Quyền thay đổi**: Backend đọc lại vai trò mỗi request. Request ghi gọi thẳng `apiFetch` không đi qua `QueryCache.onError`, nên form tự làm mới `me` khi bị 403 (`refreshRoleOnForbidden`). Khi `me.role` của **chính tài khoản đó** đổi giữa hai lần tải (đã duyệt, Q13c; `discardRoleScopedData`): tăng epoch (phản hồi đang bay của quyền cũ bị loại, không ghi lại cache), hủy và đặt lại mọi query trừ `me` (query đang hiển thị tải lại theo quyền mới); menu và `RequireRole` theo `user.role` mới. Có unit test MANAGER thành STAFF với dữ liệu giá nhập.
- Người bị khóa: yêu cầu kế tiếp 401 → hộp đăng nhập lại; đăng nhập bị từ chối `INVALID_CREDENTIALS` (F5).

## 12. Mật khẩu
- Chỉ ở ba nơi: tạo tài khoản (mật khẩu + nhập lại), đặt lại mật khẩu (như vậy). Ô `type="password"`, `autoComplete="new-password"`; nút "Hiện/Ẩn" chỉ đổi kiểu ô cục bộ.
- Kiểm tra client theo `PasswordPolicy`: không rỗng, ≥ 12 ký tự, ≤ 72 **byte** UTF-8 (`TextEncoder`), không trùng tên đăng nhập sau khi cắt và hạ chữ thường, nhập lại phải khớp. Thông báo không nhắc lại mật khẩu.
- Không lưu vào: nháp, `sessionStorage`/`localStorage`, URL, query string, `console`, tên file, React Query. TanStack `useMutation` giữ `variables` trong mutation cache một thời gian, nên lời gọi có mật khẩu dùng `apiFetch` trực tiếp (như `change-password-form.tsx`).
- Xóa ô và state ngay sau khi thành công, khi đóng hộp thoại hoặc khi 401. Không đặt mật khẩu vào `key` hay `data-*` của phần tử.
- Phản hồi của Backend không có mật khẩu hay hash; `apiFetch` không in body.
- Thông điệp cho người dùng về token còn hiệu lực (mục 7).

## 13. Nhập số
Mục tiêu: không bao giờ gửi giá trị bị làm tròn hoặc sai kiểu. Ô số dùng `type="text"` với `inputMode` (`numeric` hoặc `decimal`), không dùng `type="number"` (nhiễu theo locale, con lăn chuột, chữ `e`).

| Loại | Trường | Quy tắc |
|---|---|---|
| Số nguyên 32 bit | `leadTimeDays`, `reviewDays`, `safetyDays`, `expiryWarnDays`, `shelfLifeDays` (NCC: `leadTimeDays`) | Chỉ chữ số, 1-10 chữ số, giá trị ≤ 2.147.483.647; ngưỡng dưới theo trường (`reviewDays` ≥ 1, `shelfLifeDays` ≥ 1, còn lại ≥ 0) |
| Số nguyên 64 bit | `minStock`, `orderPackQty`, `moqQty`, `factor` | Chỉ chữ số, tối đa **15 chữ số** (an toàn với số của JavaScript); `orderPackQty`, `moqQty` ≥ 1; `factor` ≥ 2 |
| Thập phân | `manualDailyUsage` | `^\d+(,\d{1,3})?$`; **tổng số chữ số ≤ 15** (hẹp hơn Backend: 15 chữ số nguyên + 3 thập phân) vì `apiFetch` gửi bằng `JSON.stringify` nên dùng số của JavaScript; kiểm vòng tròn `String(Number(x))` phải bằng chuẩn hóa của `x` |

- Chỉ **dấu phẩy** là dấu thập phân (vi-VN); dấu chấm bị từ chối kèm gợi ý, vì "1.000" không thể phân biệt 1 hay 1000 (Q10). Không có dấu ngăn nghìn khi nhập.
- Bỏ số 0 đầu khi chuẩn hóa; không chấp nhận dấu cộng, trừ, khoảng trắng giữa chữ số, ký hiệu khoa học.
- Rỗng: trường bắt buộc thì lỗi; trường tùy chọn thì `null` (và ở PUT nghĩa là xóa).
- Số lớn hơn giới hạn client không được gửi (Backend sẽ trả 400 hoặc 422 `VALUE_OUT_OF_RANGE`).
- Hiển thị bằng `formatQuantity`/`formatWithUnit` (vi-VN, theo chuỗi). Đơn vị đi kèm ô: `minStock`, `orderPackQty`, `moqQty` theo **đơn vị gốc** của SKU (nhãn "ml", "g", "cái"); `factor` hiện xem trước "1 thùng = 12.000 ml".
- `manualDailyUsage` đọc từ Backend có thể là `12.500`; hiển thị `12,5`; khi sửa, chuẩn hóa về chuỗi vi-VN rồi so sánh theo giá trị, không theo chữ.

## 14. Phân quyền trên giao diện
- Tiện ích `canManageCatalog(role)` (OWNER, MANAGER) và `isOwner(role)` trong `lib/form/roles.ts`; lấy vai trò từ `useSession().user.role` (đã có khi trang được dựng, vì `SessionGate` chờ `me`).
- Thành phần `RequireRole` hiển thị `AccessDenied` và **không dựng nội dung con** khi không đủ quyền, nên không có truy vấn nào chạy. Áp dụng cho `/suppliers/new`, `/suppliers/{id}/edit`, `/skus/new`, `/skus/{id}/edit`, toàn bộ `/users/**`.
- Nút ghi (Thêm, Sửa, Ngừng dùng, Thêm đơn vị) ẩn với STAFF; trang chi tiết và danh sách vẫn đọc được.
- `proxy.ts` chỉ kiểm cookie tồn tại; không có kiểm tra vai trò phía máy chủ web vì token là JWT mờ và Backend là nơi quyết định.
- Không cache dữ liệu `/users` giữa các tài khoản: khóa theo phiên, cache bị xóa khi đổi tài khoản.

## 15. Cấu trúc mã đề xuất
Mới (không có file nào đụng Backend, `ops` hay allowlist):
| Vị trí | Vai trò |
|---|---|
| `src/lib/catalog.ts` | Kiểu `Supplier`, `SkuListItem`, `SkuDetail`, `Unit`, `ManagedUser`; khóa cache; hàm gọi API; gom nhiều trang NCC |
| `src/lib/form/numbers.ts`, `normalize.ts`, `password.ts` | Kiểm tra và chuẩn hóa thuần (mục 13, 3.2, 12) |
| `src/lib/form/field-errors.ts` | `ApiError` → lỗi theo ô, lỗi chung, phân loại chắc chắn/chưa rõ |
| `src/lib/form/roles.ts` | `canManageCatalog`, `isOwner` |
| `src/lib/use-form-draft.ts`, `src/lib/use-unsaved-changes.ts` | Nháp (mục 9), chặn rời trang (mục 8) |
| `src/components/form/*` | `FormActions`, `UnknownOutcome`, `Notice`, `AccessDenied`, `RequireRole`, `ConcurrencyDialog`, `NumberField` |
| `src/components/suppliers/*`, `skus/*`, `users/*` | Danh sách, chi tiết, form, hộp thoại |
| `src/app/(app)/suppliers/**`, `skus/**`, `users/**` | Trang (validate tham số id như `/inventory/[skuId]`, tối đa 15 chữ số) |
| `tests/unit/*.test.ts(x)`, `e2e/*.spec.ts` | Theo `docs/42` mục 9 |

Sửa file đã nghiệm thu (cần duyệt, `docs/42` Q13): `components/shell/nav.ts` (bật menu, breadcrumb); `tests/unit/shell.test.tsx` (ví dụ mục mờ); tùy chọn `session-provider.tsx` + `query-client.ts` (xóa cache khi vai trò đổi); `e2e/support/backend.ts` (hàm chuẩn bị dữ liệu, thêm không sửa); `ops/web-test-baseline.json` (chỉ tăng số); `docs/36` (bảng baseline); `PROJECT_PROGRESS.md`.

## 16. Danh mục kiểm khi bàn giao mỗi form
1. Có đủ trạng thái tải, rỗng, lỗi, đang gửi, thành công.
2. Mọi quy tắc ở `docs/42` mục 3 có unit test biên.
3. 422 `errors[]` vào đúng ô; lỗi `*_TAKEN` ở ô khóa; lỗi lạ ở đầu form.
4. Một request khi bấm đúp hoặc Enter hai lần.
5. 401 giữ form; không hiện lỗi chồng lên hộp đăng nhập lại.
6. Kết quả chưa rõ: Kiểm tra đúng cho từng thao tác; nháp được giữ.
7. PUT: gửi đủ trường, trường tùy chọn rỗng thành `null`, có cảnh báo xóa giá trị, có kiểm tra thay đổi đồng thời.
8. STAFF/MANAGER: nút ẩn, URL trực tiếp không phát request, gọi ghi qua BFF bị 403.
9. Rời form chưa lưu có cảnh báo; lưu xong không hỏi.
10. Nháp đúng tài khoản; không có mật khẩu trong storage/URL.
11. Cache chi tiết và danh sách được làm mới; `["inventory"]` được làm mới khi đổi SKU/NCC.
12. Bàn phím thuần dùng được; tablet 768 px không tràn.

## Bổ sung 4.4e: Hủy hàng (`docs/62`, `docs/63`)
- Trang `/wastes/new` (mọi vai trò ghi kho): `waste-form.tsx`. Mỗi dòng bắt buộc chọn lô; phiếu bắt buộc lý do 3–200. Không FEFO, không ghi đè.
- Danh sách lô: `GET /api/inventory/lots?skuId&size=100`, **đọc hết các trang** (`lib/sku-lots.ts`), kể cả lô hết hạn; SKU vô hiệu còn tồn hiện trong ô chọn SKU.
- Chữ ký xem trước = thời điểm + dòng (SKU, đơn vị, số lượng, lô). Lý do **không** nằm trong chữ ký nên sửa lý do không bỏ xem trước.
- Thời điểm nghiệp vụ gửi đúng như nháp ở mọi vai trò; khi hạ quyền web không tự sửa hay gỡ thời điểm, Backend quyết định. Lần gửi chưa rõ giữ nguyên thân, lý do, thời điểm và `requestId`.

## Bổ sung 4.4d: Xuất kho và FEFO (`docs/60`, `docs/61`)
- Trang `/issues/new` (mọi vai trò ghi kho): `issue-form.tsx`. Xem trước qua `POST /api/issues/preview`, ghi qua `POST /api/issues`. FEFO, quy đổi đơn vị, thiếu hàng hoàn toàn do Backend; web chỉ hiển thị và gửi lại đúng chữ số.
- Chữ ký xem trước = thân request xem trước: đổi SKU, đơn vị, số lượng, lô, lý do, thời điểm thì bỏ kết quả cũ. Ghi sổ chỉ bật khi xem trước `feasible`.
- 409 `INSUFFICIENT_STOCK(_AT_TIME)`: giữ nháp và `requestId`, hiện danh sách thiếu hàng, bắt xem trước lại.
- Chỉ định lô (OWNER/MANAGER): chọn từ lô ứng viên của Backend, kèm lý do 3–200. STAFF không bao giờ gửi `lotId`/lý do/`occurredAt`; hạ quyền thì gỡ khỏi nháp chưa gửi; thân đã gửi có `lotId` thì STAFF không gửi lại được, không bỏ được.
- SKU vô hiệu còn tồn hiện trong ô chọn SKU của Xuất kho (`includeInactive`); Nhập kho giữ nguyên.

## Bổ sung 4.4c: Tồn đầu kỳ (`docs/58`, `docs/59`)
- Trang `/openings/new` (OWNER, MANAGER): dùng chung `inbound-form.tsx` với Nhập kho, cấu hình theo loại phiếu. Ghi qua `POST /api/openings`; xem trước qua `POST /api/receipts/preview` (Q6), bỏ phần số lượng lớn.
- Không đổi allowlist, API, Backend. Nháp khóa `opening` tách khỏi `receipt`.

## Bổ sung 4.4b: form ghi kho (`docs/56`)
- Phiếu kho dùng `useDraft.submit` và `sendBody`: lưu đúng thân request trước khi gửi; chưa rõ kết quả thì chỉ gửi lại nguyên văn (`resend`).
- Số lượng và giá đi bằng `JsonNumber`, không qua `Number`.
- Mọi phản hồi đọc qua `apiFetch`, `fetchJsonText` hoặc `sendBody` để ID được kiểm trên chữ gốc; test `id-guard` chặn đường đọc mới.

## Bổ sung 4.4f: tích hợp Phase 4.4 (`docs/64`)
- Không đổi quy ước. Hợp đồng giữa bốn form được khóa bằng `tests/unit/phase44-contract.test.ts` (menu theo vai trò, trang, allowlist, khóa nháp tách form/người dùng) và `e2e/zz-phase44-integration.spec.ts`.
- Vấn đề bảo mật còn mở S1 (STAFF gửi `unitCost`) và S2 (`stripPrices` chưa phủ toàn app) ghi ở `docs/64` mục 10.4; chặn production.

## Bổ sung 4.5b: Đảo phiếu (`docs/68`, `docs/69`)
- Yêu cầu và duyệt đảo là hộp thoại trên `/documents/{id}` (`reversal-dialogs.tsx`), trạng thái hộp thoại nằm ở `DocumentView` (ngoài phần đọc phiếu) để sống sót khi vai trò đổi và mọi query bị đặt lại.
- Cả hai dùng `write-intent` + `sendBody`: `requestId` mới cho mỗi nội dung mới sau khi Backend từ chối rõ ràng; gửi lại sau mất phản hồi dựng lại đúng thân (cùng `requestId`, cùng payload); đổi lý do khi chưa rõ kết quả bị chặn tới khi Kiểm tra. Trường yêu cầu đảo là `documentId` (đã đối chiếu `ReversalRequest` của Backend).
- Lỗi 409 `INSUFFICIENT_STOCK` đi qua `sendBody` nên số lượng 64 bit giữ nguyên chữ số; hiển thị bằng `ShortageList` dùng chung với Xuất/Hủy, không tính lại.
- **Kiểm tra sau mất phản hồi không khẳng định ai là người thực hiện:** chỉ báo trạng thái đọc lại được ("phiếu gốc hiện có yêu cầu #N", "phiếu đảo đã ghi sổ, duyệt bởi X") và nói rõ chưa có bằng chứng đó là kết quả của lần gửi này.
- Nút Duyệt đảo bị vô hiệu cho người yêu cầu kèm giải thích; Backend vẫn là chốt chặn (403).
