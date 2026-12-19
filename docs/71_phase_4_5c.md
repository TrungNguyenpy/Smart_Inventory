# Phase 4.5c: Kiểm kê, danh sách và tạo đợt (hướng dẫn và nghiệm thu)

Ngày lập: 19/12/2026. Trạng thái: **COMPLETED local 19/12/2026** (chủ dự án nghiệm thu 10:16; commit mã `24d6820`, `commitDirty=False`, RunId `20261219-100813-eab8`; `Test-Web.ps1` đầy đủ PASS 927/927, 0 FAIL, 0 SKIP, exit 0; baseline mới 714 unit / 197 E2E, Backend 859). Chủ dự án đã duyệt hai đổi kỳ vọng test cũ (mục 3). Chưa push/CI. Các mục NOT RUN ở mục 4 đã được chủ dự án chạy thật và PASS. Kế hoạch đã duyệt: `docs/70` (C1-C13). 4.5d (màn đếm) chưa làm.

## 1. Phạm vi đã làm
- `/stocktakes`: danh sách đợt kiểm kê. Mặc định lọc "Đang kiểm" (DRAFT); lọc trạng thái, khoảng ngày, phân trang phía server. Không cột số dòng/tiến độ (`lineCount` của `GET /api/documents` luôn 0 với STOCKTAKE; không N+1). Nút "Tạo đợt kiểm kê" chỉ OWNER/MANAGER; STAFF chỉ xem.
- `/stocktakes/new`: chọn SKU còn tồn (bộ chọn có bàn phím, **không hiện số lượng tồn**: đếm mù QĐ-B1), lý do 3-200 ký tự, tối đa 200 SKU. "Thêm mọi kết quả đang lọc" đọc mọi trang `size=100`, hủy cả lượt nếu bộ lọc đổi hoặc dữ liệu đổi giữa các trang, không thêm trùng, không vượt 200.
- Gửi `POST /api/stocktakes` có `requestId`; nháp (SKU và lý do) lưu trong sessionStorage; kết quả chưa rõ giữ nguyên `requestId` và nội dung kể cả sau tải lại; Kiểm tra trước, Gửi lại đúng thân cũ (an toàn vì Backend idempotent theo `requestId`); bỏ yêu cầu cũ cần tích xác nhận.
- Lỗi: 409 `STOCKTAKE_SKU_BUSY` (liên kết tới đợt đang giữ SKU, nút "Bỏ các SKU bận"), 422 `EMPTY_SCOPE` (đánh dấu SKU, nút "Bỏ các SKU hết tồn"), 422 `VALIDATION_FAILED` (lý do, `skuIds`, quá 2000 dòng), 403 (làm mới `me`, giữ nháp).
- Chính sách ID 4.4a giữ nguyên: ID vượt giới hạn an toàn không bị ép thành Number (`UNSAFE_ID`).
- Hạ quyền xuống STAFF: `RequireRole` chặn form, không gửi lại; nháp và thông tin đối soát trong sessionStorage không bị xóa; có lại quyền thì khôi phục.
- Menu "Kiểm kê" thành liên kết thật; ghi chú ở chi tiết chứng từ trỏ tới đợt 4.5d.
- Không đổi: Backend, migration, API contract, allowlist, proxy, dependency, CI, `ops/web-test-baseline.json`.

## 2. Tệp
Mới: `src/lib/stocktake.ts`, `src/components/stocktakes/{stocktake-picker,stocktake-create,stocktake-list}.tsx`, `src/app/(app)/stocktakes/{page,new/page}.tsx`, `tests/unit/{stocktake-list,stocktake-create}.test.tsx`, `e2e/zz-phase45-stocktake-create.spec.ts`. Sửa: `shell/nav.ts`, `documents/document-detail.tsx`, `e2e/support/backend.ts` (chỉ thêm ở cuối: `seedStockedSkus`, `stocktakeScope`, `draftStocktakeIds`, `createStocktakeRaw`).

## 3. Đổi kỳ vọng ở test cũ (cần chủ dự án duyệt)
Không xóa, không skip, không nới test. Chỉ đổi kỳ vọng vì "Kiểm kê" không còn là mục "chưa triển khai":
1. `tests/unit/shell.test.tsx`: danh sách liên kết của OWNER có thêm "Kiểm kê" giữa "Tồn đầu" và "Đảo phiếu"; tiêu đề mục chưa triển khai đổi từ "dự kiến đợt 4.5" thành "dự kiến đợt 4.6".
2. `tests/unit/reversal-list.test.tsx` (test của 4.5b): kỳ vọng `batch` của "Kiểm kê" đổi từ `"4.5"` thành `undefined`; tên test đổi theo. Mục này **không** được nêu trong kế hoạch C12 (chỉ nêu `shell.test.tsx`), báo cáo thêm ở đây.

## 4. Bảng kiểm chứng
| Hạng mục | Kết quả |
|---|---|
| `tsc --noEmit` | PASS (exit 0) |
| `eslint --max-warnings=0 src e2e tests` | PASS |
| Unit mới: `stocktake-create` 32, `stocktake-list` 9 | PASS 41/41 |
| Toàn bộ vitest trong sandbox | 713 PASS / 1 FAIL / 714. FAIL duy nhất `toolchain.test.ts` (Node 22.23.5 ≠ 24.24.0), cũng FAIL ở baseline; trên máy chủ dự án (Node 24.24.0) kỳ vọng 714/714 (673 + 41) |
| Kiểm tra đột biến (bỏ hủy khi đổi bộ lọc; bỏ kiểm tra nhất quán giữa các trang) | Test tương ứng FAIL đúng chỗ, đã hoàn nguyên |
| E2E `zz-phase45-stocktake-create.spec.ts` (16 test) | **NOT RUN** (sandbox không có Docker/Gradle/Postgres) |
| `Test-Web.ps1` đầy đủ, `Test-Full.ps1` | **NOT RUN** |
| `CI`, `Web CI` | NO RUN (chưa push) |

Tổng kỳ vọng sau nghiệm thu (chưa phải kết quả): 714 unit, 197 E2E; Backend 859.

## 5. Phủ yêu cầu bổ sung
| Yêu cầu | Unit | E2E (NOT RUN) |
|---|---|---|
| C6: ≥101 SKU, size=100, không trùng, đổi bộ lọc khi đang tải | có (101, 200, 201, đổi bộ lọc, đổi dữ liệu, thêm tay khi tải) | 101 SKU hai trang, tạo đúng 101 dòng |
| C10-C11 nháp và đối soát sau tải lại | có | có |
| C13 ID an toàn | có (9007199254740993, 9007199254740991) | không (cần ID thật vượt giới hạn) |
| Hạ quyền STAFF | có | có (2 test) |
| 200 SKU, 2000 dòng | có | có (200 SKU x 11 lô = 2200 dòng bị 422, bớt 19 SKU còn 1991 dòng tạo được) |
| SKU bận | có | có (liên kết, bỏ rồi gửi lại; tranh chấp đồng thời) |
| SKU hết tồn giữa lúc chọn và gửi | có | có |
| Không tạo trùng | có | có (bấm đúp; mất phản hồi đã/chưa nhận) |

## 6. Lệnh chạy trên máy (PowerShell)
```powershell
# Giải nén ZIP ra ngoài repo, rồi tại gốc repo (cây làm việc sạch, đang ở main = 64ae718):
git status --short            # phải rỗng
git am <thư mục giải nén>\patches\0001-*.patch
cd admin-web
npm run typecheck; npm run lint
cd ..
.\ops\Test-Web.ps1 -Spec zz-phase45-stocktake-create.spec.ts   # PARTIAL, không phải nghiệm thu
.\ops\Test-Web.ps1 -Spec shell.test.tsx                         # tùy chọn
.\ops\Test-Web.ps1                                              # nghiệm thu đầy đủ, cây sạch, commitDirty=False
git am <thư mục giải nén>\patches\0002-*.patch                  # tài liệu, sau khi nghiệm thu
```
Gửi lại cho tôi: RunId, commit, `commitDirty`, số PASS/FAIL/SKIP của lần đầy đủ. Sau đó mới cập nhật `ops/web-test-baseline.json` và đóng COMPLETED.

## 7. Checklist nghiệm thu
- [x] `git am 0001` áp dụng sạch trên `64ae718`.
- [x] `-Spec zz-phase45-stocktake-create.spec.ts` 16/16 PASS.
- [x] `Test-Web.ps1` đầy đủ PASS, 0 FAIL, 0 SKIP, `commitDirty=False`, unit ≥714, E2E ≥197.
- [x] Hai thay đổi kỳ vọng ở mục 3 được duyệt.
- [x] Không có thay đổi Backend, migration, contract, allowlist, proxy, dependency, CI.
- [x] Bộ chọn không hiện số lượng tồn; không cột tiến độ ở danh sách.
- [x] Chủ dự án xác nhận COMPLETED (tôi không tự đánh dấu).
