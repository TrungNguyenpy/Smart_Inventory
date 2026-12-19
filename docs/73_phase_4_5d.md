# Phase 4.5d: Kiểm kê, màn đếm (hướng dẫn và nghiệm thu)

Ngày lập: 19/12/2026. Trạng thái: **COMPLETED local 19/12/2026** (chủ dự án nghiệm thu 12:48; commit mã `c4fea53`, `commitDirty=False`, RunId `20261219-123920-f7d0`; chưa push/CI). Spec riêng 12/12 PASS (RunId `20261219-123649-2313`); `Test-Web.ps1` đầy đủ PASS 1009/1009, 0 FAIL, 0 SKIP, exit 0. Baseline mới 784 unit / 209 E2E, Backend 859. Kiểm tay (mục 7) và `CI`/`Web CI` chưa ghi nhận. Kế hoạch đã duyệt: `docs/72`. 4.5e (duyệt đợt, kết quả) chưa làm.

## 1. Phạm vi đã làm
- `/stocktakes/{id}`: màn đếm (đếm mù QĐ-B1). Tiến độ lấy từ `summary` **toàn đợt**; bảng dòng phân trang phía server (50 dòng/trang, URL giữ `counted`, `sku`, `page`); lọc "Trạng thái đếm" và mã SKU chính xác; **không** có lọc chênh lệch, không gửi `hasVariance`.
- Mỗi dòng: số đếm + đơn vị (nạp lười `GET /api/skus/{id}/units` khi nhập) + ghi chú; **Enter lưu và nhảy dòng chưa đếm kế tiếp**, ↑/↓ đổi dòng, Esc hủy sửa, Alt+H mở lịch sử; ô lớn hơn trên màn cảm ứng. 0 là số đếm hợp lệ. Số gửi đúng từng chữ số (`stringifyExact`). Backend quyết định quy đổi, độ lệch, `NOTE_REQUIRED`; web không tự tính.
- **Đếm mù ở biên dữ liệu:** bộ đọc danh sách trắng (`src/lib/stocktake-count.ts`) bỏ `systemQty`, `currentQty`, `variance`, `variancePercent` (và `withVariance` khi đợt còn DRAFT) **trước khi** vào cache, state, kho nháp và lỗi. `NOTE_REQUIRED` dùng câu cố định, bỏ extras. Áp cho bảng dòng, bảng lô chưa có dòng, phản hồi lần đếm, lịch sử đếm và `StocktakeBlock` ở `/documents/{id}`. Đây là quy ước giao diện, **không phải bảo mật**: DevTools vẫn thấy phản hồi mạng (QĐ-B1).
- **Mỗi lần đếm một `requestId`, một POST.** Mỗi dòng có nháp riêng (`count:<đợt>:<lô>` trong kho nháp chung, nên cảnh báo đăng xuất có sẵn bao phủ). Thân và `requestId` được lưu **trước khi gửi**; chưa rõ kết quả thì khóa đúng dòng đó; "Gửi lại đúng nội dung cũ" gửi nguyên thân đã lưu; `requestId` mới chỉ khi ý định mới hoặc sau lỗi đã xác định cộng nội dung đã sửa (đổi ghi chú cũng là ý định mới, vì replay không so ghi chú).
- **Khung đối soát** luôn hiện khi còn lần gửi chưa rõ, kể cả khi đợt đã đóng hoặc bảng đã ẩn: Kiểm tra (lời trung tính), Gửi lại, Bỏ yêu cầu cũ (cần tích xác nhận), "Kiểm tra tất cả", "Gửi lại tất cả" (lần lượt, dừng ở lỗi đầu). `STATE_CONFLICT`/`LOT_NOT_IN_SCOPE`/`NOTE_REQUIRED`/`VALIDATION_FAILED`/404 khi gửi lại chứng minh lần cũ chưa ghi: bỏ trạng thái chưa rõ nhưng **giữ nội dung nhập**.
- **Tranh chấp:** Backend không có kiểm tra lạc quan (lần ghi sau thắng, lần trước thành `superseded`). Sau mỗi lần lưu web tải lại từ Backend; phản hồi replay chỉ là bản chụp và **không ghi đè** số hiện hành. Hiện thông báo trung tính khi có lần đếm mới hơn hoặc người khác cùng đếm lúc mình nhập.
- Phân trang không bỏ sót: "Dòng a-b / tổng · trang x/y", Trước/Sau/Trang cuối, trang vượt giới hạn có nút "Về trang cuối", cảnh báo khi `totalItems` lệch `summary` (chỉ khi không lọc SKU), hết dòng chưa đếm trong trang có nút sang trang sau. Lô chưa có dòng: tiêu đề kèm `unlistedTotal` thật, "Đang hiện m trong n lô" khi bị cắt ở 100; không báo "đã đếm xong" khi còn lô chưa có dòng. Dòng "vừa lưu" được giữ trên màn khi rời bộ lọc, **không** cộng vào tổng hay tiến độ.
- Đợt không còn DRAFT: khóa đếm, ẩn bảng, giữ khung đối soát. Lịch sử đếm một dòng (mới nhất trước, "Đã bị thay thế"/"Hiện hành", phân trang, không số hệ thống) mở bằng **hộp thoại** (khác kế hoạch: ngăn bên).
- Đăng xuất khi còn lần đếm chưa rõ: hộp thoại nêu số lần đếm, nút "Ở lại".
- Danh sách `/stocktakes`: cột "Thao tác" với liên kết "Đếm" cho đợt DRAFT. Breadcrumb "Ghi kho / Kiểm kê / Đếm". `StocktakeBlock` ở `/documents/{id}`: bỏ "Có chênh lệch" khi DRAFT, thêm liên kết "Mở màn đếm"; phiếu đã chốt vẫn hiện "Có chênh lệch".
- Không đổi: Backend, migration V1-V4, API contract, allowlist, proxy, dependency, CI. `ops/web-test-baseline.json` đã nâng lên 784 / 209 khi nghiệm thu.

## 2. Tệp
Mới: `src/lib/{stocktake-count,count-drafts}.ts`, `src/components/stocktakes/{count-screen,count-row,count-reconcile,count-history}.tsx`, `src/app/(app)/stocktakes/[id]/page.tsx`, `tests/unit/{stocktake-blind.test.ts,count-drafts.test.ts,stocktake-count.test.tsx,stocktake-count-shell.test.tsx}`, `e2e/zz-phase45-stocktake-count.spec.ts`.
Sửa: `shell/nav.ts`, `shell/user-actions.tsx`, `documents/document-detail.tsx`, `stocktakes/stocktake-list.tsx`, `lib/documents.ts` (bỏ kiểu `StocktakeSummary`), `lib/form/quantity.ts` (thêm `parseCountInput`, 0 hợp lệ), `lib/exact-decode.ts` (thêm khóa `countedQty` để số lớn không bị làm tròn), `e2e/support/backend.ts` (chỉ thêm ở cuối: `futureDate`, `countRaw`, `readStocktakeLines`, `readUnlisted`, `readCountHistory`, `unitIdOf`), `tests/unit/documents.test.tsx`.

## 3. Đổi kỳ vọng ở test cũ (đã được duyệt ở yêu cầu 7)
Không xóa, không skip, không nới test.
1. `tests/unit/documents.test.tsx`, test "kiểm kê: chỉ lấy phần tổng hợp" thay bằng hai test chặt hơn. DRAFT: mock có số "mồi" (987654, 424242, 777777), kỳ vọng "Tổng dòng4Đã đếm3Chưa đếm1" (không có "Có chênh lệch"), có liên kết "Mở màn đếm" tới `/stocktakes/60`, không số mồi nào trong DOM. Phiếu đã chốt: vẫn "Có chênh lệch2", không có liên kết đếm. Lý do: F9, khối cũ vi phạm đếm mù ở đợt DRAFT.
2. Cột "Thao tác" của danh sách: `stocktake-list.test.tsx` không phải đổi (test hiện có không khẳng định tập cột); kiểm tra cột mới nằm ở `stocktake-count-shell.test.tsx`.
3. E2E cũ `documents.spec.ts` (dòng 146 và 154) không cần đổi: đợt đã duyệt vẫn "Có chênh lệch1"; đợt đang mở vẫn "Chưa đếm1" và còn ghi chú "CHƯA ghi sổ". Đã xác nhận bằng lần chạy đầy đủ PASS.

## 4. Bảng kiểm chứng
Sandbox của tôi (trước khi giao): `tsc`, `eslint --max-warnings=0` PASS; unit mới 70/70; vitest toàn bộ 783/784 (chỉ `toolchain.test.ts` lỗi do Node 22). Kết quả do chủ dự án chạy trên máy dự án (Node 24.24.0, Windows 10):

| Hạng mục | Kết quả |
|---|---|
| Spec riêng `zz-phase45-stocktake-count.spec.ts` | PASS 12/12 (RunId `20261219-123649-2313`, commit `c4fea53`); kết quả PARTIAL, không dùng để nghiệm thu |
| `Test-Web.ps1` đầy đủ (nghiệm thu) | **PASS 1009/1009**, 0 FAIL, 0 SKIP, exit 0, RunId `20261219-123920-f7d0`, `commitDirty=False` |
| Trong đó: unit | 785 mục báo cáo (784 test + 1 mục khung) PASS; kể cả `toolchain.test.ts` |
| Trong đó: E2E | 209 test PASS (197 + 12 mới), 212 mục báo cáo; toàn bộ E2E cũ, gồm `documents.spec.ts` và `zz-phase45-stocktake-create.spec.ts`, PASS |
| `Test-Full.ps1` | không chạy (không yêu cầu cho đợt này) |
| Kiểm tay trên trình duyệt/tablet (mục 7) | **chưa ghi nhận** |
| `CI`, `Web CI` | NO RUN (chưa push) |

Baseline mới (đã ghi vào `ops/web-test-baseline.json`): **784 unit / 209 E2E**; Backend 859 không đổi.

## 5. Phủ yêu cầu bổ sung
| Yêu cầu | Unit | E2E (PASS) |
|---|---|---|
| 1. Đếm mù trước cache/state/kho nháp/lỗi; lịch sử; `StocktakeBlock` | `stocktake-blind` (bộ đọc, `blindError`, `postCount`), `stocktake-count` (DOM, cache React Query, kho nháp), `documents.test` | thân trang và kho nháp không chứa số hệ thống 98765,4321; không chữ "chênh lệch" |
| 2. Phân trang, `summary`, "vừa lưu" | 120 và 2000 dòng, trang vượt giới hạn, lọc SKU không báo lệch, "vừa lưu" không đổi tiến độ | 52 dòng hai trang so với Backend; > 100 lô chưa có dòng |
| 3. Idempotency | `count-drafts` (thân/`requestId` giữ, ý định mới, bấm đúp, 503/403 giữ chưa rõ) | mất phản hồi sau khi máy chủ nhận; mất trước khi nhận; tải lại |
| 4. Replay không ghi đè | bản chụp 5 so với hiện hành 9 | hai người đếm: lần sau thắng, lần trước `superseded` |
| 5. Đợt đã đóng | khung đối soát còn khi `POSTED`/`CANCELLED`/lỗi tải | đợt bị hủy khi đang đếm |
| 6. Cảnh báo đăng xuất | `stocktake-count-shell` | (không) |
| 8. Không đổi Backend/API/allowlist/proxy/dependency/CI/migration | `git diff --stat` chỉ trong `admin-web/` và `docs/` | |

## 6. Lệnh kiểm tra trên máy (PowerShell, Windows 10; đã thực hiện đến bước 4, bước 5 là áp patch nghiệm thu)
```powershell
# 1. Giải nén NGOÀI repo, rồi đứng ở repo sạch
Expand-Archive -Path "$HOME\Downloads\Smart_Inventory_4.5d.zip" -DestinationPath "$HOME\si45d" -Force
cd <thư-mục-repo>
git status --short            # phải rỗng
git am "$HOME\si45d\patches\0001-*.patch"
# 2. Chạy riêng spec mới (kết quả PARTIAL, không dùng để nghiệm thu)
.\ops\Test-Web.ps1 -Spec zz-phase45-stocktake-count.spec.ts
# 3. Chạy lại các spec cũ chạm tới
.\ops\Test-Web.ps1 -Spec documents.spec.ts
.\ops\Test-Web.ps1 -Spec zz-phase45-stocktake-create.spec.ts
# 4. Nghiệm thu: chạy ĐẦY ĐỦ trên cây sạch (commitDirty=False)
git status --short            # phải rỗng
.\ops\Test-Web.ps1
# 5. Sau khi nghiệm thu, báo kết quả để tôi cập nhật baseline; rồi áp patch tài liệu
git am "$HOME\si45d\patches\0002-*.patch"
```

## 7. Checklist kiểm tay (CHƯA ghi nhận kết quả; các mục này không được đánh dấu PASS khi chưa có người kiểm)
- [ ] Đợt có số hệ thống lớn (spec "đếm mù"): trang không có số đó, không có chữ "chênh lệch", nhập số lệch thì chỉ hiện câu "cần ghi chú 3-200 ký tự".
- [ ] Mở `/documents/{id}` của đợt DRAFT: chỉ có Tổng dòng / Đã đếm / Chưa đếm và liên kết "Mở màn đếm".
- [ ] Đếm bằng bàn phím liên tục (Enter) qua nhiều dòng, sang trang 2; đếm 0; đếm lại và xem lịch sử.
- [ ] Đếm bằng đơn vị quy đổi; nhập số quy ra không nguyên thì báo lỗi trên dòng.
- [ ] Ngắt mạng giữa lúc lưu (DevTools offline): dòng khóa, khung đối soát hiện, Kiểm tra rồi Gửi lại chỉ ghi một lần; tải lại trang vẫn còn khung đối soát.
- [ ] Đăng xuất khi còn lần đếm chưa rõ: có cảnh báo và nút "Ở lại".
- [ ] Hai trình duyệt cùng đếm một lô: người sau thắng, có thông báo.
- [ ] Hủy đợt ở nơi khác khi đang đếm: màn khóa nhưng khung đối soát còn.
- [ ] Màn hình cảm ứng/tablet: ô nhập và nút đủ lớn, Enter ảo ("Tiếp") chuyển dòng.
- [ ] `git diff 23103a7 --stat` chỉ trong `admin-web/` và `docs/`.

## 8. Giới hạn đã biết
- Đếm mù chỉ là quy ước giao diện; người dùng mở DevTools vẫn đọc được số hệ thống trong phản hồi mạng (QĐ-B1). Chặn thật phải làm ở Backend (ngoài phạm vi 4.5d).
- Backend không có kiểm tra lạc quan: web chỉ phát hiện tranh chấp **sau** khi lưu và không thể chặn.
- Lịch sử đếm không trả `requestId`, nên "Kiểm tra" không chứng minh được lần gửi nào đã vào; chỉ "Gửi lại đúng nội dung cũ" là chắc chắn.
- Hành vi giao diện đã được E2E (Chromium, Backend thật) và unit test (jsdom) kiểm; chưa có kiểm tay trên máy tablet/cảm ứng thật (mục 7).
- Khung 2000 dòng và ID vượt giới hạn an toàn chỉ có unit test, không có E2E.

## 9. Lịch sử lỗi khi chạy E2E lần đầu và cách xử lý
Lỗi nằm ở dữ liệu và thời điểm trong spec E2E, **không** ở mã màn đếm hay Backend. Mã sản phẩm không đổi qua fix1, fix2.

**Lần 1 (commit `d30065b`, spec riêng): 6/12 FAIL.** Nguyên nhân (suy ra từ `StocktakeRules.noteRequired` và `StocktakeService.executeCount`):
1. Seed mỗi lô 10 đơn vị gốc; Backend bắt buộc ghi chú khi đếm 0 (tồn > 0), khi tồn 0 mà đếm > 0, hoặc khi lệch trên 10%. Spec đếm 7, 6, 5, 8, 3, 2 không kèm ghi chú nên nhận 422 `NOTE_REQUIRED` thay vì 201: test đếm/đếm 0/đếm lại, đơn vị quy đổi, hai người cùng đếm, hai test mất phản hồi.
2. Test đếm mù nhập `"98765.4321"`: tồn kho tính theo số nguyên đơn vị gốc nên `POST /api/receipts` trả 422.
3. Test mất phản hồi sau khi máy chủ nhận: số 6 bị Backend từ chối nên máy chủ chưa ghi gì dù test giả định đã ghi.
4. Câu cố định `NOTE_REQUIRED` của màn đếm có chữ "chênh lệch" nên assertion cấm chữ này tự gây lỗi.

**fix1** (spec): dùng số hợp lệ (9, 11, 3 hộp = 9 đơn vị gốc) hoặc đếm kèm ghi chú qua helper `countWithNote` (422, ô ghi chú mở, nhập, Lưu, 201); tồn `"98765"`; assertion rò rỉ cắt đúng câu cố định rồi mới cấm số tồn, độ lệch, các chữ "chênh lệch", "tồn hệ thống", "variance", "systemQty" và mọi phần trăm (kho nháp vẫn nằm trong phần bị kiểm); handler `route.fetch()` ghi mã trạng thái để khẳng định máy chủ trả 201 trước khi ngắt phản hồi; dùng `expect.poll` cho các so sánh với Backend sau POST.

**Lần 2 (commit `1466eec`): 1/12 FAIL** (test mất phản hồi dù máy chủ đã nhận): khung đối soát hiện ngay khi bấm gửi (thân và `requestId` được lưu trước khi gửi), nên khẳng định mã trạng thái chạy trước khi `route.fetch()` xong. **fix2:** chuyển sang `expect.poll(() => serverStatus).toBe(201)`.

**Lần 3 (commit `c4fea53`):** spec riêng 12/12 PASS, rồi `Test-Web.ps1` đầy đủ 1009/1009 PASS. Không xóa, không skip test, không đổi timeout.
