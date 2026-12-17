# Phase 4.3d: Người dùng (bàn giao)

Trạng thái: **LOCAL ACCEPTANCE PASS (17/12/2026), COMPLETED về mặt local.** Bằng chứng: báo cáo `20261217-132109-73d1` trên commit `3b4838e`, `commitDirty = False` (mục 11). CI: CI PENDING tại thời điểm ghi (không chặn đợt kế tiếp theo cải tiến C). Baseline chốt 384 unit / 91 E2E.
Kế hoạch đã duyệt: `docs/49` (U1-U12 theo mặc định, kèm 11 yêu cầu bổ sung ngày 17/12/2026). Nền: commit `8403eaa`, `Test-Web.ps1` baseline 332 unit / 76 E2E. Áp dụng cải tiến B và C (`docs/36` mục 9-10): đợt nhỏ, không bắt buộc chờ CI xanh để làm đợt kế tiếp.

## 1. Đã làm

- **Menu và breadcrumb:** "Người dùng" (chỉ OWNER) thành link thật; breadcrumb `Quản trị > Người dùng`, `Thêm mới`, `Chi tiết`.
- **`/users`:** bảng Tên đăng nhập, Họ tên, Vai trò, Trạng thái, Ngày tạo; lọc theo tên đăng nhập/họ tên, vai trò, trạng thái (trên URL); tài khoản của mình có nhãn "(bạn)"; nút Làm mới.
- **`/users/new`:** tên đăng nhập, họ tên, vai trò (**không chọn sẵn**), mật khẩu, nhập lại mật khẩu. Luôn có hộp xác nhận (tên đăng nhập đã chuẩn hóa, họ tên, vai trò; cảnh báo không đổi/không xóa; thêm cảnh báo riêng khi chọn OWNER). Nháp chỉ giữ tên đăng nhập, họ tên, vai trò.
- **`/users/{id}`:** thông tin và bốn hành động dạng hộp thoại (không có trang sửa riêng):
  - *Sửa họ tên* (1-100 ký tự, cắt khoảng trắng).
  - *Đổi vai trò* (hai bước, nêu vai trò cũ và mới; hiệu lực ở request kế tiếp).
  - *Khóa / Mở lại* (hộp xác nhận nêu đúng giới hạn JWT, mục 4).
  - *Đặt lại mật khẩu* (hai bước).
- **Chính mình (Q8):** không có nút Khóa và Đặt lại mật khẩu (thay bằng liên kết `/account/password` và một dòng giải thích). Sửa họ tên được, `me` được làm mới. **Tự hạ quyền** được, phải gõ lại tên đăng nhập; thành công thì làm mới `me`, bỏ request đang bay của `/api/users`, không tải lại danh sách (đã mất quyền), rồi về `/` (Q13c có sẵn xóa dữ liệu theo quyền cũ).
- **Quyền:** MANAGER, STAFF thấy "Không có quyền truy cập" ở cả ba trang, **không gửi request nào**; gọi thẳng qua BFF bị Backend trả 403.

## 2. Quy tắc mật khẩu (yêu cầu 1 và 2)

- Khớp `PasswordPolicy`: không rỗng, **>= 12 ký tự, <= 72 byte UTF-8** (đếm bằng `TextEncoder`, nên "ệ" × 25 = 75 byte bị chặn dù chỉ 25 ký tự), khác tên đăng nhập (so sau khi cắt và hạ chữ thường, như Backend). Mật khẩu **không bị cắt hay chuẩn hóa** ở bất kỳ bước nào, kể cả khi gửi.
- Mật khẩu chỉ nằm trong state của form/hộp thoại đang mở; gửi bằng `apiFetch` trực tiếp (không `useMutation`, nên không vào mutation cache). Không vào nháp (`saveDraft` còn ném lỗi nếu có khóa `password`), `sessionStorage`, `localStorage`, URL, query cache, log. Phản hồi tạo chỉ gồm `UserRecord` (không có mật khẩu). Thông báo lỗi do UI sinh không lặp lại mật khẩu. State được xóa khi tạo thành công và khi hộp thoại đóng.
- Có test: không chuỗi mật khẩu nào trong storage, query cache, mutation cache, danh sách request GET (unit) và storage/URL (E2E).

## 3. Kết quả chưa rõ (không tự gửi lại)

| Thao tác | Kiểm tra | Gửi lại |
|---|---|---|
| Tạo người dùng | Tìm đúng tên đăng nhập. Thấy: chỉ báo "đã có", **không kết luận do mình tạo**, kèm liên kết bản ghi, không cho gửi lại. Không thấy: cho gửi lại **qua hộp xác nhận lại** | Thủ công |
| Sửa họ tên, đổi vai trò (người khác), khóa/mở | Đọc lại chi tiết: đã khớp thì xác nhận và đóng; chưa khớp thì cho gửi lại | Thủ công (đổi vai trò phải xác nhận lại) |
| **Tự hạ quyền** | Đọc **`/api/auth/me`** (sau khi hạ quyền không còn đọc được `/api/users/{id}`, sẽ là 403): vai trò đã đổi thì cập nhật cache `me`, bỏ dữ liệu theo quyền OWNER cũ, rời trang; còn OWNER thì cho gửi lại sau xác nhận lại; vai trò khác cả hai thì không gửi lại. Bị 403 khi ghi hoặc khi kiểm tra thì làm mới `me` | Thủ công |
| Đặt lại mật khẩu | **Không có API đọc để kiểm tra**; nói rõ điều đó. Cho "Gửi lại (xác nhận lại)" thủ công, bước xác nhận cảnh báo rằng đây **không phải thao tác lặp lại an toàn tuyệt đối** (có thể thêm một lần băm và một dòng nhật ký); mật khẩu sau cùng là mật khẩu vừa nhập | Thủ công sau xác nhận |

409 `USERNAME_TAKEN` vào ô tên đăng nhập với câu "chưa thể kết luận đó là tài khoản của bạn". 409 `LAST_OWNER` hiện đúng thông báo của Backend. 422 theo trường vào đúng ô. 403 làm mới `me`. 401 xử lý im lặng như 4.3a. Bấm đúp chỉ gửi một request.

## 4. Nội dung cảnh báo về JWT (yêu cầu 6)

- **Khóa:** chặn mọi request tiếp theo và không đăng nhập lại được; **không thu hồi token đã cấp**, phiên đang mở không bị đóng chủ động mà chỉ bị chặn ở request kế tiếp; dữ liệu đã tải trong tab của họ có thể còn hiện đến khi tải lại. Không dùng chữ "đăng xuất".
- **Mở lại:** đăng nhập lại được; **token cũ chưa hết hạn dùng được trở lại** (tối đa 8 giờ theo cấu hình mặc định).
- **Đặt lại mật khẩu:** mật khẩu cũ không còn đăng nhập được; phiên đang mở không bị đóng, token đã cấp dùng được đến khi hết hạn; muốn chặn ngay thì khóa (và nhớ mở lại sẽ làm token chưa hết hạn dùng được).
- **Đổi vai trò:** có hiệu lực ngay ở request kế tiếp; dữ liệu đã tải trong tab đang mở có thể còn đến khi tải lại.

## 5. Danh sách tệp

Mới:
- `admin-web/src/lib/users.ts`
- `admin-web/src/components/users/{user-list,user-form,user-detail,user-dialogs,user-pages}.tsx`
- `admin-web/src/app/(app)/users/page.tsx`, `new/page.tsx`, `[userId]/page.tsx`
- `admin-web/tests/unit/users.test.tsx`, `admin-web/e2e/users.spec.ts`
- `docs/50_phase_4_3d_handover.md`

Sửa (trong phạm vi duyệt ở `docs/49` mục 5):
- `admin-web/src/components/shell/nav.ts`: bỏ `batch: "4.3"` của "Người dùng", thêm breadcrumb `/users`, `/users/new`, `/users/{id}`.
- `admin-web/tests/unit/shell.test.tsx`: danh sách link của OWNER thêm "Người dùng", thêm assertion breadcrumb. Các test cũ giữ nguyên ý nghĩa và không đổi số lượng.
- `admin-web/e2e/support/backend.ts`: chỉ thêm `createOwnerAccount`, `readUser`, `findUser`, `setAccountActive`, `loginStatus`.
- `docs/49_phase_4_3d_plan.md` (trạng thái đã duyệt), `PROJECT_PROGRESS.md`.
- Khi nghiệm thu: `ops/web-test-baseline.json` (384/91), `docs/36`, `docs/50`.

Không đụng: Backend, migration, API contract, allowlist, proxy, dependency, workflow CI, `session-provider.tsx`, `query-client.ts`, `apiFetch`, `useListParams`, mọi test cũ (không xóa, không skip, không sửa assertion cũ).

## 6. Số test (Vitest và `playwright --list`)

| | Nền (`8403eaa`) | 4.3d | Tổng |
|---|---|---|---|
| Unit (test case) | 332 | +52 (`users.test.tsx`) | **384** |
| E2E (test case) | 76 | +15 (`users.spec.ts`) | **91** |

Ước lượng trong kế hoạch là +40 / +14. `Test-Web.ps1` sẽ báo số mục lớn hơn một unit như các đợt trước (thực tế 385 mục unit, 94 mục E2E). Baseline nghiệm thu của đợt là 332 / 76; sau nghiệm thu `ops/web-test-baseline.json` và `docs/36` đã chốt **384 / 91**.

`LAST_OWNER` chỉ kiểm bằng unit (phản hồi 409 giả cho đổi vai trò và khóa) cùng test Backend sẵn có; E2E không đụng tài khoản OWNER khởi tạo (tự hạ quyền dùng OWNER thứ hai do test tạo).

## 7. Đã chạy và chưa chạy

| Hạng mục | Kết quả | Ghi chú |
|---|---|---|
| `npx tsc --noEmit` | PASS | sandbox |
| `npx eslint . --max-warnings=0` | PASS | sandbox |
| `npx vitest run` | 383/384 PASS | fail duy nhất: `.nvmrc trùng engines.node...`, do sandbox Node 22; máy bạn Node 24.24.0 |
| Kiểm tra đột biến (sandbox) | PASS | bỏ kiểm 72 byte; trim mật khẩu khi gửi; tự hạ quyền kiểm bằng chi tiết thay vì `me`; bỏ `refetchType: "none"`; đưa mật khẩu vào nháp: mỗi lần các test tương ứng đều FAIL, rồi khôi phục mã |
| `npx next build` | PASS | sandbox, có ba route `/users` |
| `playwright test --list` | 91 test | sandbox |
| E2E thực tế (Backend thật) | **NOT RUN** | sandbox không build được Backend |
| `Test-Web.ps1` đầy đủ | **NOT RUN** | cần Windows và Backend thật |
| `CI`, `Web CI` | **NOT RUN** | chưa push (không chặn đợt sau theo cải tiến C) |
| Kiểm tra thủ công | **NOT RUN** | |

Vì E2E chưa chạy với Backend thật, một số assertion E2E (locator, thời điểm) có thể cần chỉnh sau lần chạy đầu; các đợt trước đã từng gặp.

## 8. Tích hợp và nghiệm thu (PowerShell 5.1, Windows 10, tại thư mục gốc repo)

```powershell
cd D:\University\Project\Smart_Inventory
git checkout main
git pull
git rev-parse --short HEAD     # nền mong đợi: 8403eaa hoặc commit tài liệu đã đồng bộ sau đó
git status --short             # phải rỗng trước khi giải nén
# phase43d.zip đặt ở thư mục gốc repo:
Expand-Archive -Path .\phase43d.zip -DestinationPath . -Force
git status --short             # đối chiếu với danh sách ở mục 5
# Vùng cấm: kết quả phải rỗng
git status --short | Select-String -Pattern '^.. backend/|\.github/|package(-lock)?\.json|db/migration|allowlist|proxy|web-test-baseline'
cd admin-web
npm ci
npx tsc --noEmit
npx eslint . --max-warnings=0
npx vitest run
cd ..
# Commit TRƯỚC khi chạy nghiệm thu:
git add -A
git commit -m "feat(web): 4.3d quan ly nguoi dung"
git status --short             # phải rỗng
git rev-parse --short HEAD
.\ops\Test-Web.ps1             # đầy đủ, KHÔNG -Spec, -E2eOnly, -Jar; KHÔNG Test-Full.ps1
```

Sau khi chạy (dùng đường dẫn thật của báo cáo mới nhất):
```powershell
$run = (Get-ChildItem .\ops\reports -Directory | Sort-Object LastWriteTime -Descending | Select-Object -First 1).Name
$r = Get-Content ".\ops\reports\$run\test-report.json" -Raw -Encoding UTF8 | ConvertFrom-Json
$run; $r.info.commit; $r.info.commitDirty; $r.summary
```
Hợp lệ khi `commit` là commit vừa tạo và `commitDirty` là `False`. Rồi `git push` (CI chạy song song, không bắt buộc chờ).

## 9. Tiêu chí nghiệm thu

1. `Test-Web.ps1` đầy đủ: FAIL 0, SKIP 0, mã thoát 0; unit không dưới 332 và E2E không dưới 76 test case (baseline được bảo toàn); báo cáo ghi đúng commit và `commitDirty = False`.
2. Không test cũ nào bị xóa, skip hay làm yếu; không thay đổi ở vùng cấm.
3. Chỉ OWNER vào được; MANAGER, STAFF không có menu, thấy "Không có quyền truy cập", UI không gọi `/api/users`, gọi thẳng qua BFF bị 403.
4. Tạo người dùng: không chọn sẵn vai trò, có hộp xác nhận, người mới đăng nhập được; mật khẩu không lọt vào storage hay URL; mật khẩu 73 byte UTF-8 bị chặn ở trình duyệt.
5. Đổi vai trò và khóa có hiệu lực ngay trong phiên đang mở của người bị tác động; mở lại thì đăng nhập được.
6. Đặt lại mật khẩu: mật khẩu cũ bị từ chối, mật khẩu mới dùng được.
7. Tự hạ quyền: phải gõ lại tên đăng nhập; thành công thì về Tổng quan, mất menu Người dùng; mất phản hồi thì kiểm tra bằng `me`.
8. Không có nút tự khóa và tự đặt lại mật khẩu; có liên kết đổi mật khẩu.
9. Kết quả chưa rõ đúng như mục 3 (đặt lại mật khẩu: không có "Kiểm tra", gửi lại phải xác nhận).
10. Kiểm tra thủ công nhanh (không bắt buộc): tạo một nhân viên, đăng nhập bằng tài khoản đó ở cửa sổ ẩn danh, rồi khóa tài khoản từ cửa sổ OWNER và thấy cửa sổ kia bị chặn ở lần tải kế tiếp.

## 10. Giới hạn đã biết

- Backend không thu hồi được token (docs/42 F4); giao diện nói rõ ở mục 4.
- Một lần đọc lại không loại trừ được request còn đang bay ở máy chủ; thông báo kết quả chưa rõ đã nói rõ điều này.
- Đặt lại mật khẩu không có cách kiểm tra kết quả; có thể thêm một dòng nhật ký khi gửi lại.
- Danh sách người dùng dùng `useListParams`, nên **B12** (ghi lại bộ lọc cũ sau "Xóa lọc" rồi nhập ngay) vẫn ảnh hưởng. Bắt buộc xử lý trước khi đóng Phase 4.3, ưu tiên 4.3e, kèm test hồi quy "Xóa lọc rồi nhập ngay giá trị tìm kiếm mới".
- Trình duyệt hạ chữ thường bằng JS, Backend bằng `Locale.ROOT`: với mẫu tên đăng nhập chỉ gồm ASCII, hai bên khớp; ký tự lạ bị chặn ở cả hai.

Gợi ý commit: `feat(web): 4.3d quan ly nguoi dung`.

## 11. Bằng chứng nghiệm thu (17/12/2026)
| Mục | Giá trị |
|---|---|
| Lệnh | `.\ops\Test-Web.ps1` đầy đủ (không `-Spec`, `-E2eOnly`, `-Jar`, không `Test-Full.ps1`), Windows 10, Node 24.24.0 |
| **Báo cáo chính thức** | `ops/reports/20261217-132109-73d1` (`test-report.json`): `info.commit = 3b4838e`, `info.commitDirty = False` |
| Kết quả | 491/491 PASS, FAIL 0, SKIP 0, mã thoát 0. Web-Env 4/4, Web-Static 4/4, Web-Unit 385/385 (384 test case), Web-Baseline 2/2, Web-E2E 94/94 (91 test case, Backend thật), Cleanup 2/2 |
| Commit | `3b4838e` (cây sạch) |
| GitHub Actions | `CI` và `Web CI`: **CI PENDING**, chưa xác nhận (không chặn theo cải tiến C; đỏ thì phải xử lý trước khi nghiệm thu đợt sau) |
| Kiểm tra thủ công | Chưa thực hiện, không bắt buộc |
| Baseline | Nâng từ 332/76 lên **384/91** (`ops/web-test-baseline.json`, `docs/36`) |

Các trường `commit` và `commitDirty` nằm trong `info` của `test-report.json`.
