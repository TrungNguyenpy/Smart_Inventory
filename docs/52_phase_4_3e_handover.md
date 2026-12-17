# Phase 4.3e: Bàn giao Tích hợp và nghiệm thu Phase 4.3

Trạng thái: **ĐÃ TRIỂN KHAI, CHỜ NGHIỆM THU LOCAL (17/12/2026).** Chưa chạy `Test-Web.ps1` hay `Test-Full.ps1` trên mã này. **Phase 4.3 CHƯA đóng.** Không tự đánh dấu COMPLETED. Không làm Phase 4.4.
Nền: `origin/main` = `eda02b0`. Kế hoạch đã duyệt: `docs/51` (E1-E11 mặc định, kèm điều chỉnh 17/12/2026). Baseline đang có hiệu lực: Backend `Test-All` 859, Admin Web **384 unit / 91 E2E** (`ops/web-test-baseline.json` giữ nguyên cho tới khi nghiệm thu).

## 1. Những gì đã làm

| Hạng mục | File | Ghi chú |
|---|---|---|
| Sửa B12 (hook) | `admin-web/src/components/data/use-list-params.ts` | API công khai không đổi (`values, page, active, setFilter, setPage, reset`). Các lần ghi liên tiếp dựng từ **lần ghi gần nhất** chứ không từ ảnh chụp URL cũ; `reset()` không đổi URL thì không gọi `router.replace` |
| Sửa B12 (ô lọc) | `admin-web/src/components/data/filter-bar.tsx` | API công khai không đổi. `SearchInput`/`DateFilter`: hủy bộ đếm khi URL đổi từ bên ngoài, phân biệt tiếng vọng của chính ô (đến muộn/sai thứ tự) với thay đổi bên ngoài; "Xóa lọc" hủy lần gõ đang chờ và xóa ô |
| Test hồi quy B12 | `admin-web/tests/unit/list-params.test.tsx` (mới, 18 test) | Không sửa `data.test.tsx` (git diff rỗng) |
| Lớp bảo vệ phụ | `admin-web/tests/unit/guards.test.ts` (mới, 4 test) | Chỉ là lớp phụ, không thay test hành vi và review mã |
| Test tích hợp E2E | `admin-web/e2e/phase43-integration.spec.ts` (mới, 9 test) | Dùng helper sẵn có, không sửa `e2e/support/backend.ts` |
| Tài liệu | `docs/51` (trạng thái "đã duyệt"), `docs/52` (file này), `PROJECT_PROGRESS.md` | |

Không đổi: Backend, migration V1-V4, database schema, API contract, dependency (`package.json`, lockfile), allowlist, proxy, CI workflow, `ops/web-test-baseline.json`, `data.test.tsx`.

## 2. B12: nguyên nhân gốc và cách sửa

Ba lỗi đã tái hiện bằng test tạm trong sandbox (đã xóa), nay là test hồi quy:

1. **Ghi từ ảnh chụp URL cũ.** `replace()` dựng query từ `useSearchParams()` của lần render trước. `reset()` rồi `setFilter("q","moi")` ngay từ `?q=cu&role=OWNER` ghi `/x` rồi `/x?q=moi&role=OWNER` (bộ lọc `role` sống lại). Sửa: hook giữ danh sách "đã ghi, URL chưa về"; lần ghi sau dựng từ lần ghi gần nhất còn hiệu lực (hết hạn sau 2 giây).
2. **Bộ đếm gõ không bị hủy khi URL đổi từ ngoài.** Gõ `abc`, URL đổi sang `khac` (Back, "Xóa lọc") thì sau 300 ms `onChange("abc")` vẫn bắn. Sửa: effect theo `value` hủy bộ đếm khi giá trị không phải tiếng vọng của chính ô.
3. **Tiếng vọng đến muộn ghi đè chữ đang gõ.** Gõ `ab` (đã gửi), gõ tiếp `abc`, URL về `ab` thì ô lùi về `ab`. Sửa: ô nhớ các giá trị đã gửi; URL trả về giá trị đã gửi là tiếng vọng, không ghi đè.

Trạng thái chờ bị bỏ khi: URL đổi sang giá trị lạ (Back/Forward/liên kết), đổi `pathname`, gỡ hook, hoặc quá 2 giây. Không có trạng thái "URL chờ" sống sót sau điều hướng.

### Kiểm tra hồi quy B12 (sandbox, đã chạy)

| Kiểm tra | Kết quả |
|---|---|
| `list-params.test.tsx` trên mã mới | 18/18 PASS |
| `data.test.tsx` (không sửa) trên mã mới | 6/6 PASS |
| Hoàn tác mã sửa (về `eda02b0`), chạy lại `list-params.test.tsx` | **10 test FAIL**, 8 PASS (các case không phụ thuộc lỗi: hết hạn, đổi trang, gỡ hook, Back/Forward, gõ liên tục, rời trang, "Xóa lọc rồi gõ ngay" ở mức ô) |
| Bỏ `userId` ở một lệnh ghi SKU, chạy `guards.test.ts` | 1 FAIL đúng chỗ, khôi phục lại thì 4/4 PASS |

Các case bao phủ yêu cầu bổ sung: nhiều lần cập nhật URL liên tiếp; phản hồi đến muộn/sai thứ tự; Back/Forward; reset khi URL không đổi (không `router.replace`, không để lại trạng thái chờ); điều hướng/gỡ khi bộ đếm đang chờ; ô theo URL ngoài; `DateFilter` tương đương. Ghi chú trung thực: hai case "phản hồi sai thứ tự" và "Xóa lọc rồi gõ ngay" ở mức ô vẫn PASS trên mã cũ do cách giả lập; chúng giữ lại như hành vi phải bảo toàn, còn lỗi 1 được chứng minh bằng case hook "Xóa lọc rồi nhập ngay" và E2E (chạy ở Windows).

## 3. Test tích hợp E2E (9 test, `phase43-integration.spec.ts`)

1. B12 trên `/skus`: lọc NCC + tìm, "Xóa lọc", gõ ngay mã mới (không chờ URL): URL/kết quả chỉ còn bộ lọc mới.
2. B12: gõ liên tục có độ trễ, giữ trọn giá trị cuối trong ô và URL.
3. Hành trình: NCC -> tạo SKU qua form (chọn NCC) -> thêm đơn vị -> chi tiết SKU và `/inventory/{id}`; ngừng NCC vẫn giữ liên kết SKU.
4. Hệ số `9007199254740993` và tồn tối thiểu nhất quán ở chi tiết SKU, form sửa, tồn kho.
5. Ma trận STAFF: menu, trang quản lý bị chặn, ghi trực tiếp qua BFF (SKU, NCC, người dùng) bị Backend 403.
6. Ma trận MANAGER: ghi danh mục được; `/users` bị chặn; ghi người dùng 403.
7. Ma trận OWNER (tài khoản OWNER thứ hai `createOwnerAccount()`, không đụng OWNER khởi tạo): đủ menu, ghi được.
8. MANAGER bị hạ STAFF: tải lại thì cột "Giá nhập / ĐVT" biến mất, `/api/auth/me` trả STAFF.
9. Nháp không lọt giữa các tài khoản trong cùng tab: đăng xuất hỏi "Còn bản nháp chưa gửi", xóa nháp, tài khoản khác không thấy nháp.

**Chưa chạy trong sandbox** (không có Backend/PostgreSQL): chỉ `playwright test --list` (100 test, đủ 91 + 9), `tsc`, `eslint`. Locator bám các test đã chạy xanh ở 4.3a-4.3d nhưng test mới có thể cần chỉnh khi chạy thật; nếu FAIL do locator thì chỉ sửa test.

## 4. Số test

| | Baseline hiện hành | Sau 4.3e (đếm trong sandbox) |
|---|---|---|
| Unit (test case Vitest) | 384 | **406** (+18 `list-params`, +4 `guards`) |
| E2E (test case Playwright) | 91 | **100** (+9) |
| Backend `Test-All` | 859 | 859 (không đổi) |

Dự kiến ở kế hoạch là ≈396/100; thực tế unit nhiều hơn vì ma trận B12 chi tiết hơn. Báo cáo `Test-Web.ps1` đếm unit lệch +1 mục so với số test case (như các đợt trước). Baseline mới chốt từ số thực của báo cáo nghiệm thu, không hạ, không làm yếu test cũ.

## 5. Rà soát R1-R8

Mức đã rà: đọc mã, grep toàn `src`, test hành vi hiện có và test mới. Không rà tự động từng dòng `docs/43` với từng form; chỗ nào chưa chứng minh được ghi rõ ở cột kết quả.

| # | Chủ đề | Đã làm | Kết quả | Mức | Cần duyệt riêng |
|---|---|---|---|---|---|
| R1 | Ma trận quyền | Test E2E 5-8 (UI + BFF trực tiếp), `roles.spec`, `security.spec`, `users.spec` | Khớp `docs/29` mục 4: STAFF chỉ đọc, MANAGER ghi danh mục, chỉ OWNER quản lý người dùng; Backend từ chối 403 khi UI bị vượt | Không lỗi | Không |
| R2 | Bảo mật | Đọc `proxy-handler.ts`; grep `dangerouslySetInnerHTML/innerHTML/eval` (0); storage; `console.*` | Ghi chỉ qua proxy kiểm Origin + `X-SI-User` khớp subject token; log chỉ mã dò và loại lỗi; `localStorage` 0 chỗ, `sessionStorage` chỉ `draft-store.ts` (từ chối khóa password/token/secret/authorization). `X-SI-User` chỉ là ngữ cảnh chống nhầm tài khoản ở BFF, **không thay xác thực/phân quyền của Backend** | Không lỗi | Không |
| R3 | Độ chính xác số | `sku-numbers`, `sku-units` tests, E2E 4 | Hệ số vượt `MAX_SAFE_INTEGER` hiển thị nguyên chữ số; số nguyên lớn đi bằng chuỗi | Không lỗi | Không |
| R4 | Cache | `query-client.ts` (xóa cache khi đổi phiên), `applyX`/invalidate sau ghi, test `session-role`, E2E 8-9 | Đổi tài khoản xóa cache; sau ghi cập nhật chi tiết và vô hiệu danh sách; đổi vai trò cần tải lại/làm mới để ẩn dữ liệu giá nhập (có test E2E 8) | Không lỗi | Không |
| R5 | Form so với `docs/43` | Mọi form/dialog ghi dùng `classifyFailure`; không `useMutation`; `refreshRoleOnForbidden` ở các form/chi tiết/dialog 4.3; test từng đợt | Không phát hiện lệch trong phạm vi đã đọc; chưa đối chiếu từng mục `docs/43` bằng công cụ | Không lỗi đã biết | Không |
| R6 | Kết quả ghi chưa rõ | Ma trận thao tác x nhánh: NCC, SKU, đơn vị, khóa/mở, người dùng (tạo, họ tên, vai trò, khóa, đặt lại mật khẩu) đều có test "mất phản hồi" ở unit và/hoặc E2E; không tự gửi lại; đặt lại mật khẩu cho gửi lại thủ công sau xác nhận | Đủ bao phủ theo `docs/43` mục 6; không có tự retry ghi | Không lỗi đã biết | Không |
| R7 | Trạng thái và truy cập | Lỗi/tải/rỗng dùng chung `ErrorState/LoadingState`, `role=status/alert` ở 18 file; test axe/aria hiện có | Nhất quán; không thêm | Không lỗi đã biết | Không |
| R8 | Tài liệu | `PROJECT_PROGRESS.md`, `docs/36`, `docs/42`, `docs/43`, `docs/50` | Cập nhật hàng 4.3e; `docs/36`, baseline sẽ cập nhật ở commit docs sau nghiệm thu; không phát hiện mâu thuẫn mới | Thấp | Không |

### 5.1 Lỗi web ngoài phạm vi đã duyệt (một danh sách để duyệt một lần)

**Không phát hiện** lỗi web nào khác ngoài B12 trong phạm vi rà ở bảng trên. Nếu nghiệm thu chạy thật lộ lỗi mới, sẽ gom vào danh sách này để duyệt một lần, không sửa lẻ.

### 5.2 Quan sát cần duyệt riêng (chỉ ghi nhận, KHÔNG sửa)

| Mã | Nội dung | Vùng | Đề xuất |
|---|---|---|---|
| O1 | Allowlist của proxy (`docs/28`) đã chứa các endpoint ghi của Phase 4.4+ (phiếu, kiểm kê, đảo phiếu, import...) dù UI chưa dùng; người đã đăng nhập có thể gọi qua BFF. Backend phân quyền thật; `allowlist.test.ts` đối chiếu với tài liệu | Allowlist/proxy | Giữ nguyên; chỉ xem lại khi vào 4.4 nếu muốn chỉ mở dần |
| O2 | Khóa tài khoản chặn request kế tiếp nhưng không thu hồi token; đổi mật khẩu không đóng phiên cũ; mở lại có thể làm token chưa hết hạn dùng lại | Backend (JWT) | UI đã cảnh báo đúng; chỉ ghi nhận cho giai đoạn bảo mật sau |
| O3 | API 4.3 không có idempotency (`docs/42` F1) nên kết quả chưa rõ phải kiểm tra thủ công | Backend/API | Đã xử lý ở UI; không đổi |

## 6. CI

Không đọc được Actions từ sandbox (HTTP 403). **Không ghi PASS khi chưa có bằng chứng.** Chủ dự án cung cấp ảnh Actions; ưu tiên `8403eaa` và `eda02b0`.

| Commit | `CI` | `Web CI` | Nguồn |
|---|---|---|---|
| `8403eaa` | PENDING | PENDING | chờ ảnh |
| `5ed692d` (4.3c) | PENDING | PENDING | chờ ảnh |
| `3b4838e` (4.3d) | PENDING | PENDING | chờ ảnh |
| `eda02b0` (4.3d acceptance) | PENDING | PENDING | chờ ảnh |
| Commit nghiệm thu chính thức 4.3e (commit trên cùng sau push) | NO RUN | NO RUN | chạy sau khi push tổng một lần |

Ý nghĩa: PASS (có bằng chứng xanh), FAIL (đỏ), PENDING (chưa xác nhận), NO RUN (chưa chạy). Mọi lỗi CI chưa giải quyết phải sửa hoặc giải thích trước khi đóng Phase 4.3. Không sửa workflow nếu chưa được duyệt riêng.

## 7. Đã chạy / chưa chạy

| Kiểm tra | Môi trường | Kết quả |
|---|---|---|
| `tsc --noEmit` | sandbox | PASS |
| `eslint --max-warnings=0` | sandbox | PASS |
| `vitest run` | sandbox | 405/406 PASS; 1 FAIL là `.nvmrc` (sandbox Node 22, máy bạn Node 24.24.0) |
| `next build` | sandbox | PASS |
| `playwright test --list` | sandbox | 100 test |
| Kiểm tra đột biến (B12, guards) | sandbox | Như mục 2 |
| `Test-Web.ps1` (unit + E2E thật) | Windows | **NOT RUN** |
| `Test-Full.ps1` (Backend + Web) | Windows | **NOT RUN** |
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
git status --short | Select-String -Pattern '^.. backend/|\.github/|package(-lock)?\.json|db/migration|allowlist|proxy|web-test-baseline'   # phải rỗng
cd admin-web
npm ci
npx tsc --noEmit
npx eslint . --max-warnings=0
npx vitest run                      # kỳ vọng 406 test PASS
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

- [ ] `Test-Web.ps1` PASS: FAIL 0, SKIP 0, exit 0, `info.commit` = commit triển khai, `commitDirty = False`.
- [ ] `Test-Full.ps1` PASS trên cùng commit.
- [ ] Unit 406, E2E 100 (hoặc số thực, không thấp hơn 384/91); `data.test.tsx` và mọi test cũ không đổi.
- [ ] 3 lỗi B12 có test hồi quy xanh; E2E 1-2 xanh.
- [ ] Docs + baseline ở commit riêng; `git diff --name-only` chỉ docs/baseline/PROGRESS.
- [ ] CI và Web CI xanh trên commit nghiệm thu chính thức; mọi lỗi CI cũ đã xử lý hoặc giải thích.
- [ ] Chủ dự án xác nhận. Chỉ khi đó mới đóng Phase 4.3.
