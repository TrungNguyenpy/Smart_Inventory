# Phase 4.4c: Tồn đầu kỳ (bàn giao)

Ngày 18/12/2026. Trạng thái: **COMPLETED local 18/12/2026** (chủ dự án xác nhận, mục 8). Kế hoạch `docs/58`. Nền `0936d55` (540 unit / 115 E2E, Backend 859).
Không sửa Backend, migration V1-V4, API, allowlist, proxy, dependency, CI, `use-draft`, `draft-store`, `raw-fetch`, `api`.

## 1. Đã làm
- Tách `inbound-form.tsx` (form dùng chung, cấu hình theo loại phiếu `RECEIPT`/`OPENING`). `receipt-form.tsx` chỉ còn lớp mỏng, **giữ nguyên mọi tên export cũ** nên `receipt-form.test.tsx` và `stock-write.test.ts` không phải sửa.
- Trang `/openings/new` (`opening-form.tsx`): OWNER/MANAGER dùng `InboundForm kind="OPENING"`; vai trò khác thấy "Không có quyền truy cập", không dựng form, không gửi request.
- Menu "Tồn đầu" thành link (bỏ `batch`).
- Cảnh báo mềm SKU đã có tồn đầu: `GET /api/documents?type=OPENING&status=POSTED&skuId=<id>&size=1`. Chỉ phiếu đang POSTED; phiếu REVERSED/CANCELLED không được tính (do bộ lọc `status` của Backend). Lỗi đọc thì không hiện gì.
- `lib/draft-prices.ts` (`stripPrices`): gỡ giá khỏi các nháp `receipt` và `opening` khi vai trò bị hạ.

## 2. Yêu cầu bổ sung và cách đáp ứng
| Yêu cầu | Cách đáp ứng | Bằng chứng |
|---|---|---|
| Giữ nguyên Nhập kho 4.4b | Chỉ di chuyển mã; khác biệt theo loại phiếu gom ở bảng `KINDS` | Cả 540 unit cũ PASS; `zz-phase44-receipts.spec.ts` (11) PASS trên Backend giả (chỉ cơ chế web) |
| Q6 chứng minh bằng E2E Backend thật | 3 test đánh dấu "Q6" trong `zz-phase44-openings.spec.ts` | **PASS** với Backend thật (mục 8) |
| Cảnh báo chỉ tính OPENING POSTED | Bộ lọc `type`+`status=POSTED` | Unit: câu truy vấn có đủ ba tham số; E2E: phiếu đã đảo không cảnh báo (PASS, Backend thật) |
| Nháp độc lập | Khóa `receipt` / `opening`, mỗi khóa một `requestId`; `form` được kiểm khi nạp | Unit "nháp ... độc lập"; E2E mất phản hồi |
| Hạ quyền: gỡ giá mọi nháp liên quan, giữ mã, không gửi lại, không tự bỏ | `stripPrices` chạy ở trang Tồn đầu của STAFF và ở trang Nhập kho của STAFF (cho nháp loại kia); STAFF không có nút gửi lại/bỏ | Unit (3 + 2 test), E2E hạ quyền |
| Không đổi Backend/API/... | Xem đầu trang | `git diff --name-only 0936d55 HEAD` chỉ gồm file mục 3 |
| Baseline | Chưa đổi `ops/web-test-baseline.json` (cải tiến D: đổi ở commit nghiệm thu) | |

## 3. File
Mới: `admin-web/src/components/stock-write/{inbound-form,opening-form}.tsx`, `src/app/(app)/openings/new/page.tsx`, `src/lib/draft-prices.ts`, `tests/unit/{opening-form.test.tsx,draft-prices.test.ts}`, `e2e/zz-phase44-openings.spec.ts`, `docs/59`.
Sửa: `receipt-form.tsx` (lớp mỏng), `shell/nav.ts`, `tests/unit/shell.test.tsx` (thêm "Tồn đầu" vào danh sách link của OWNER, đúng Q9), `e2e/support/backend.ts` (chỉ thêm hàm `countOpenings`, `openDirect`, `reverseDirect`, `openingStatusAs`), `docs/43`, `docs/57` (dòng trạng thái), `docs/58`, `PROJECT_PROGRESS.md`.

## 4. Q6: cách chứng minh và trạng thái
Kết luận từ mã (docs/58 mục 2.1): `InboundSupport.resolve` không phân biệt loại phiếu. Ba test E2E (Backend thật) đã chứng minh (PASS):
1. **Quy đổi**: xem trước 123456789012,123456 × 1.000.000 trả `baseQty` đúng bằng `baseQty` của dòng phiếu OPENING đã ghi, từng chữ số (và khớp sổ cái, lô `O<id>-1`).
2. **Số lượng lớn**: sau 3 phiếu nhập nhỏ, xem trước trả `requiresConfirmation:true`; tồn đầu không đòi xác nhận, thân gửi không có `confirmLargeQuantity`, ghi sổ thành công.
3. **Hạn dùng**: lỗi quy đổi không nguyên báo ngay; `NEAR_EXPIRY` và `daysLeft` của xem trước bằng cảnh báo trên phiếu đã ghi.
Nếu sau này một test này FAIL thì Q6 không còn được chứng minh: dừng và báo cáo, không sửa lách bằng cách tự nhân hệ số ở web. Lưu ý: test 3 so `daysLeft` tính theo ngày; chạy sát nửa đêm giờ Việt Nam có thể lệch 1 ngày giữa hai lần gọi.

## 5. Kiểm thử
| Hạng mục | Kết quả | Ghi chú |
|---|---|---|
| `tsc --noEmit`, `eslint src tests e2e` | PASS | máy Claude, Node 24.24.0 |
| `next build` | PASS | máy Claude |
| Unit toàn bộ (`vitest run`) | **PASS 556/556** (540 cũ + 13 `opening-form` + 3 `draft-prices`) | máy Claude |
| E2E trên **Backend giả** (`opening` 10 + `receipts` 11) | 21/21 PASS | chỉ kiểm cơ chế web, **không phải bằng chứng về Backend thật** |
| E2E với Backend và PostgreSQL thật, gồm Q6 | **PASS 125/125** | chủ dự án chạy, mục 8 |
| `Test-Web.ps1` | **PASS 697/697** | mục 8 |
| `Test-Full.ps1` | **NOT RUN** | không chạy ở đợt này; Backend không đổi, giữ 859 |
| `CI`, `Web CI` | **NO RUN** | không có kết quả tại thời điểm lập hồ sơ; không ghi PASS |

Baseline đã chốt: **556 unit / 125 E2E**, Backend 859 (số thật khớp ước lượng).

## 6. Nghiệm thu
```powershell
cd D:\University\Project\Smart_Inventory
Expand-Archive -Path "$env:USERPROFILE\Downloads\phase44c.zip" -DestinationPath . -Force
git status --short
cd admin-web; npm ci; npx tsc --noEmit; npx eslint src tests e2e; npx vitest run; cd ..
.\ops\Test-Web.ps1 -Spec zz-phase44-openings    # B: vòng nhanh trong lúc kiểm
.\ops\Test-Web.ps1                               # bắt buộc: toàn bộ, trên commit đã commit (commitDirty=False)
git add -A; git commit -m "feat(web): implement phase 4.4c opening stock"
.\ops\Test-Web.ps1
```
Tiêu chí (docs/58 mục 7): STAFF bị chặn menu/URL/API; Q6 qua 3 test; không xác nhận số lượng lớn; gửi trùng và mất phản hồi đúng 1 phiếu; hạ quyền gỡ giá; test cũ giữ nguyên, FAIL 0, SKIP 0, tổng không thấp hơn 540/115.

## 7. Mục mở, rủi ro
- Backend chưa từ chối `unitCost` của STAFF (mục riêng từ 4.4b): không liên quan 4.4c vì STAFF không vào trang Tồn đầu.
- Chưa chạy được Playwright trên Backend thật: các lỗi về văn bản lỗi Backend hiện ở dòng nào (`lines[i].…`) chỉ kiểm bằng Backend giả. Lỗi ở trường không có ô nhập (ví dụ `expectedOrderId`) chỉ hiện ở khung lỗi chung (không xảy ra vì web không bao giờ gửi trường này).
- **Giới hạn `stripPrices`**: chỉ chạy khi STAFF mở trang Nhập kho hoặc Tồn đầu, không chạy ở mọi trang (không sửa `session-provider`, ngoài danh sách được duyệt). Nếu bị hạ quyền rồi chỉ đi các trang khác, giá vẫn nằm trong `sessionStorage` của tab cho tới khi STAFF mở một trong hai trang đó hoặc đăng xuất (đăng xuất xóa nháp). Muốn gỡ ở mọi trang cần sửa `session-provider`: hạng mục riêng, chờ duyệt.
- Phiếu tồn đầu nhập nhầm chỉ đảo được ở 4.5.

## 8. Kết quả nghiệm thu (chủ dự án xác nhận 18/12/2026)
- Commit triển khai `fe25bdd`, `commitDirty = False`, RunId `20261218-192211-7f5f`.
- `Test-Web.ps1`: **697/697 PASS**, FAIL 0, SKIP 0, mã thoát 0. Web-Unit 557 mục (556 test case, cùng cách đếm như 4.4b), Web-E2E 125 test, Web-Baseline 2/2.
- Q6 được xác nhận dựa trên ba test E2E đã chạy với Backend thật.
- Baseline chốt **556 unit / 125 E2E**, Backend 859 (không chạy lại).
- `CI`/`Web CI`: NO RUN. Đóng toàn bộ 4.4 cần `Test-Web` và `Test-Full` PASS cùng commit triển khai cộng CI xanh ở commit nghiệm thu.
