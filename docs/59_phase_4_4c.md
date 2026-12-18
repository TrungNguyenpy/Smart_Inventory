# Phase 4.4c: Tồn đầu kỳ (bàn giao)

Ngày 18/12/2026. Trạng thái: **ĐÃ TRIỂN KHAI, CHỜ NGHIỆM THU** (chưa COMPLETED). Kế hoạch `docs/58`. Nền `0936d55` (540 unit / 115 E2E, Backend 859).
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
| Q6 chứng minh bằng E2E Backend thật | 3 test đánh dấu "Q6" trong `zz-phase44-openings.spec.ts` | **NOT RUN** (xem mục 4) |
| Cảnh báo chỉ tính OPENING POSTED | Bộ lọc `type`+`status=POSTED` | Unit: câu truy vấn có đủ ba tham số; E2E: phiếu đã đảo không cảnh báo (NOT RUN với Backend thật) |
| Nháp độc lập | Khóa `receipt` / `opening`, mỗi khóa một `requestId`; `form` được kiểm khi nạp | Unit "nháp ... độc lập"; E2E mất phản hồi |
| Hạ quyền: gỡ giá mọi nháp liên quan, giữ mã, không gửi lại, không tự bỏ | `stripPrices` chạy ở trang Tồn đầu của STAFF và ở trang Nhập kho của STAFF (cho nháp loại kia); STAFF không có nút gửi lại/bỏ | Unit (3 + 2 test), E2E hạ quyền |
| Không đổi Backend/API/... | Xem đầu trang | `git diff --name-only 0936d55 HEAD` chỉ gồm file mục 3 |
| Baseline | Chưa đổi `ops/web-test-baseline.json` (cải tiến D: đổi ở commit nghiệm thu) | |

## 3. File
Mới: `admin-web/src/components/stock-write/{inbound-form,opening-form}.tsx`, `src/app/(app)/openings/new/page.tsx`, `src/lib/draft-prices.ts`, `tests/unit/{opening-form.test.tsx,draft-prices.test.ts}`, `e2e/zz-phase44-openings.spec.ts`, `docs/59`.
Sửa: `receipt-form.tsx` (lớp mỏng), `shell/nav.ts`, `tests/unit/shell.test.tsx` (thêm "Tồn đầu" vào danh sách link của OWNER, đúng Q9), `e2e/support/backend.ts` (chỉ thêm hàm `countOpenings`, `openDirect`, `reverseDirect`, `openingStatusAs`), `docs/43`, `docs/57` (dòng trạng thái), `docs/58`, `PROJECT_PROGRESS.md`.

## 4. Q6: cách chứng minh và trạng thái
Kết luận từ mã (docs/58 mục 2.1): `InboundSupport.resolve` không phân biệt loại phiếu. Ba test E2E (Backend thật) sẽ chứng minh:
1. **Quy đổi**: xem trước 123456789012,123456 × 1.000.000 trả `baseQty` đúng bằng `baseQty` của dòng phiếu OPENING đã ghi, từng chữ số (và khớp sổ cái, lô `O<id>-1`).
2. **Số lượng lớn**: sau 3 phiếu nhập nhỏ, xem trước trả `requiresConfirmation:true`; tồn đầu không đòi xác nhận, thân gửi không có `confirmLargeQuantity`, ghi sổ thành công.
3. **Hạn dùng**: lỗi quy đổi không nguyên báo ngay; `NEAR_EXPIRY` và `daysLeft` của xem trước bằng cảnh báo trên phiếu đã ghi.
**Nếu một test này FAIL, Q6 chưa được chứng minh: dừng và báo cáo, không sửa lách bằng cách tự nhân hệ số ở web.** Lưu ý: test 3 so `daysLeft` tính theo ngày; chạy sát nửa đêm giờ Việt Nam có thể lệch 1 ngày giữa hai lần gọi.

## 5. Kiểm thử
| Hạng mục | Kết quả | Ghi chú |
|---|---|---|
| `tsc --noEmit`, `eslint src tests e2e` | PASS | máy Claude, Node 24.24.0 |
| `next build` | PASS | máy Claude |
| Unit toàn bộ (`vitest run`) | **PASS 556/556** (540 cũ + 13 `opening-form` + 3 `draft-prices`) | máy Claude |
| E2E trên **Backend giả** (`opening` 10 + `receipts` 11) | 21/21 PASS | chỉ kiểm cơ chế web, **không phải bằng chứng về Backend thật** |
| E2E với Backend và PostgreSQL thật, gồm Q6 | **NOT RUN** | Claude không build được Backend; chủ dự án chạy `Test-Web.ps1` |
| `Test-Web.ps1`, `Test-Full.ps1` | **NOT RUN** | |
| `CI`, `Web CI` | **NO RUN** | chưa push |

Ước lượng baseline sau nghiệm thu: **556 unit / 125 E2E** (E2E: 115 + 10), Backend 859. Chốt bằng số thật của `Test-Web.ps1`; nếu khác, ghi số thật.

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
- `stripPrices` chạy khi STAFF mở trang Nhập kho hoặc Tồn đầu, không chạy ở mọi trang (không sửa `session-provider`, ngoài danh sách được duyệt). Nháp chỉ nằm trong `sessionStorage` của tab và bị xóa khi đăng xuất.
- Phiếu tồn đầu nhập nhầm chỉ đảo được ở 4.5.

## 8. Kết quả nghiệm thu
Chưa có. Chủ dự án điền sau khi chạy: commit, `commitDirty`, RunId, tổng PASS, baseline thật.
