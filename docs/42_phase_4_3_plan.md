# Smart Inventory — 42. Kế hoạch Phase 4.3: Danh mục và Quản trị

Trạng thái: **PHASE 4.3 COMPLETED 17/12/2026 (4.3a-4.3e; hồ sơ đóng `docs/53`).** Trước đó: ĐÃ DUYỆT 15/12/2026; 4.3a COMPLETED 15/12/2026 (lập cùng ngày trên `main` = `03c4ac6`), kèm các điều chỉnh ở mục 11.0. Chỉ 4.3a được triển khai trước, bàn giao ở `docs/44`; 4.3b-4.3e chờ nghiệm thu 4.3a. Đọc cùng `docs/43` (quy ước form và thao tác ghi, áp dụng từ 4.3), `docs/28` (hợp đồng API), `docs/29`, `docs/30`, `docs/36`.

Tài liệu này dựa trên **đọc mã nguồn và tài liệu**. Lượt lập kế hoạch này không chạy Backend, Gradle, npm, Playwright hay Docker; mọi nhận định về hành vi được ghi kèm nơi trong mã. Chưa kiểm được trạng thái GitHub Actions; `CI` #44 và `Web CI` #16 lấy từ `docs/36` mục 7.

## 1. Xác minh nền

### 1.1 HEAD và trạng thái các phase
| Mục | Kết quả |
|---|---|
| `origin/main` | `03c4ac6` "docs: accept Test-Web -Spec maintenance batch" (`git ls-remote` khớp bản clone) |
| Các commit gần nhất | `03c4ac6` ← `b5c4928` (thêm `-Spec`) ← `0ab8b09` (accept 4.2c) ← `323215e` (4.2c) |
| Khác biệt `b5c4928..03c4ac6` | 3 file: `PROJECT_PROGRESS.md`, `docs/36`, `docs/41` (chỉ tài liệu) |
| Thay đổi ở `backend`, `ops`, `.github`, `.gitattributes`, `docs/28` kể từ `b5c4928` | **0 file** |
| Lần `Test-Full` PASS gần nhất (`docs/36` mục 7) | `ops/reports/full-20261215-173637`, commit `b5c4928`, Backend 859/859, Admin Web 232/232, FAIL 0, SKIP 0; `CI` #44, `Web CI` #16 xanh |
| Baseline test web (`ops/web-test-baseline.json`) | **172 unit test, 44 E2E test** (test case, không phải số mục của báo cáo) |
| Phase 01, 02, 03, 4.1, 4.2a, 4.2b, 4.2c, bảo trì B | COMPLETED theo `PROJECT_PROGRESS.md` và khớp với lời nhắc của chủ dự án |
| Phase 4.3 | chưa bắt đầu |

Hệ quả: `b5c4928` vẫn là mốc so sánh hợp lệ cho `Test-Web` hay `Test-Full` (`docs/36` mục 3), vì chưa có thay đổi nào ngoài tài liệu.

### 1.2 Đã đọc
Tài liệu: `PROJECT_PROGRESS.md`, `docs/01`, `02`, `04` (mục 13-15 và các quyết định liên quan), `07`, `08`, `28`, `29`, `30`, `36`, `39`, `40`, `41`. `docs/07` và `docs/08` (hướng dẫn đợt 3.2.2 và 3.2.3) tóm tắt và trỏ về bảng API ở `docs/04` mục 14-15, kèm kịch bản thử API bằng PowerShell; kịch bản đó là nguồn cho các ca E2E ở mục 9.2.
Backend: `SecurityConfig`, `UserAdminController/Service/Lock`, `UserDtos`, `Credentials` (chính sách tên đăng nhập, mật khẩu), `AuthService`, `BearerAuthenticationFilter`, `CurrentUserReader`, `SupplierController/Service`, `SkuController/Service`, `ChangeSet`, `CatalogDtos`, `LocationController`, `ApiExceptionHandler`, `SqlErrorMapper`, `PageResponse`, `V1__init.sql` (bảng, `guard_sku`), `application.yml`, các IT liên quan (`UserManagementIT`, `SupplierApiIT`, `SkuApiIT`, `RoleMatrixIT`, đọc lướt để đối chiếu hành vi).
Admin Web: `server/allowlist.ts`, `proxy-handler.ts`, `session.ts`, `proxy.ts`, `lib/api.ts`, `problem.ts`, `write-intent.ts`, `draft-store.ts`, `use-draft.ts`, `session-events.ts`, `session-channel.ts`, `session-provider.tsx`, `query-client.ts`, `relogin-dialog.tsx`, `app-shell.tsx`, `nav.ts`, `sidebar-nav.tsx`, `user-actions.tsx`, `ui/*` (field, input, select, dialog, confirm-dialog, error-alert), `data/*` (data-table, filter-bar, use-list-params), `change-password-form.tsx`, `inventory/sku-detail.tsx`, `stock-list.tsx`, `lib/inventory.ts`, `format.ts`, E2E (`support/backend.ts`, `ui.ts`, `roles.spec.ts`, `security.spec.ts`, `playwright.config.ts`), unit test của allowlist, proxy, draft, shell, và các script `Test-Web.ps1`, `web-test-baseline.json`.

## 2. Phát hiện cần biết trước khi làm

Không có lỗi Backend chặn việc làm 4.3. Không cần sửa Backend, database, API contract, dependency hay migration. Các điểm dưới đây là ràng buộc thiết kế hoặc hạn chế đã có.

| # | Phát hiện | Bằng chứng | Ảnh hưởng | Xử lý đề xuất |
|---|---|---|---|---|
| F1 | **Không có idempotency** cho mọi API 4.3. `requestId` chỉ có ở phiếu, kiểm kê, đảo phiếu, đơn đã đặt, import tồn đầu | `docs/28` mục 1.5 và bảng endpoint; các DTO trong `CatalogDtos.kt`, `UserDtos.kt` không có `requestId` | Không dùng `useDraft` và `write-intent` của kho cho danh mục | Dùng khóa tự nhiên và tính idempotent của PUT/activate; xem `docs/43` mục 2 và 6 |
| F2 | **PUT thay toàn bộ**; `SkuListItem` không có `leadTimeDays`, `shelfLifeDays`, `manualDailyUsage`, `orderPackQty`, `moqQty`, `reviewDays`, `safetyDays`, `expiryWarnDays` | `UpdateSkuRequest`, `SkuListItem`, `ChangeSet.track` | Dựng PUT từ dòng danh sách sẽ **xóa** các trường tùy chọn | Form sửa luôn đọc `GET /api/skus/{id}`; mọi PUT gửi đủ trường; không dùng lại kiểu `Sku` của `lib/inventory.ts` (chỉ là tập con) |
| F3 | **Không có kiểm soát đồng thời** (không version, ETag, `updatedAt`); NCC không có cả `createdAt` | `SupplierView`, `SkuDetail` | Hai người sửa cùng SKU: người lưu sau ghi đè im lặng toàn bộ trường | Kiểm tra lại trước khi ghi và cảnh báo (Q5). Sửa triệt để cần migration + API: ngoài phạm vi, ghi nhận làm hạn chế |
| F4 | Đổi mật khẩu **không vô hiệu token cũ**; khóa tài khoản chặn ngay, nhưng **mở lại tài khoản làm token chưa hết hạn dùng được lại** (bộ lọc chỉ kiểm `is_active` mỗi request) | `docs/04` mục 13, `BearerAuthenticationFilter`, `CurrentUserReader` | Không có cách buộc đăng xuất người khác một cách vĩnh viễn | Ghi rõ trong hộp thoại Đặt lại mật khẩu và Khóa/Mở; không hứa "đăng xuất" |
| F5 | 401 do **hết phiên** và 401 do **tài khoản bị khóa** cùng mã `UNAUTHENTICATED` | `BearerAuthenticationFilter`, `SecurityConfig` | Người bị khóa thấy hộp thoại "Phiên đăng nhập đã hết"; đăng nhập lại trả `INVALID_CREDENTIALS` ("... hoặc tài khoản bị khóa") | Chấp nhận, ghi vào giới hạn; có E2E mô tả đúng hành vi hiện có |
| F6 | Quyền đọc lại từ database mỗi request, nhưng **cache React Query của chính tài khoản đó vẫn giữ dữ liệu cũ** (ví dụ giá nhập mà MANAGER từng thấy) đến khi tải lại; menu chỉ cập nhật khi `me` được tải lại | `CurrentUserReader`, `query-client.ts` (chỉ `invalidate ["me"]` khi 403) | Sau khi bị hạ quyền, dữ liệu đã tải trước đó còn trong bộ nhớ của tab | Q13(c): xóa cache khi vai trò của chính mình đổi |
| F7 | Tên NCC khớp **chính xác** sau khi cắt khoảng trắng; "Công ty A" và "công ty a" là hai NCC | `SupplierService.create` (`findByName`), `V1 UNIQUE` | Dễ tạo NCC trùng gần giống | Đã duyệt 08/12/2026. Web chỉ **gợi ý** không chặn khi gõ tên gần trùng (`docs/43` mục 3.4) |
| F8 | Bộ lọc `category` không phân biệt hoa thường nhưng giá trị lưu đúng như gõ; không có API danh sách nhóm | `SkuService.list`, `docs/29` mục 8 | "Sữa" và "sữa" lọc ra như nhau nhưng là hai chuỗi | Gợi ý nhóm từ dữ liệu đã tải; cảnh báo mềm khi gõ trùng nhóm khác hoa thường |
| F9 | `SkuController` và `SupplierController` không dùng `@Valid`; lỗi **kiểu JSON** (chữ trong ô số, số vượt int/long) trả 400 `BAD_REQUEST` không có `errors[]` | `ApiExceptionHandler` (lớp cha xử lý `HttpMessageNotReadable`), `CatalogDtos.kt` | Web không được gửi giá trị sai kiểu | Phân tích và giới hạn ở client: số nguyên ≤ 15 chữ số, thập phân theo quy tắc `docs/43` mục 13 |
| F10 | `UserDtos`: `@Size(max=100)` cho username nhưng quy tắc thật là 3-50 ký tự sau chuẩn hóa; mật khẩu `@Size(max=200)` nhưng quy tắc thật là 12-72 byte | `UserDtos.kt`, `UsernamePolicy`, `PasswordPolicy` | Form phải theo quy tắc thật của `Credentials.kt` | Đã phản ánh trong bảng mục 3.5 |
| F11 | Không có điểm cuối "sinh mật khẩu" hay "buộc đổi mật khẩu lần đầu" | `docs/28` mục 3 | Người được tạo tài khoản dùng mật khẩu do OWNER đặt | Ghi nhận; không làm thêm |
| F12 | Một test hiện có dùng "đợt 4.3" làm ví dụ mục mờ: `shell.test.tsx` ("mục chưa triển khai không phải link và có chú thích") | `tests/unit/shell.test.tsx` | Bật menu 4.3 làm test này đỏ | Đổi ví dụ sang mục đợt 4.4 như tiền lệ 4.2c (`docs/40` mục 3); giữ nguyên ý kiểm (Q13b) |
| F13 | **Không có thành phần toast** trong `components/ui` | thư mục `ui/` | Đề bài nhắc "toast" | Q9 |
| F14 | `/inventory/[skuId]` dùng kiểu `Sku` thu gọn và khóa cache `["inventory","sku",id]` | `sku-detail.tsx`, `lib/inventory.ts` | Form danh mục không được dùng chung khóa này | Khóa riêng `["catalog", ...]`; sau mỗi lần ghi thì làm mới cả `["inventory"]` |
| F15 | `docs/28` ghi `PUT /api/skus/{id}` bỏ qua `code`, `baseUnit`, `trackExpiry` nếu gửi | `UpdateSkuRequest` không có các trường này (Jackson bỏ qua) | Không có | Web không bao giờ gửi các trường này |

Số liệu danh mục có kiểu: `Int` (`leadTimeDays`, `reviewDays`, `safetyDays`, `expiryWarnDays`, `shelfLifeDays`), `Long` (`minStock`, `orderPackQty`, `moqQty`, `factor`), `BigDecimal` tối đa 3 chữ số thập phân và 15 chữ số nguyên (`manualDailyUsage`).

## 3. Bảng API của Phase 4.3 (24 endpoint)

Quyền ở cột "Backend" là quyền do `SecurityConfig` quyết định (đọc lại vai trò từ database mỗi request). UI chỉ ẩn nút để tiện dùng.

### 3.1 Ma trận quyền
| Khu vực | OWNER | MANAGER | STAFF |
|---|---|---|---|
| Xem NCC, SKU, đơn vị, địa điểm | ✓ | ✓ | ✓ |
| Tạo, sửa, khóa/mở NCC; tạo, sửa, khóa/mở SKU; thêm đơn vị | ✓ | ✓ | 403 `FORBIDDEN` |
| Mọi thao tác `/api/users` (kể cả xem) | ✓ | 403 `FORBIDDEN` | 403 `FORBIDDEN` |

Khớp `SecurityConfig` (thứ tự khớp: `GET` danh mục → `authenticated`; mọi phương thức còn lại của `/api/suppliers|skus` → OWNER, MANAGER; `/api/users/**` → OWNER).

### 3.2 Nhà cung cấp (6)
| Endpoint | Tham số / body | Thành công | Lỗi |
|---|---|---|---|
| `GET /api/suppliers` | `q` (chuỗi con của tên, không phân biệt hoa thường), `active`, `page`, `size` (1-100, mặc định 20); sắp theo `name, id` | `Page<Supplier>` | 422 `VALIDATION_FAILED` (`page`/`size`); 400 `BAD_REQUEST` (`active` sai dạng) |
| `GET /api/suppliers/{id}` | | `Supplier` | 404 `NOT_FOUND` |
| `POST /api/suppliers` | `{name, leadTimeDays?}` | 201 `Supplier` | 409 `SUPPLIER_NAME_TAKEN`; 422 `errors[]` theo `name`, `leadTimeDays` |
| `PUT /api/suppliers/{id}` | `{name, leadTimeDays?}` thay toàn bộ | `Supplier` | như trên; 404 |
| `POST /api/suppliers/{id}/activate` | không body | `Supplier` (lặp lại là no-op, không audit) | 404 |
| `POST /api/suppliers/{id}/deactivate` | không body | `Supplier` | 404 |

`Supplier` = `{id, name, leadTimeDays?, active}`.
Quy tắc: `name` cắt khoảng trắng, 1-100 ký tự; `leadTimeDays` null hoặc số nguyên ≥ 0 (kiểu `Int`). Bỏ `leadTimeDays` ở PUT là **xóa** giá trị. NCC khóa vẫn gắn trên SKU cũ nhưng không gán mới được cho SKU.

### 3.3 SKU (7) và đơn vị (1)
| Endpoint | Tham số / body | Thành công | Lỗi |
|---|---|---|---|
| `GET /api/skus` | `q` (mã hoặc tên, chuỗi con), `category` (khớp đúng, không phân biệt hoa thường), `active`, `supplierId`, `page`, `size`; sắp theo `code, id` | `Page<SkuListItem>` | 422 (`page`/`size`); 400 (tham số sai dạng) |
| `GET /api/skus/{id}` | | `SkuDetail` (có `units[]` sắp theo `factor, code`) | 404 |
| `GET /api/skus/{id}/units` | | `[{id, code, factor}]` | 404 |
| `POST /api/skus` | xem bảng dưới | 201 `SkuDetail` | 409 `SKU_CODE_TAKEN`; 422 theo từng trường |
| `PUT /api/skus/{id}` | thay toàn bộ trường sửa được | `SkuDetail` | 422; 404 |
| `POST /api/skus/{id}/activate`, `/deactivate` | không body | `SkuDetail` (lặp lại là no-op) | 404 |
| `POST /api/skus/{id}/units` | `{code, factor}` | 201 `SkuDetail` | 409 `UNIT_CODE_TAKEN`; 422; 404 |

Quy tắc trường khi **tạo** (kiểm ở `SkuService.violationsForNew` và `validateCommon`):

| Trường | Bắt buộc | Quy tắc | Mặc định khi tạo | Sửa được |
|---|---|---|---|---|
| `code` | có | cắt khoảng trắng, **chữ hoa**, `^[A-Z0-9][A-Z0-9._-]{1,39}$` (2-40 ký tự) | | không |
| `name` | có | 1-150 ký tự sau khi cắt | | có |
| `category` | không | tối đa 60 ký tự; rỗng thành null | null | có |
| `baseUnit` | có | `g`, `ml` hoặc `piece` | | **không** |
| `trackExpiry` | có | boolean | | **không** |
| `minStock` | không khi tạo, **bắt buộc khi PUT** | `Long` ≥ 0, đơn vị gốc | 0 | có |
| `supplierId` | không | NCC phải tồn tại và đang hoạt động (giữ nguyên NCC đã khóa thì được) | null | có |
| `leadTimeDays` | không | `Int` ≥ 0; null thì Backend dùng thời gian giao của NCC (`coalesce(sku, ncc)` ở `ReplenishmentService`) | null | có |
| `reviewDays` | không khi tạo, **bắt buộc khi PUT** | `Int` ≥ 1 | 7 | có |
| `safetyDays` | như trên | `Int` ≥ 0 | 2 | có |
| `expiryWarnDays` | như trên | `Int` ≥ 0 | 7 | có |
| `shelfLifeDays` | không | `Int` > 0 | null | có |
| `manualDailyUsage` | không | ≥ 0, tối đa 3 chữ số thập phân, tối đa 15 chữ số nguyên | null | có |
| `orderPackQty` | không | `Long` > 0, đơn vị gốc | null | có |
| `moqQty` | không | `Long` > 0, đơn vị gốc | null | có |

Hệ quả D1 (đã duyệt): tạo SKU sinh luôn đơn vị gốc `{code = baseUnit, factor = 1}`; trigger `guard_sku` khóa `baseUnit` và `trackExpiry` ngay sau đó. Nhập sai thì khóa SKU và tạo mã mới.

Đơn vị (`POST /api/skus/{id}/units`): `code` cắt khoảng trắng, **chữ thường**, 1-20 ký tự (chữ có dấu, số, `.`, `_`, `-`, khoảng trắng; bắt đầu bằng chữ hoặc số); `factor` số nguyên ≥ 2; mã không trùng trong SKU (kể cả mã đơn vị gốc `g`, `ml`, `piece`). Đơn vị bất biến: không sửa, không xóa. Thêm đơn vị cho SKU đang khóa vẫn được.

Tác động khi khóa SKU (theo mã): nhập kho và đơn đã đặt bị chặn (422 `SKU_INACTIVE`), gợi ý nhập chỉ xét SKU hoạt động; tồn hiện có vẫn hiển thị với nhãn "Ngừng dùng". Văn bản xác nhận chỉ nêu các điều này.

### 3.4 Địa điểm (2, chỉ đọc)
`GET /api/locations` (`Page<{id, code, name}>`), `GET /api/locations/{id}`. Mọi vai trò. Database có một dòng `MAIN` / "Kho chính" (`V1`); không có API ghi, và `smartinv_app` chỉ có `SELECT` (V3). Mã vị trí đã hiển thị trong chứng từ (4.2b).

### 3.5 Người dùng (8, chỉ OWNER)
| Endpoint | Tham số / body | Thành công | Lỗi |
|---|---|---|---|
| `GET /api/users` | `q` (chuỗi con của username hoặc họ tên), `role`, `active`, `page`, `size`; sắp theo `username, id` | `Page<User>` | 422 (`role` ngoài tập, `page`, `size`); 403 |
| `GET /api/users/{id}` | | `User` | 404 |
| `POST /api/users` | `{username, fullName, role, password}` | 201 `User` | 409 `USERNAME_TAKEN`; 422 theo trường |
| `PATCH /api/users/{id}` | `{fullName}` | `User` (cùng tên là no-op) | 422; 404 |
| `PUT /api/users/{id}/role` | `{role}` | `User` (cùng vai trò là no-op) | 409 `LAST_OWNER`; 422; 404 |
| `POST /api/users/{id}/deactivate` | không body | `User` (đã khóa là no-op) | 409 `LAST_OWNER`; 404 |
| `POST /api/users/{id}/activate` | không body | `User` (đang hoạt động là no-op) | 404 |
| `POST /api/users/{id}/reset-password` | `{newPassword}` | 204 | 422 (chính sách mật khẩu; `SELF_RESET_NOT_ALLOWED`); 404 |

`User` = `{id, username, fullName, role, active, createdAt}`; không có hash hay mật khẩu trong bất kỳ phản hồi nào.
Quy tắc: `username` cắt khoảng trắng, **chữ thường**, `^[a-z0-9][a-z0-9._-]{2,49}$` (3-50 ký tự), bất biến; `fullName` 1-100 ký tự; `role` ∈ {`OWNER`, `MANAGER`, `STAFF`}; mật khẩu: không rỗng, ≥ 12 ký tự, ≤ 72 byte UTF-8, không trùng tên đăng nhập (so sánh sau khi cắt và hạ chữ thường). Tự đặt lại mật khẩu của mình bị từ chối 422 `SELF_RESET_NOT_ALLOWED`: dùng `POST /api/auth/change-password` (đã có ở `/account/password`).
OWNER cuối cùng: hạ quyền hoặc khóa OWNER hoạt động duy nhất trả 409 `LAST_OWNER`. Tự hạ quyền hay tự khóa **được phép khi còn OWNER hoạt động khác**. Mọi ghi quản trị người dùng đi qua khóa tư vấn và đọc lại actor: actor đã bị khóa trong lúc chờ nhận 401, đã bị hạ quyền nhận 403.
Không có xóa người dùng; khóa là cách vô hiệu.

### 3.6 API hỗ trợ đã dùng
`GET /api/auth/me` (phiên), `POST /api/auth/change-password` (đã có). Không thêm endpoint.

## 4. Đối chiếu allowlist BFF

| Kiểm tra | Kết quả |
|---|---|
| 24 endpoint của 4.3 có trong `ALLOWED_ENDPOINTS` | **Có đủ**: users 8, locations 2, suppliers 6, skus 8 |
| Route handler xuất `PUT` và `PATCH` | Có (`src/app/api/[...path]/route.ts`: `GET, POST, PUT, PATCH`) |
| Request ghi qua proxy | `handleProxy`: mọi phương thức khác `GET` coi là ghi → kiểm `Origin` và `X-SI-User`; thiếu `X-SI-User` thì 409 `SESSION_CHANGED` nên **mọi lời gọi ghi phải truyền `userId`** vào `apiFetch` |
| POST không body (activate/deactivate) | Proxy chấp nhận body rỗng; `apiFetch` không gửi `Content-Type` khi không có `json` |
| Giới hạn | JSON 256 KB, timeout 30 giây; đủ cho form danh mục |
| `DELETE` | Không có và không cần |
| Tham số `{id}` | Allowlist nhận 1-19 chữ số; route web của 4.3 giới hạn 15 chữ số (như `/inventory/[skuId]`) để không vượt `Long` |
| Test allowlist hiện có | `allowlist.test.ts` đối chiếu đúng 60 endpoint của `docs/28`; vì **không sửa** `docs/28` và allowlist nên test giữ nguyên |
| Thiếu sót cần bổ sung | Chưa có test proxy cho `PUT` và `PATCH` (`proxy.test.ts` không nhắc): thêm trong 4.3a, không sửa mã proxy |

**Kết luận: không mở rộng allowlist và không sửa proxy.**

## 5. Màn hình, route và điều hướng

### 5.1 Bản đồ route
```
Danh mục
├─ /suppliers                  danh sách NCC            xem: mọi vai trò
│   ├─ /suppliers/new          tạo NCC                  OWNER, MANAGER
│   └─ /suppliers/{id}         chi tiết + hành động     xem: mọi vai trò; ghi: OWNER, MANAGER
│       └─ /suppliers/{id}/edit  sửa NCC                OWNER, MANAGER
├─ /skus                       danh sách SKU            xem: mọi vai trò
│   ├─ /skus/new               tạo SKU                  OWNER, MANAGER
│   └─ /skus/{id}              chi tiết + đơn vị        xem: mọi vai trò
│       └─ /skus/{id}/edit     sửa SKU                  OWNER, MANAGER
Quản trị
└─ /users                      danh sách người dùng     chỉ OWNER
    ├─ /users/new              tạo tài khoản            chỉ OWNER
    └─ /users/{id}             chi tiết + hành động     chỉ OWNER
```
Không có route cho địa điểm (Q12). Các route mới nằm trong nhóm `(app)`, dùng `SessionProvider` và `AppShell` có sẵn.

### 5.2 Menu và breadcrumb
- Bật các mục đã có sẵn trong `nav.ts` bằng cách bỏ `batch`: **SKU** (`/skus`), **Nhà cung cấp** (`/suppliers`) khi triển khai đợt tương ứng; **Người dùng** (`/users`, OWNER) ở 4.3d. Mục có `batch` chỉ bỏ khi đợt đó nghiệm thu; không bật sớm.
- Menu theo vai trò giữ nguyên bảng `docs/29` mục 4: STAFF **thấy** SKU và Nhà cung cấp (chỉ đọc, D5), không thấy Người dùng; MANAGER không thấy Người dùng.
- `breadcrumbsFor` thêm: `/suppliers/new` → "Danh mục / Nhà cung cấp / Thêm mới"; `/suppliers/{id}` → "... / Chi tiết"; `/suppliers/{id}/edit` → "... / Sửa"; tương tự cho `/skus` và `/users` (nhóm "Quản trị"). `isWithin` đã giữ mục menu cha khi ở trang con.
- Từ chi tiết SKU danh mục: liên kết một chiều sang `/inventory/{id}` (tồn kho), `/documents?skuId={id}`, `/alerts?skuId={id}`. Liên kết ngược từ `/inventory/{id}` sang danh mục là thay đổi mã 4.2: chỉ làm khi được duyệt (Q13d, mặc định không).

### 5.3 Nội dung từng màn
| Màn | Nội dung |
|---|---|
| `/suppliers` | Bảng: Tên, Thời gian giao (ngày), Trạng thái. Lọc: ô tìm `q`, Trạng thái (`active`). Bộ lọc và trang nằm trên URL. Nút "Thêm nhà cung cấp" (ẩn với STAFF). Dòng mở bằng click hoặc Enter. Nút Làm mới |
| `/suppliers/{id}` | Facts (tên, thời gian giao, trạng thái); liên kết "SKU của nhà cung cấp này" (`/skus?supplierId={id}`); nút Sửa; Ngừng hoạt động / Kích hoạt lại (có xác nhận); Làm mới. 404 hiện "Không tìm thấy" |
| `/suppliers/new`, `/{id}/edit` | Form 2 trường (`docs/43`); sửa có kiểm tra thay đổi đồng thời |
| `/skus` | Bảng: Mã, Tên, Nhóm, ĐVT, Theo dõi hạn, Tồn tối thiểu (kèm đơn vị), Nhà cung cấp (tên, tra từ danh sách NCC), Trạng thái. Lọc: `q`, `category`, `supplierId` (chọn từ NCC), `active` |
| `/skus/{id}` | Ba khối: **Thông tin chung** (mã, tên, nhóm, ĐVT gốc, theo dõi hạn, NCC, trạng thái); **Thông số bổ sung hàng** (tồn tối thiểu, thời gian giao: "Theo NCC" khi trống, chu kỳ rà soát, tồn an toàn, cảnh báo cận hạn, hạn dùng, mức tiêu thụ thủ công, quy cách đặt, MOQ); **Đơn vị tính** (đơn vị gốc đánh dấu, các đơn vị quy đổi dạng "1 thùng = 12.000 ml"; ở 4.3c có nút "Thêm đơn vị"). Liên kết sang tồn kho, chứng từ, cảnh báo. Sửa; Ngừng dùng / Kích hoạt lại |
| `/skus/new` | Form đủ trường tạo; nhắc rõ đơn vị gốc và "Theo dõi hạn" **không đổi được** sau khi tạo; xác nhận trước khi gửi |
| `/skus/{id}/edit` | Form các trường sửa được; `code`, `baseUnit`, `trackExpiry` hiện chỉ đọc kèm giải thích |
| `/users` | Bảng: Tên đăng nhập, Họ tên, Vai trò (nhãn), Trạng thái, Ngày tạo. Lọc: `q`, Vai trò, Trạng thái |
| `/users/{id}` | Facts; hành động: Sửa họ tên, Đổi vai trò, Khóa/Mở (xác nhận), Đặt lại mật khẩu (ẩn với chính mình, thay bằng liên kết tới `/account/password`). Ghi chú về token còn hiệu lực (F4) |
| `/users/new` | Tên đăng nhập, Họ tên, Vai trò, Mật khẩu, Nhập lại mật khẩu |

Giao diện giữ Design System 4.1/4.2: bảng chặt, không thẻ phình to; cột nhóm 2 trên màn rộng cho form SKU, 1 cột dưới 1024 px; vùng chạm 44 px cho tablet (lớp `pointer-coarse` có sẵn); phím `/` để tìm, ↑ ↓ Enter trên bảng.

## 6. Kiến trúc form và thao tác ghi dùng chung (tóm tắt)

Toàn văn, kèm bảng lỗi và cấu trúc file: **`docs/43`**. Tóm tắt các quyết định kiến trúc:

1. **Không dùng lại `useDraft` và `write-intent`** (thiết kế cho `requestId`). Dùng trực tiếp `draft-store`, qua hook mới `useFormDraft`; chỉ form **tạo** có nháp.
2. **Phân loại thao tác theo idempotency** (`docs/43` mục 2): PUT, activate/deactivate, PATCH họ tên, đổi vai trò, đặt lại mật khẩu là idempotent theo bản chất; tạo NCC, SKU, người dùng, đơn vị được bảo vệ bằng **khóa duy nhất tự nhiên** (409 nếu gửi trùng).
3. **Không tự động thử lại thao tác ghi** (TanStack Query đã đặt `mutations.retry = false`).
4. **Kết quả chưa rõ** (mất mạng, 5xx, 502/503/504, timeout): hiện trạng thái "Chưa rõ kết quả", nút **Kiểm tra** (đọc lại theo khóa tự nhiên) trước khi cho **Gửi lại** thủ công.
5. **Chống gửi lặp**: khóa bằng `useRef` và nút `loading`; Enter không gửi lần hai.
6. **Lỗi theo trường**: `errors[].field` ánh xạ vào đúng ô; 409 `*_TAKEN` gắn vào ô khóa; còn lại vào `ErrorAlert` (có mã dò log).
7. **Mật khẩu** không vào nháp, storage, URL hay `useMutation` (mutation cache giữ biến trong bộ nhớ): lời gọi có mật khẩu dùng `apiFetch` trực tiếp, state được xóa sau khi xong.
8. **Rời form chưa lưu**: `beforeunload`, chặn liên kết nội bộ và Back (Q7).
9. **Làm mới cache** sau ghi thành công: ghi đè cache chi tiết bằng phản hồi, làm mất hiệu lực danh sách `["catalog", ...]` và toàn bộ `["inventory"]` (xem `docs/43` mục 10).

## 7. Tình huống lỗi, bảo mật, phiên và cache

"Kiểm bằng": U = unit test (Vitest, jsdom); E = E2E (Playwright, Backend thật); M = kiểm thủ công.

| # | Tình huống | Hành vi mong đợi | Kiểm bằng |
|---|---|---|---|
| 1 | 401 `UNAUTHENTICATED` khi đang lưu | Hộp đăng nhập lại hiện, form giữ nguyên, không gửi lại tự động; lần gửi đó **chắc chắn chưa ghi** (4xx). Đăng nhập xong bấm Lưu lại | U, E |
| 2 | 409 `SESSION_CHANGED` (tab khác đã đăng nhập tài khoản khác) | Màn "Tài khoản trên trình duyệt đã đổi"; form hủy; nháp của tài khoản cũ còn nguyên, **không** khôi phục cho tài khoản mới | U, E |
| 3 | 403 `FORBIDDEN` (vừa bị hạ quyền) | Thông báo lỗi có mã dò log; `me` được tải lại, menu và nút cập nhật; form tạo/sửa chuyển sang "Không có quyền" | U, E |
| 4 | Tài khoản bị khóa trong lúc đang dùng | Lời gọi kế tiếp 401 → hộp "Phiên đã hết"; đăng nhập lại trả `INVALID_CREDENTIALS` (F5) | E |
| 5 | Vào thẳng URL ghi khi không đủ quyền (STAFF vào `/suppliers/new`, MANAGER vào `/users`) | Panel "Không có quyền", **không gọi API** liên quan (kiểm bằng ghi lại request như 4.2c) | U, E |
| 6 | Gọi ghi qua BFF bằng tay (STAFF `POST /api/suppliers`, MANAGER `GET /api/users`) | Backend trả 403 `FORBIDDEN`; proxy không chặn thay | E |
| 7 | 409 `SUPPLIER_NAME_TAKEN`, `SKU_CODE_TAKEN`, `USERNAME_TAKEN`, `UNIT_CODE_TAKEN` | Lỗi nằm ở ô khóa; mọi ô khác giữ nguyên; tên đã được chuẩn hóa hiển thị đúng như Backend | U, E |
| 8 | 422 `errors[]` | Mỗi lỗi vào đúng ô, focus ô lỗi đầu tiên; lỗi có `field` lạ hiện ở đầu form | U, E |
| 9 | 400 `BAD_REQUEST` (kiểu JSON sai) | `ErrorAlert` kèm mã dò log; kiểm tra phía client phải làm tình huống này không xảy ra | U |
| 10 | Mất mạng hoặc 502/504/5xx khi tạo | "Chưa rõ kết quả"; Kiểm tra: tìm theo khóa tự nhiên; thấy thì mở bản ghi, không thấy thì cho Gửi lại | U, E (dùng `route.fetch()` rồi `route.abort()` để mô phỏng "đã ghi nhưng mất phản hồi") |
| 11 | Mất mạng khi PUT | Đọc lại bản ghi; trùng nội dung đã gửi thì báo đã lưu; khác thì cho Gửi lại | U, E |
| 12 | Hai người sửa cùng SKU | Trước khi PUT, đọc lại và so với bản gốc: khác thì chặn bằng hộp "Dữ liệu đã đổi" nêu trường khác, cho **Tải lại** hoặc **Ghi đè bằng nội dung của tôi** | U, E |
| 13 | Hai tab tạo cùng mã SKU | Tab sau nhận 409, lỗi ở ô `code` | E |
| 14 | Bấm hai lần hoặc giữ Enter | Một request duy nhất (đếm request trong E2E) | U, E |
| 15 | Đổi tài khoản trên cùng trình duyệt | Cache bị hủy (đã có ở 4.1); `/users` không còn dữ liệu cũ; E2E: OWNER xem danh sách người dùng → đăng xuất → STAFF vào `/users` thấy panel, không có request | E |
| 16 | Đổi vai trò của chính mình (Q8) | Sau khi thành công: tải lại toàn trang (`hardNavigate("/")`) để menu và cache theo vai trò mới | U, E |
| 17 | Tự khóa tài khoản đang dùng (Q8) | Xác nhận mạnh; thành công thì phiên kết thúc (lời gọi kế tiếp 401) và đưa về đăng nhập | U, E |
| 18 | OWNER cuối cùng | Khóa hay hạ quyền OWNER hoạt động duy nhất: thông báo "Hệ thống phải còn ít nhất một OWNER đang hoạt động" từ 409 `LAST_OWNER`; không thay đổi gì | U (mô phỏng 409), E (OWNER bootstrap tự khóa mình khi là OWNER hoạt động duy nhất → bị từ chối, không đổi trạng thái; mọi OWNER do test tạo phải được khóa lại trong `finally`) |
| 19 | Đặt lại mật khẩu | Mật khẩu không xuất hiện trong URL, storage, nháp, log, `console`; ô được xóa khi xong; thông điệp nêu token cũ còn hiệu lực (F4) | U, E (quét sessionStorage, localStorage, URL) |
| 20 | Nháp tạo | Lưu `username`, họ tên, vai trò; **không** lưu mật khẩu; khôi phục đúng tài khoản; đăng xuất hỏi xác nhận xóa nháp (cơ chế sẵn có) | U, E |
| 21 | Dữ liệu từ DB có ký tự HTML | Hiển thị dạng văn bản (React thoát ký tự; không dùng `dangerouslySetInnerHTML`: đã kiểm bằng grep) | U |
| 22 | CSRF | `Origin` + `SameSite=Lax` + `X-SI-User` (có sẵn; áp dụng cho PUT/PATCH vì `method !== "GET"`) | E (mở rộng `security.spec`) |
| 23 | Danh sách lớn | NCC > 100: bảng tra tên NCC gom nhiều trang (Q14); SKU phân trang theo URL | U |
| 24 | Số vượt phạm vi, ô số có chữ | Chặn ở client trước khi gửi (`docs/43` mục 13) | U |

## 8. Chia đợt và tiêu chí nghiệm thu

### 8.1 Đánh giá cách chia đề xuất (4.3a-4.3e)
| Tiêu chí | Nhận xét |
|---|---|
| Phụ thuộc | SKU cần danh sách NCC (chỉ **đọc**) để chọn NCC; Đơn vị cần chi tiết SKU; Người dùng độc lập với danh mục. Thứ tự a → b → c khớp phụ thuộc thật; d độc lập |
| Độ phức tạp | NCC đơn giản (2 trường) nên là mẫu tốt để chốt nền tảng form. SKU lớn nhất (15 trường, PUT thay toàn bộ, tra tên NCC). Người dùng rủi ro bảo mật cao nhất (mật khẩu, vai trò, OWNER cuối, phiên/cache) |
| Tái sử dụng form | Nền tảng (validator, ánh xạ lỗi, nháp, chặn rời trang, kiểm tra thay đổi đồng thời, xác nhận) được xây ở **4.3a** rồi tái dùng; vì vậy 4.3a lớn hơn phạm vi "chỉ NCC" cho thấy |
| Phạm vi test | Mỗi đợt có E2E độc lập; đợt cuối chạy `Test-Full` một lần |
| Nhận xét | Cách chia hợp lý. Cần ghi rõ: 4.3a gồm **nền tảng + NCC**; 4.3c nhỏ (một hộp thoại) nhưng giữ riêng vì tính bất biến của đơn vị cần test và xác nhận riêng |

Phương án khác: (B) gộp 4.3c vào 4.3b: ít lần bàn giao hơn, nhưng đợt SKU nặng thêm; (C) làm Người dùng trước SKU: kiểm nền tảng form với mật khẩu sớm hơn, đổi lại danh mục chính (SKU) đến muộn hơn. Q1.

### 8.2 Các đợt
Mỗi đợt dừng chờ nghiệm thu; không tự đánh dấu COMPLETED. Số test là **ước lượng để lập kế hoạch**, không phải cam kết; số thực tế ghi ở hướng dẫn từng đợt, baseline chỉ tăng.

| Đợt | Phạm vi | Tiêu chí nghiệm thu chính | Ước lượng thêm (unit / E2E) |
|---|---|---|---|
| **4.3a Nền tảng + Nhà cung cấp** | Nền tảng form (`docs/43`): validator, ánh xạ lỗi, nháp tạo, chặn rời trang, kiểm tra thay đổi đồng thời, hộp xác nhận ghi; bảng tra NCC; `canManageCatalog`; panel "Không có quyền"; bật menu "Nhà cung cấp"; danh sách, chi tiết, tạo, sửa, khóa/mở NCC; test proxy cho PUT/PATCH | Đủ luồng NCC cho OWNER và MANAGER; STAFF chỉ đọc (menu, URL trực tiếp, gọi ghi qua BFF đều bị chặn đúng); 409 tên trùng ở ô tên; PUT xóa `leadTimeDays` khi để trống và có cảnh báo; kết quả chưa rõ xử lý đúng; không gửi lặp; `Test-Web` PASS, `CI` và `Web CI` xanh trên đúng commit | +35 / +10 |
| **4.3b SKU** | Danh sách (lọc `q`, nhóm, NCC, trạng thái), chi tiết, tạo, sửa, khóa/mở; tên NCC; liên kết sang tồn kho, chứng từ, cảnh báo; bật menu "SKU"; kiểu `SkuDetail` đầy đủ | PUT luôn từ `GET /api/skus/{id}`, không mất trường tùy chọn; `code`, `baseUnit`, `trackExpiry` chỉ đọc khi sửa và có xác nhận khi tạo; NCC khóa không chọn mới được nhưng giữ được; số thập phân theo `docs/43` mục 13; đối chiếu chi tiết SKU 4.2 vẫn đúng sau khi sửa (cache làm mới); `Test-Web` PASS, CI xanh | +40 / +12 |
| **4.3c Đơn vị và quy đổi** | Khối "Đơn vị tính" ở chi tiết SKU, hộp thoại "Thêm đơn vị" (xem trước "1 thùng = 12.000 ml", mã đã chuẩn hóa), xác nhận vì bất biến | Hệ số hiển thị rõ; `factor` < 2 và mã trùng (kể cả mã đơn vị gốc) bị từ chối đúng ô; không có nút sửa/xóa; thêm cho SKU đang khóa vẫn được; mã đơn vị chuẩn hóa chữ thường giống Backend; `Test-Web` PASS, CI xanh | +12 / +5 |
| **4.3d Người dùng** | Danh sách, chi tiết, tạo, sửa họ tên, đổi vai trò, khóa/mở, đặt lại mật khẩu; bật menu "Người dùng"; xử lý OWNER cuối và thao tác với chính mình; Q13c nếu được duyệt | Chỉ OWNER vào được (MANAGER, STAFF, URL trực tiếp, gọi qua BFF); mật khẩu không rò rỉ; 409 `LAST_OWNER` hiển thị đúng; tài khoản mới đăng nhập được; đổi vai trò và khóa có hiệu lực ngay ở phiên đang mở của người bị tác động; `Test-Web` PASS, CI xanh | +40 / +14 |
| **4.3e Tích hợp và nghiệm thu** | Kiểm tra chéo (ma trận vai trò × route × thao tác, cache giữa các tài khoản, phiên); rà `docs/43` với mã thực tế; cập nhật `docs/36` (bảng baseline), `docs/29`/`docs/30` nếu cần, `PROJECT_PROGRESS.md`; hướng dẫn kiểm tay | `Test-Full.ps1` PASS (Backend 859/859 không đổi); `CI` và `Web CI` xanh trên đúng commit; chủ dự án xác nhận mới COMPLETED | +4 / +8 |

Ước lượng tích lũy: khoảng 263 unit và 93 E2E sau 4.3e (từ 172 và 44). Mỗi đợt nâng `ops/web-test-baseline.json` đúng bằng số thực tế (ngoại lệ đã duyệt: chỉ tăng số thì vẫn nghiệm thu bằng `Test-Web`).

Đánh số tài liệu dự kiến: `docs/44` (hướng dẫn 4.3a), `45` (4.3b), `46` (4.3c), `47` (4.3d), `48` (nghiệm thu 4.3).

## 9. Kế hoạch kiểm thử

Giữ nguyên toàn bộ test hiện có (172 unit, 44 E2E); không xóa, skip, thay thế hay làm yếu assertion. Test mới dùng database dùng một lần của `Test-Web`, không chạm `smartinv_dev`. Không dùng dữ liệu giả trong runtime; unit test dùng fake chỉ trong `tests/`.

### 9.1 Unit test (Vitest, Testing Library, jsdom)
| Nhóm | Nội dung kiểm |
|---|---|
| Validator | Mỗi quy tắc của mục 3 và `docs/43` mục 13 tại biên (2/40/41 ký tự mã SKU; 1/150/151 tên; `factor` 1/2; 72/73 byte mật khẩu; ký tự đa byte; số 15/16 chữ số; `manualDailyUsage` 3/4 chữ số thập phân; dấu chấm bị từ chối) |
| Chuẩn hóa | `code` chữ hoa, `unitCode` và `username` chữ thường, cắt khoảng trắng; bản xem trước giống Backend |
| Ánh xạ lỗi | `errors[]` → ô; mã `*_TAKEN`; `LAST_OWNER`; lỗi lạ → đầu form; `StaleSessionError` bị bỏ qua im lặng |
| Phân loại kết quả | 4xx là chắc chắn thất bại; 0/5xx/timeout là chưa rõ (dùng lại `isDefinitiveRejection`) |
| Form | Trạng thái submitting; khóa gửi lặp (hai lần bấm, Enter hai lần chỉ một request); lỗi theo trường; focus ô lỗi; bỏ trường rỗng thành `null` đúng ở PUT; cảnh báo khi xóa giá trị tùy chọn |
| Nháp | Lưu và khôi phục đúng `userId`; **không có** khóa chứa `password`; không khôi phục cho tài khoản khác; xóa khi thành công hoặc bỏ nháp |
| Chặn rời trang | `beforeunload` khi dirty; chặn liên kết; không cảnh báo sau khi lưu |
| Kiểm tra thay đổi đồng thời | Khác bản gốc thì chặn; giống thì gửi; chọn Ghi đè gửi đúng nội dung form |
| Quyền | `canManageCatalog` và `isOwner`; nút ẩn với STAFF; panel "Không có quyền" không phát request |
| Menu | Mục 4.3 là link khi đến đợt tương ứng; STAFF thấy SKU/NCC, không thấy Người dùng; breadcrumb mới |
| Proxy | `PUT` và `PATCH` đi qua với `X-SI-User`, `Origin` và đúng body; thiếu `X-SI-User` thì 409 |
| Danh sách | Lọc và trang nằm trên URL; trạng thái tải/rỗng/lỗi; bảng tra tên NCC gom nhiều trang |
| Hiển thị | `formatWithUnit`, "1 thùng = 12.000 ml", "Theo NCC" khi trống |

### 9.2 E2E (Playwright, Backend thật)
Thêm hàm chuẩn bị dữ liệu bằng API thật vào `e2e/support/backend.ts`: `seedCatalog()` (nhóm hàng và NCC có thẻ duy nhất) và mở rộng `createAccount` để tạo OWNER; mọi tài khoản OWNER do test tạo phải được khóa lại ở `finally`; **không bao giờ** đổi mật khẩu, vai trò hay khóa tài khoản OWNER bootstrap.
| File | Kịch bản chính |
|---|---|
| `suppliers.spec.ts` | Tạo, sửa, khóa/mở; tên trùng; xóa `leadTimeDays` bằng để trống; STAFF chỉ đọc; URL trực tiếp; request ghi từ STAFF qua BFF bị 403; kết quả chưa rõ (`route.fetch()` + `route.abort()`); một request khi bấm đúp |
| `skus.spec.ts` | Tạo (mặc định đúng, đơn vị gốc tự có); mã trùng; sửa không mất trường; xóa trường tùy chọn có cảnh báo; thay đổi đồng thời (đổi qua API rồi lưu) → hộp cảnh báo; NCC khóa; lọc theo NCC từ liên kết; liên kết sang tồn kho; STAFF chỉ đọc |
| `units.spec.ts` | Thêm đơn vị, hiển thị quy đổi; `factor` 1 bị từ chối; mã trùng đơn vị gốc; sau khi thêm, form nhập kho 4.4 chưa có nên kiểm bằng `GET /api/skus/{id}/units` qua API |
| `users.spec.ts` | Tạo → tài khoản mới đăng nhập được; sửa họ tên; đổi vai trò (người bị đổi thấy quyền mới ở request kế tiếp); khóa → đăng nhập bị từ chối, mở → được lại; đặt lại mật khẩu → mật khẩu mới đăng nhập được; OWNER cuối bị từ chối; mật khẩu không có trong storage/URL; MANAGER và STAFF không vào được; cache không rò rỉ giữa tài khoản |
| `security.spec.ts`, `roles.spec.ts` | Bổ sung (không sửa test cũ): ma trận quyền gọi ghi qua BFF; STAFF thấy mục SKU/NCC; MANAGER không thấy Người dùng như cũ |

Mọi E2E tự dọn (khóa tài khoản đã tạo), dùng thẻ ngẫu nhiên trong tên để độc lập thứ tự (như `seedStock` và `seedAlerts`).

### 9.3 Kiểm thử thủ công (Windows, Chrome; Backend và web chạy local)
1. Chủ dự án chạy các luồng chính của từng đợt bằng ba vai trò (OWNER, MANAGER, STAFF) trên `smartinv_dev`; bàn phím thuần (Tab, Enter, Esc, `/`, ↑ ↓).
2. Tablet 768 px dọc và ngang: form, bảng, hộp thoại không tràn, nút đủ lớn.
3. Hết phiên giữa lúc nhập form: hộp đăng nhập lại hiện, nội dung còn nguyên, lưu được sau khi đăng nhập.
4. Ngắt mạng (Chrome DevTools offline) lúc bấm Lưu: thấy "Chưa rõ kết quả", Kiểm tra hoạt động.
5. Hai cửa sổ cùng sửa một SKU.
6. Đổi vai trò một tài khoản đang đăng nhập ở cửa sổ khác; khóa tài khoản đang đăng nhập.
7. Dữ liệu tiếng Việt có dấu, tên rất dài, mã SKU viết thường (được chuẩn hóa), nhiều NCC (> 100) nếu dựng được.
8. Thử một tên NCC chứa `<script>`: hiển thị nguyên văn.

## 10. Script nghiệm thu cho từng đợt

Tuân thủ `docs/36`. Mốc so sánh: `b5c4928` (đến khi có `Test-Full` PASS mới).

| Đợt | Thay đổi dự kiến | Khi đang làm | Nghiệm thu cục bộ |
|---|---|---|---|
| 4.3a-4.3d | Chỉ `admin-web/`, tài liệu (khác `docs/28`) và `ops/web-test-baseline.json` (chỉ tăng số) | `npm run lint`, `npm run typecheck`, `npx vitest related --run <file>`, `npm test` khi sửa phần dùng chung (BFF, `components/data`, `components/ui`, phiên, `nav.ts`), `Test-Web.ps1 -Spec <file>` (PARTIAL) | `Test-Web.ps1` đầy đủ, không `-Spec`, `-E2eOnly`, `-Jar`; commit trước, cây sạch, ghi `git rev-parse --short HEAD` và thư mục báo cáo; push; `CI` và `Web CI` xanh trên đúng commit |
| 4.3e | Như trên, cộng cập nhật tài liệu | như trên | **`Test-Full.ps1`** một lần (kết thúc Phase 4.3), rồi push và xem CI |

Điều kiện chuyển sang `Test-Full` ở bất kỳ đợt nào: có thay đổi ở `backend/`, `ops/` (trừ ngoại lệ tăng số baseline), `.github/`, `.gitattributes` hoặc `docs/28`. Kiểm bằng:
```powershell
git diff --name-only b5c4928 -- backend ops .github .gitattributes docs/28_api_contract.md
git diff b5c4928 -- ops
git status --short
```
Lưu ý (`docs/36` mục 3, 6): `Test-Web.ps1` không build Backend, dùng jar sẵn có và kiểm dấu build; nếu dừng ở mục `jar Backend hop le` thì chạy `.\ops\Test-All.ps1` rồi chạy lại. Không chạy lặp bước đã nằm trong script nghiệm thu. `-SkipInstall` chỉ dùng khi `package-lock.json` không đổi (4.3 không thêm dependency).

## 11. Quyết định

### 11.0 Kết quả duyệt 15/12/2026

Chủ dự án đồng ý mặc định Q1-Q16 với các điều chỉnh dưới đây. **Khi khác với bảng 11.1, điều chỉnh này là bản có hiệu lực.**

| Q | Điều chỉnh đã duyệt |
|---|---|
| Q4 | Bỏ "Gửi lại không kiểm tra" với thao tác có API đọc để xác minh. Bắt buộc kiểm tra trước khi gửi lại thủ công; không tự retry. Khóa duy nhất tự nhiên **không** được coi là cơ chế idempotency hoàn chỉnh, và lỗi trùng mã hay tên **không** được dùng để kết luận lần gửi trước thành công. Không cho đổi khóa tự nhiên của bản ghi có kết quả chưa rõ trước khi xác minh xong. Đặt lại mật khẩu không xác minh được bằng API đọc: phải giải thích giới hạn và có xác nhận riêng trước khi gửi lại (làm ở 4.3d). Không lưu mật khẩu ở nháp, cache, storage, log |
| Q5 | Đọc lại trước khi PUT, cảnh báo nếu khác baseline của form; GET thất bại thì không gửi PUT; hiện cả giá trị người dùng nhập và giá trị hiện tại; chọn ghi đè thì **đọc lại thêm một lần ngay trước khi gửi PUT**. Đây chỉ giảm nguy cơ ghi đè, không chống xung đột tuyệt đối vì Backend chưa có version hay ETag. Không sửa Backend trong 4.3 |
| Q7 | Dùng `beforeunload`, chặn liên kết nội bộ, và xác nhận khi bấm Hủy hoặc quay về danh sách lúc chưa lưu. **Hoãn** kỹ thuật chèn lịch sử đệm bằng `popstate`: nút Back/Forward của trình duyệt không có cảnh báo (giới hạn đã ghi ở `docs/43` mục 8). Không cảnh báo khi form chưa đổi hay đã lưu |
| Q8 | Cho sửa họ tên; đổi mật khẩu qua trang tài khoản; **không** hiện chức năng tự đặt lại mật khẩu; cho tự hạ quyền nếu Backend cho phép, kèm xác nhận mạnh và xử lý lại phiên, quyền, menu, cache sau thành công; **không cho tự khóa tài khoản trên giao diện** (đổi so với mặc định). Không đổi quy tắc Backend; giữ đủ test `LAST_OWNER` và phân quyền Backend. Nội dung xác nhận khóa/mở và đặt lại mật khẩu phản ánh đúng giới hạn token hiện tại (làm ở 4.3d) |
| Q9 | Banner trong trang có `role="status"`; không thêm Toast, dependency, hay sửa App Shell |
| Q13 | Duyệt a, b, c; giữ d là không. Khi vai trò của tài khoản hiện tại đổi: hủy query đang chạy, xóa cache theo quyền cũ, ngăn phản hồi của quyền cũ ghi lại cache, menu và quyền truy cập cập nhật, có test MANAGER thành STAFF với dữ liệu giá nhập. Không sửa chức năng 4.1/4.2 ngoài phạm vi này |
| Q14 | Tải nhiều trang làm bảng tra NCC. Vượt 20 trang thì báo danh sách chưa đầy đủ; không hiển thị sai tên NCC, không vô tình xóa liên kết NCC hiện tại khi lưu SKU (làm ở 4.3b) |
| Khác | Giữ `docs/36` và baseline; nghiệm thu 4.3a-4.3d bằng `Test-Web.ps1` đầy đủ; `-Spec` chỉ để phát triển (PARTIAL); `Test-Full.ps1` khi kết thúc 4.3e hoặc khi có thay đổi bắt buộc. Chỉ triển khai 4.3a; nền tảng form tái dùng được nhưng không làm trước nghiệp vụ SKU, đơn vị, người dùng; không dựng abstraction chưa có nhu cầu |

### 11.1 Đề xuất ban đầu (đã duyệt, trừ chỗ khác ở 11.0)

Mặc định là phương án đề xuất; chọn khác thì ghi rõ số câu.

| # | Câu hỏi | Mặc định | Ưu điểm | Nhược điểm / phương án khác |
|---|---|---|---|---|
| Q1 | Cách chia đợt | **A**: 4.3a Nền tảng + NCC → 4.3b SKU → 4.3c Đơn vị → 4.3d Người dùng → 4.3e Nghiệm thu | Khớp phụ thuộc; mẫu đơn giản nhất làm nền; mỗi đợt nghiệm thu được | 4.3a nặng hơn tên gọi. B: gộp 4.3c vào 4.3b (ít bàn giao hơn, đợt SKU nặng hơn). C: Người dùng trước SKU (kiểm mật khẩu sớm, SKU đến muộn) |
| Q2 | Nền tảng form nằm ở đâu | Trong 4.3a cùng NCC | Có màn dùng ngay, không "trang demo", test được bằng E2E | Đợt đầu lớn. Khác: đợt 4.3a0 chỉ có nền tảng (chỉ unit test, như 4.1c) |
| Q3 | Tạo và sửa | Trang riêng (`/new`, `/{id}/edit`) | URL rõ, dễ bàn phím, dễ chặn rời trang, form SKU dài cần chỗ | Nhiều route hơn. Khác: hộp thoại cho NCC |
| Q4 | Sau "chưa rõ kết quả" | Cho **Kiểm tra** (đọc lại theo khóa tự nhiên), sau đó cho **Gửi lại** thủ công | An toàn nhờ khóa duy nhất và PUT idempotent; không làm người dùng kẹt | Phức tạp hơn một chút. Khác: khóa Gửi lại cho đến khi người dùng tự kiểm tra (chắc chắn hơn nhưng chậm) |
| Q5 | Kiểm tra thay đổi đồng thời trước khi PUT | **Có** (một `GET` thêm) | Chặn ghi đè im lặng (F3) mà không cần đổi Backend | Vẫn có khoảng trống rất nhỏ giữa GET và PUT; thêm một request. Khác: bỏ qua, chấp nhận ghi đè |
| Q6 | Nháp | Chỉ form **tạo** | Tránh nháp cũ đè lên dữ liệu đã đổi của form sửa; hết phiên không mất nội dung vì trang giữ trạng thái | Sửa dở dang mất khi tải lại trang (đã có cảnh báo rời trang). Khác: nháp cả form sửa kèm so sánh bản gốc |
| Q7 | Cảnh báo rời form chưa lưu | `beforeunload` + chặn liên kết nội bộ + nút Back (popstate) | Bao phủ đủ đường rời trang | App Router không có sự kiện chuyển trang chính thức: kỹ thuật popstate dễ hỏng. **Phương án lùi đã duyệt trước:** nếu E2E ở 4.3a không ổn định, bỏ phần Back, giữ `beforeunload` và chặn liên kết, ghi vào giới hạn |
| Q8 | Người dùng tự thao tác với mình (khóa, hạ quyền) | **Cho phép** như Backend, kèm hộp xác nhận mạnh, xử lý sau thành công (tải lại trang hoặc về đăng nhập); đặt lại mật khẩu của chính mình thì ẩn nút, chỉ liên kết `/account/password` | Không bỏ khả năng hợp lệ (OWNER chuyển giao); Backend vẫn chặn OWNER cuối; E2E kiểm được `LAST_OWNER` an toàn | Có thể tự khóa mình khi còn OWNER khác. Khác: chặn hẳn trên UI (an toàn hơn, nhưng không kiểm `LAST_OWNER` qua giao diện được và mất khả năng hợp lệ) |
| Q9 | Thông báo thành công | **Banner trong trang** (`role="status"`); sau khi tạo thì chuyển sang chi tiết với `?notice=created` rồi xóa tham số | Không thêm thành phần toàn cục, không đụng App Shell | Đề bài nhắc toast. Khác: thêm Toast bằng Radix (sẵn trong `radix-ui`), cần sửa App Shell |
| Q10 | Nhập số thập phân (`manualDailyUsage`) | Chỉ **dấu phẩy** làm dấu thập phân (vi-VN); dấu chấm bị từ chối kèm gợi ý | Không hiểu nhầm "1.000" là 1 hay 1000 | Người nhập quen dấu chấm phải sửa. Khác: nhận cả hai (dễ nhập sai nghìn/thập phân) |
| Q11 | STAFF với danh mục | Thấy menu SKU và NCC, **chỉ đọc**; nút ghi ẩn; URL ghi hiện "Không có quyền" | Đúng D5 và `docs/29` | Không có |
| Q12 | Địa điểm | **Không có màn hình** trong 4.3 (đã có `locationCode` ở chứng từ) | Chỉ có một địa điểm `MAIN`; không thêm phạm vi | Khác: một trang đọc "Địa điểm" (1 trang, ~3 test, giá trị thấp) |
| Q13 | Chạm vào mã đã nghiệm thu | (a) `nav.ts`: bật menu và thêm breadcrumb **(bắt buộc)**; (b) `shell.test.tsx`: đổi ví dụ mục mờ sang đợt 4.4 và cập nhật danh sách link, **giữ nguyên ý kiểm** (tiền lệ `docs/40` mục 3); (c) `session-provider.tsx`/`query-client.ts`: xóa cache khi vai trò của chính mình đổi (F6) **có**; (d) liên kết ngược từ `/inventory/{id}` sang danh mục **không** | (c) đáp ứng yêu cầu kiểm soát cache khi quyền đổi | (c) sửa mã 4.1 (nhỏ, có test); (d) thêm tiện lợi nhưng sửa mã 4.2 |
| Q14 | Tên NCC trên danh sách và bộ lọc SKU | Tải toàn bộ NCC (`size=100`, nhiều trang, tối đa 20 trang) làm bảng tra; vượt thì cảnh báo | API SKU chỉ có `supplierId` | N+1 request khi NCC > 100 (hiếm). Khác: chỉ hiện mã NCC |
| Q15 | Sau khi tạo SKU | Chuyển sang chi tiết, kèm lời nhắc "Thêm đơn vị quy đổi" | Không có bước ghi hai pha dở dang | Thêm một thao tác. Khác: gộp đơn vị vào form tạo (ghi hai lần, có thể dở dang) |
| Q16 | Tạo tài khoản | OWNER **nhập tay** mật khẩu | Không thêm phạm vi | Không có nút sinh mật khẩu. Khác: nút "Tạo mật khẩu ngẫu nhiên" hiển thị một lần (thêm phạm vi, thêm rủi ro) |

## 12. Đồng bộ `PROJECT_PROGRESS.md`

Đã chỉnh trong gói này (chỉ sửa những chỗ đã cũ, không đổi lịch sử nghiệm thu):
| Chỗ | Trước | Sau |
|---|---|---|
| Dòng giai đoạn 04 (bảng đầu) | "chưa bắt đầu 4.3 (lập kế hoạch ở đoạn chat mới)" | Đã lập kế hoạch 4.3 (`docs/42`, `docs/43`), chờ duyệt, chưa triển khai |
| Bảng giai đoạn 04 | Dừng ở "Bảo trì B" | Thêm hàng 4.3a-4.3e ở trạng thái "đề xuất, chờ duyệt" |
| "Lần `Test-Full` PASS gần nhất được ghi nhận" | `full-20261214-225039`, commit `09b8bfc`, Admin Web 173/173, `CI` #37, `Web CI` #9 | `full-20261215-173637`, commit `b5c4928`, Backend 859/859, Admin Web 232/232, `CI` #44, `Web CI` #16 (khớp `docs/36` mục 7) |
| Baseline web | "152 unit, 36 E2E ... 4.2c nâng lên 172, 44" | Baseline hiện hành 172 unit, 44 E2E; nêu rõ là test case |
| `WasteGuardsIT` "Đã sửa, chờ chủ dự án kiểm" | còn ghi chờ kiểm | Đã xác nhận 14/12/2026 (dòng ngay trên cùng đoạn đã ghi xác nhận; `Test-Full` các lần sau PASS 859/859); giữ câu "một số test khác vẫn tìm chuỗi số trong toàn bộ JSON" |
| Mã hóa `.env.local` "Đã sửa, chờ chủ dự án kiểm" | còn ghi chờ kiểm | Đã xác nhận 14/12/2026 (`docs/34` mục 9, in `True`) |
| "Việc nhỏ tồn đọng" (hai file cũ ở Project Docs) | còn mở | Đã xử lý: Project Docs hiện không còn file nào (kiểm 15/12/2026) |
| Mục "Bàn giao" | "Việc cần chốt đầu tiên: CORS" | CORS đã chốt ở C1 (`docs/30`); chỉ tới `docs/42` cho Phase 4.3 |

Không đổi: các dòng nghiệm thu 4.1b và 4.1c ghi "chưa kiểm `Web CI`/`CI`" là ghi chép lịch sử của thời điểm đó; mình không kiểm được GitHub Actions nên không sửa. Nếu bạn có số `Web CI` của hai commit đó, gửi để cập nhật.

## 13. Ngoài phạm vi và giới hạn giữ nguyên

- Không làm: ghi kho (4.4), kiểm kê, đảo phiếu, gợi ý nhập, đơn đã đặt, nhật ký, import CSV; quản trị địa điểm hoặc đa kho; sửa hay xóa đơn vị; đổi đơn vị gốc; xóa NCC, SKU, người dùng.
- Giữ giới hạn: C3 (giới hạn đăng nhập theo IP của máy chủ web) trước production; token không thu hồi (F4); không có version cho PUT (F3).
- Không sửa Backend, migration V1-V4, API contract, allowlist, proxy, CI, Web CI, dependency. Nếu trong lúc làm phát hiện lỗi hay thiếu sót Backend, sẽ báo kèm bằng chứng, ảnh hưởng và phương án; không tự sửa.

## 14. Áp dụng gói tài liệu này (PowerShell)

```powershell
cd D:\University\Project\Smart_Inventory
git fetch origin
git log -1 --oneline        # mong doi 03c4ac6
git status --short          # nen sach
tar -xf .\smart-inventory-4.3-plan.zip
git status --short          # chi: docs\42, docs\43, PROJECT_PROGRESS.md
git diff --stat
```
Gói chỉ có tài liệu (không chạm `backend`, `ops`, `admin-web`, `.github`, `docs/28`), nên không cần `Test-Web` hay `Test-Full`. Sau khi xem và duyệt:
```powershell
git add -- docs PROJECT_PROGRESS.md
git commit -m "docs: plan phase 4.3 master data and user management"
git push
```
Rồi xem `CI` và `Web CI` của commit này không đỏ. Sau khi bạn trả lời các câu ở mục 11, mình triển khai 4.3a, bàn giao ZIP, hướng dẫn PowerShell và dừng chờ nghiệm thu.
