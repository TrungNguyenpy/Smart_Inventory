# Phase 4.3: Hồ sơ đóng giai đoạn và bàn giao sang Phase 4.4

Trạng thái: **PHASE 4.3 COMPLETED 100% (17/12/2026).** Phase 4.4 (Ghi kho) **chưa bắt đầu**; file này là đầu vào của đoạn chat Phase 4.4.

## 1. Kết quả Phase 4.3

| Đợt | Nội dung | Trạng thái | Tài liệu |
|---|---|---|---|
| 4.3a | Nền tảng form/thao tác ghi + Nhà cung cấp | COMPLETED 15/12/2026 | `docs/42`, `docs/43`, `docs/44` |
| 4.3b | SKU | COMPLETED 16/12/2026 (local, CI xanh) | `docs/45`, `docs/46` |
| 4.3c | Đơn vị và quy đổi | COMPLETED 17/12/2026 | `docs/47`, `docs/48` |
| 4.3d | Người dùng | COMPLETED 17/12/2026 | `docs/49`, `docs/50` |
| 4.3e | Tích hợp, sửa B12, W1-W5, rà soát, nghiệm thu | COMPLETED 17/12/2026 | `docs/51`, `docs/52` |

Chức năng: danh mục NCC, SKU (tạo/sửa/khóa), đơn vị quy đổi, người dùng (tạo, họ tên, vai trò, khóa/mở, đặt lại mật khẩu); form có kiểm tra client, xác nhận, nháp, chặn rời trang, kiểm tra thay đổi đồng thời, xử lý kết quả chưa rõ, không tự thử lại. Phân quyền: STAFF chỉ đọc, MANAGER ghi danh mục, chỉ OWNER quản lý người dùng; Backend là nơi quyết định.

## 2. Hồ sơ nghiệm thu 4.3e (bằng chứng)

| Mục | Giá trị |
|---|---|
| Commit triển khai | `84a3745`, working tree sạch |
| Commit nghiệm thu chính thức | `25b6eaa` (chỉ tài liệu và `ops/web-test-baseline.json`, kiểm bằng `git diff --name-only 84a3745 HEAD`) |
| `Test-Web.ps1` | `20261217-142222-f6ff`: 561/561 PASS, 445 unit / 100 E2E test case, `info.commit = 84a3745`, `commitDirty = False`, FAIL 0, SKIP 0, exit 0 |
| `Test-Full.ps1` | `full-20261217-142527`: **1420/1420 PASS** (Backend 859/859, báo cáo `20261217-142527-b36c`; Admin Web 561/561, báo cáo `20261217-143330-a77a`, commit `84a3745`, `commitDirty = False`) |
| CI trên `25b6eaa` | `CI` #54 **PASS**, `Web CI` #26 **PASS** (ảnh Actions do chủ dự án cung cấp 17/12/2026) |
| CI trên `eda02b0` | `CI` #53 PASS, `Web CI` #25 PASS |
| CI các commit trước | `8403eaa`, `5ed692d`: PASS cả hai. `3b4838e`: không có run riêng |
| Baseline chính thức | Backend `Test-All` **859**; Admin Web **445 unit / 100 E2E** (`ops/web-test-baseline.json`) |

**Giới hạn metadata:** báo cáo Backend (`Test-All`) và `summary.json` của `Test-Full` không có trường `commit`/`commitDirty` (chỉ `Test-Web` ghi). Commit của phần Backend được xác nhận gián tiếp qua cùng lần `Test-Full` và báo cáo Admin Web ghi `84a3745` sạch. Script chưa được sửa để bổ sung metadata; nếu muốn, cần duyệt riêng (đề xuất, không bắt buộc).

Lịch sử nghiệm thu: `docs/36` mục 11 (4.3b) và 12 (4.3e). 4.3e: `4ebd` FAIL (W1-W3) → v2 → v3 → `f6ff` PASS.

## 3. Đã xử lý trong 4.3e

B12 (ghi URL từ ảnh chụp cũ; bộ đếm không bị hủy khi URL đổi từ ngoài; tiếng vọng đến muộn); W1 (hệ số và tồn tối thiểu chính xác ở `/inventory/{id}` và cột "Hệ số" của dòng hàng chứng từ); W2 (bản sửa B12 lần 1); W3 (mã SKU `ZZ-` trong test mới); W4 (bộ phân tích JSON nghiêm ngặt `lib/exact-json.ts` thay quét chính quy); W5 (không hiển thị số làm tròn như thể chính xác, `applySku` đọc lại nguyên văn).

## 4. Hạng mục bảo lưu cho Phase 4.4 (bắt buộc đọc)

| Mã | Nội dung | Yêu cầu |
|---|---|---|
| **O4** | Các số nguyên 64 bit ở màn hình 4.2 (`quantity`, `availableQty`, `enteredQty`, `baseQty`, `qtyDelta`, `unitCost`...) đi qua `response.json()`/`Number`: giá trị > 2^53 bị làm tròn | **Phải xử lý trước khi triển khai nghiệp vụ ghi kho liên quan** (hiển thị và gửi số lượng). Tái sử dụng `lib/exact-json.ts`, `lib/raw-fetch.ts`, mẫu `fetchSkuExact`/`fetchDocumentExact` |
| **ID 64 bit** | `id`, `skuId`, `lotId`, `documentId`, `unitId`... cũng là `Long` ở Backend nhưng đi qua `Number`. `literalsById` ánh xạ `id` bằng `Number` nên chỉ đúng khi ID ≤ 2^53 (Backend dùng khóa tuần tự nên thực tế rất xa ngưỡng, nhưng chưa có bảo đảm hay test) | Chốt cách xử lý ID khi lập kế hoạch 4.4 (giữ `number` và ghi giới hạn, hoặc đọc ID dạng chuỗi) |
| Form nhập số | Form 4.3 chặn nhập > 15 chữ số (`INT64_UI_MAX`), gửi bằng `JSON.stringify` | Phiếu kho (số lượng, giá nhập) phải quyết định giới hạn và cách gửi; không nới lỏng ngầm |
| O1 | Allowlist của proxy đã chứa các endpoint ghi của 4.4+ (`receipts`, `openings`, `issues`, `wastes`, `reversals`, `stocktakes`, `imports`, `expected-orders`) dù UI chưa dùng; Backend phân quyền thật | Xem lại khi vào 4.4; không mở rộng tùy tiện (cần duyệt) |
| O2 | JWT: khóa tài khoản chặn request kế tiếp nhưng không thu hồi token; đổi mật khẩu không đóng phiên cũ; mở lại có thể làm token chưa hết hạn dùng lại | Backend; UI đã cảnh báo đúng |
| O3 / F1 | API danh mục không có idempotency (kho thì có `requestId`) | Phiếu kho dùng `requestId` và `useDraft`/`write-intent` của kho (khác danh mục, `docs/43`) |

## 5. Rủi ro và giới hạn đã biết

- Chưa có version/ETag ở Backend: kiểm tra thay đổi đồng thời (GET trước PUT) chỉ giảm nguy cơ, không chống tuyệt đối (`docs/43` 3.5).
- Nút Back/Forward rời form chưa lưu không có cảnh báo (giới hạn đã chấp nhận, `docs/43` mục 8).
- Danh sách không lọc phân trang 20 dòng sắp theo mã: E2E phải lọc theo mã/tên của dữ liệu mình tạo (bài học W3); database E2E dùng chung nên dữ liệu tích lũy giữa các spec. Test mới dùng tiền tố mã riêng.
- `Test-Web` đếm mục unit lệch +1 so với số test case Vitest; baseline tính theo test case.
- Cache: khóa danh mục riêng; người dùng `["users", ...]`; chi tiết SKU của trang tồn kho `["inventory","sku-exact",id]` (`docs/43` mục 10). Đổi vai trò chính mình xóa dữ liệu theo quyền cũ (`discardRoleScopedData`).
- Môi trường: Windows 10, PowerShell 5.1, Node 24.24.0 (`.nvmrc`); sandbox của Claude dùng Node 22 nên test `.nvmrc` luôn FAIL ở sandbox, và không chạy được Backend/E2E/CI.
- Không đọc được GitHub Actions từ sandbox: CI chỉ được ghi PASS khi có ảnh/bằng chứng từ chủ dự án.

## 6. Ràng buộc còn hiệu lực

Migration V1-V4 đã khóa (chỉ thêm migration mới, khi cần và được duyệt). Không sửa Backend, schema, API contract, dependency, allowlist, proxy, workflow CI nếu chưa được duyệt riêng. Giữ nguyên toàn bộ test hiện có (không xóa, skip, thay thế, làm yếu). Test mới dùng database dùng một lần, không đụng `smartinv_dev`; không đụng OWNER khởi tạo (dùng `createOwnerAccount()`). Không tự đánh dấu COMPLETED trước khi chủ dự án xác nhận. Không triển khai production hay mở Backend ra Internet. Không lưu mật khẩu/token trong nháp, storage, URL, log.

## 7. Quy trình bắt buộc (giữ nguyên)

- **Cải tiến B + C** (`docs/36` mục 9-10; bổ sung cải tiến D ngay dưới): đợt nhỏ cần `Test-Web.ps1` đầy đủ PASS, giữ baseline, FAIL 0, SKIP 0, bằng chứng hợp lệ; CI chạy song song, không chặn đợt nhỏ kế tiếp; đợt lớn cần `Test-Full.ps1` PASS và CI xanh. Trạng thái CI: PASS / FAIL / PENDING / NO RUN.
- **Push tổng một lần:** commit triển khai TRƯỚC khi chạy test (cây sạch, `commitDirty = False`) → `Test-Web` PASS → (đợt lớn) `Test-Full` PASS trên cùng commit → chủ dự án nghiệm thu → commit riêng cho docs + baseline → `git diff --name-only <commit triển khai> HEAD` chỉ liệt kê tài liệu/baseline → push cả hai → CI chạy trên commit trên cùng → xác nhận xanh.
- **Cải tiến D — Documentation-only Acceptance** (chủ dự án duyệt 17/12/2026, `docs/36` mục 13): khi commit nghiệm thu chính thức đã PASS `Test-Full`, `CI`, `Web CI`, commit kế tiếp chỉ cập nhật tài liệu ghi nhận COMPLETED/đóng giai đoạn không cần nghiệm thu lại, không chạy lại `Test-Web`/`Test-Full`, không chờ CI của chính commit đó để chuyển Phase; bắt buộc kiểm `git diff --name-only <commit nghiệm thu chính thức> HEAD` chỉ gồm `docs/**/*.md` và `PROJECT_PROGRESS.md` (không mã nguồn, migration, dependency, baseline, cấu hình, workflow). Workflow vẫn có thể chạy: tiếp tục theo dõi và xử lý nếu lỗi. Áp dụng cho commit đóng Phase 4.3 và các Phase sau.
- Không dùng `-Spec`, `-E2eOnly`, `-Jar` ở lần nghiệm thu local. Lệnh PowerShell dùng đường dẫn thật; đọc `$r.info.commit`, `$r.info.commitDirty`.
- Quy ước tài liệu: ZIP chỉ chứa file mới/thay đổi; số tiếp theo là `docs/54`.
- Playwright `getByLabel`/`getByText` khớp chuỗi con: dùng `{ exact: true }` hoặc regex cụ thể.

## 8. Khởi động Phase 4.4

1. Đồng bộ `main` tại `25b6eaa` (kiểm tra Context đúng phiên bản; thiếu file thì yêu cầu đồng bộ lại, không đoán).
2. Đọc: `PROJECT_PROGRESS.md`, `docs/53` (file này), `docs/52` (mục 5.2, 10), `docs/43`, `docs/36`, `docs/28` (hợp đồng API, đặc biệt idempotency `requestId` của phiếu kho), `docs/29`, `docs/01_business_analysis.md`, `docs/42` mục 3 (F1) và các phần phiếu kho trong Backend.
3. Lập **kế hoạch Phase 4.4 để chủ dự án duyệt** (chưa viết mã): phạm vi (nhập, xuất, hủy, tồn đầu; kiểm kê/đảo phiếu thuộc đợt sau nếu `docs/42` mục 8 quy định), câu hỏi kèm khuyến nghị mặc định, quyết định xử lý O4 và ID 64 bit, danh sách file thay đổi, kế hoạch test, tiêu chí nghiệm thu, chia đợt nhỏ có checklist.
4. Baseline xuất phát: Backend 859, Admin Web 445/100.
