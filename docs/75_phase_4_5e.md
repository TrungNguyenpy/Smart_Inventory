# Phase 4.5e: Kiểm kê, duyệt và kết quả (hướng dẫn và nghiệm thu)

Ngày lập: 19/12/2026. Trạng thái: **COMPLETED local 19/12/2026** (chủ dự án nghiệm thu 13:46; commit nghiệm thu `5147bce`, `commitDirty=False`, RunId `20261219-133325-09e5`). Spec riêng 12/12 PASS (RunId `20261219-132955-2b57`); `Test-Web.ps1` đầy đủ PASS 1070/1070, 0 FAIL, 0 SKIP, exit 0. Lần chạy đầu 11/12 PASS (RunId `20261219-131953-a599`), xử lý bằng fix1 chỉ ở spec và helper E2E (mục 9). Baseline mới 833 unit / 221 E2E, Backend 859. Kiểm tay (mục 7) và `CI`/`Web CI` chưa ghi nhận. Kế hoạch đã duyệt: `docs/74`. 4.5f và 4.5S chưa làm.

## 1. Phạm vi đã làm
- `/stocktakes/{id}/review` (OWNER/MANAGER, `RequireRole`): màn xác nhận trung gian "Xem số liệu đối chiếu" (mỗi lần vào màn, không lưu) rồi bảng đối chiếu, phân trang phía server 100 dòng/trang, mặc định chỉ dòng chênh lệch, lọc "Phạm vi dòng" và SKU; số hệ thống, chênh lệch, %, tồn hiện tại nguyên văn Backend; đối chiếu `totalItems` với `summary`.
- Hộp "Duyệt và ghi sổ đợt kiểm kê": tóm tắt, cảnh báo (không chặn) khi còn dòng chưa đếm hoặc lô chưa có dòng, lý do 3-200 ký tự, một lần bấm một POST.
- Lỗi: `STOCKTAKE_INCOMPLETE`, `STOCKTAKE_RETROACTIVE`, `STOCKTAKE_HISTORY_NEGATIVE` (tối đa 50 mục, "và n mục khác", tên SKU/lô tra từ dữ liệu toàn đợt không bị lọc, không có thì hiện ID chính xác, liên kết sang màn đếm), `PERMISSION_DENIED` (nguyên văn `detail`), `STATE_CONFLICT`, `STOCKTAKE_CONFLICT`, `VALIDATION_FAILED`.
- Idempotency: nháp `approve:<id>` lưu thân, `requestId`, lý do **trước khi gửi**; tải lại không tự gửi; "Gửi lại đúng nội dung cũ"; `IDEMPOTENCY_CONFLICT` không tự đổi `requestId`; "Bỏ yêu cầu cũ" cần tích xác nhận. Thông tin replay thành công (`approved:<id>`, chỉ `requestId` và lý do) tách khỏi nháp chưa rõ nên không kích hoạt cảnh báo đăng xuất; lần duyệt chưa rõ thì có cảnh báo riêng.
- Kết quả đợt POSTED (`/stocktakes/{id}`, dưới thông báo đã đóng 4.5d giữ nguyên): tóm tắt, người duyệt, lý do, `bySku`, bảng "Các dòng đã điều chỉnh". Ngay sau duyệt: đủ `preQty`, `driftQty` (phân trang web 100 dòng). Mở lại bằng GET: "—" cho hai cột đó, không tính từ tồn hiện tại. Nút "Tải lại chi tiết điều chỉnh" chỉ khi tab giữ `requestId` thành công của đúng tài khoản, đợt và lý do; chỉ gửi khi bấm. Phản hồi đầy đủ không bao giờ ghi vào kho lưu trữ.
- Lưu ý nghiệp vụ hiển thị: đợt đã ghi sổ bị sai thì tạo một đợt kiểm kê điều chỉnh mới, không dùng đảo phiếu.
- Liên kết: `/documents/{id}` ("Mở màn đếm", "Đối chiếu và duyệt", "Xem kết quả"), cột "Thao tác" danh sách (Đếm, Duyệt, Kết quả), breadcrumb "Ghi kho / Kiểm kê / Duyệt".
- Đếm mù: bộ đọc và khóa cache của màn đối chiếu/kết quả riêng; `gcTime: 0`; hủy và xóa truy vấn khi rời màn, khi duyệt xong, khi mất quyền. Đây là **quy ước giao diện, không phải bảo mật** (DevTools vẫn thấy phản hồi mạng).
- Không đổi: Backend, migration V1-V4, API contract, allowlist, proxy, dependency, CI. `ops/web-test-baseline.json` nâng lên 833 / 221 khi nghiệm thu.

## 2. Tệp
Mới: `src/lib/{stocktake-review,stocktake-approve}.ts`; `src/components/stocktakes/{review-screen,approve-dialog,approve-conflicts,approve-reconcile,result-section,stocktake-entry}.tsx`; `src/app/(app)/stocktakes/[id]/review/page.tsx`; `tests/unit/{stocktake-review.test.ts,stocktake-approve.test.ts,stocktake-review-screen.test.tsx,stocktake-links.test.tsx}`; `e2e/zz-phase45-stocktake-approve.spec.ts`.
Sửa: `lib/exact-decode.ts` (thêm khóa số chính xác `systemQty`, `variance`, `variancePercent`, `delta`, `preQty`, `driftQty`, `increaseBaseQty`, `decreaseBaseQty`, `running`), `app/(app)/stocktakes/[id]/page.tsx`, `documents/document-detail.tsx`, `shell/{nav,user-actions}.ts(x)`, `stocktakes/{stocktake-list,count-screen}.tsx` (count-screen: đổi đúng một câu về việc duyệt), `e2e/support/backend.ts` (chỉ thêm ở cuối).

## 3. Đổi kỳ vọng ở test cũ
Không xóa, không skip, không nới test cũ nào. Không đổi kỳ vọng nào. (Câu cũ "Việc duyệt thuộc đợt sau..." của màn đếm đã grep: không test nào khẳng định.)

## 4. Bảng kiểm chứng
Sandbox của tôi (trước khi giao): `tsc`, `eslint --max-warnings=0` PASS; vitest toàn bộ 832/833 (chỉ `toolchain.test.ts` lỗi do Node 22); 49 unit mới. Kết quả do chủ dự án chạy trên máy dự án (Node 24.24.0, Windows 10):

| Hạng mục | Kết quả |
|---|---|
| Spec riêng, lần đầu (commit `bf3511c`) | 11/12 PASS, 1 FAIL (RunId `20261219-131953-a599`), PARTIAL; nguyên nhân và fix1 ở mục 9 |
| Spec riêng sau fix1 | **PASS 12/12** (RunId `20261219-132955-2b57`); PARTIAL, không dùng để nghiệm thu |
| `Test-Web.ps1` đầy đủ (nghiệm thu) | **PASS 1070/1070**, 0 FAIL, 0 SKIP, exit 0, RunId `20261219-133325-09e5`, commit `5147bce`, `commitDirty=False` |
| Trong đó: unit | 833 test (784 + 49 mới) PASS, kể cả `toolchain.test.ts` |
| Trong đó: E2E | 221 test (209 + 12 mới) PASS; toàn bộ E2E cũ PASS |
| `next build` | nằm trong `Test-Web.ps1` đầy đủ (PASS theo tổng kết của lần chạy); không chạy riêng |
| `Test-Full.ps1` | không chạy (không yêu cầu cho đợt này) |
| Kiểm tay trên trình duyệt/tablet (mục 7) | **chưa ghi nhận** |
| `CI`, `Web CI` | NO RUN (chưa push) |

Baseline mới (`ops/web-test-baseline.json`): **833 unit / 221 E2E**; Backend 859 không đổi.

## 5. Lệnh kiểm tra trên máy (PowerShell, Windows 10; đã thực hiện đến bước 4, bước 5 là áp patch nghiệm thu)
```powershell
# 1. Giải nén NGOÀI repo, repo phải sạch
Expand-Archive -Path "$HOME\Downloads\Smart_Inventory_4.5e.zip" -DestinationPath "$HOME\si45e" -Force
cd <thư-mục-repo>
git status --short            # phải rỗng
git am "$HOME\si45e\patches\0001-*.patch"
# 2. Chạy riêng spec mới (PARTIAL, không dùng để nghiệm thu)
.\ops\Test-Web.ps1 -Spec zz-phase45-stocktake-approve.spec.ts
# 3. Chạy lại các spec cũ chạm tới
.\ops\Test-Web.ps1 -Spec zz-phase45-stocktake-count.spec.ts
.\ops\Test-Web.ps1 -Spec documents.spec.ts
# 4. Nghiệm thu: ĐẦY ĐỦ trên cây sạch (commitDirty=False)
git status --short
.\ops\Test-Web.ps1
# 5. Sau khi nghiệm thu: báo kết quả để tôi nâng baseline; rồi áp patch tài liệu
git am "$HOME\si45e\patches\0002-*.patch"
```

## 6. Ca chưa có E2E riêng (bắt buộc ở 4.5f)
Bốn ca dưới đây **chưa có E2E riêng** và **không được ghi nhận là đã PASS E2E**; hiện chỉ có unit test (và Backend có test riêng, baseline 859). Chuyển thành hạng mục bắt buộc của 4.5f (`docs/66`):
1. `STOCKTAKE_HISTORY_NEGATIVE` (tồn lịch sử âm) qua giao diện.
2. `IDEMPOTENCY_CONFLICT` qua giao diện (cùng `requestId`, lý do khác hoặc người khác; web không tự đổi `requestId`).
3. Đợt bị hủy ở nơi khác trước khi duyệt (`STATE_CONFLICT`).
4. Người từng đếm mà số đếm đã bị người khác ghi đè vẫn không được duyệt (403 `PERMISSION_DENIED`).

## 7. Checklist kiểm tay (CHƯA ghi nhận)
- [ ] Vào `/review` thấy màn xác nhận trước; chưa bấm thì trang không có số hệ thống; sau khi rời màn rồi mở màn đếm cùng đợt vẫn không có số.
- [ ] Duyệt đợt có chênh lệch; kết quả có đủ `bySku` và bảng điều chỉnh; tải lại thì cột tồn trước duyệt và biến động hiện "—", bấm "Tải lại chi tiết điều chỉnh" thì có số.
- [ ] Người đã đếm tự duyệt bị từ chối, hộp giữ lý do.
- [ ] Còn dòng chưa đếm: danh sách lỗi có mã SKU/lô và liên kết sang màn đếm đã lọc.
- [ ] Ngắt mạng lúc duyệt: khung đối soát; Gửi lại ghi đúng một lần; đăng xuất lúc đó có cảnh báo.
- [ ] STAFF không thấy liên kết duyệt; `/review` bị chặn.
- [ ] Đợt đã ghi sổ: không có đường duyệt/đếm lại; có dòng hướng dẫn tạo đợt kiểm kê điều chỉnh.

## 8. Giới hạn đã biết
- Đếm mù chỉ là quy ước giao diện (QĐ-B1).
- `preQty`/`driftQty` chỉ có trong phản hồi duyệt/replay; mở lại bằng GET hoặc tab khác không có (Backend không trả). Đề nghị Backend trả `adjustments` ở GET là việc riêng, ngoài 4.5e.
- Bốn ca ở mục 6 chưa có E2E riêng (chỉ unit test); sẽ làm ở 4.5f.
- Tra tên SKU/lô tối đa 20 trang (2000 dòng); vượt thì hiện ID.
- Khung 2000 dòng điều chỉnh chỉ có unit test.

## 9. Lịch sử lỗi khi chạy E2E lần đầu và cách xử lý
**Lần 1 (commit `bf3511c`, spec riêng): 11/12 PASS, 1 FAIL** (RunId `20261219-131953-a599`). Test "đếm mù được giữ: số hệ thống chỉ ở màn đối chiếu, quay lại màn đếm vẫn bị ẩn" hỏng ở `zz-phase45-stocktake-approve.spec.ts:345`: `expect(big.systemQty).toBe(98765)` nhận `null`. Nguyên nhân (đối chiếu `StocktakeService.executeCount`, `StocktakeReader`): Backend **chỉ chụp `systemQty` vào dòng tại thời điểm đếm lần đầu**; trước đó `systemQty` và `variance` là `null`, còn `currentQty` là tồn thật. Spec khẳng định `systemQty` trước khi đếm nên sai thứ tự. Lỗi nằm ở dữ liệu và thứ tự assertion của spec, **không** ở mã sản phẩm hay Backend.

**fix1** (`e2e/zz-phase45-stocktake-approve.spec.ts`, `e2e/support/backend.ts`): thêm helper `readStocktakeLineDetails` ở cuối `backend.ts` (kiểu `number | null`; không đổi helper cũ). Test đếm mù khẳng định trước khi đếm `[systemQty, countedQty, variance, currentQty] = [null, null, null, 98765]`, đếm 98760 và khẳng định 201, rồi dùng `expect.poll` đọc lại Backend tới khi `[systemQty, countedQty, variance] = [98765, 98760, -5]`. Các assertion đếm mù, màn đối chiếu và việc quay lại màn đếm giữ nguyên. Không có thay đổi mã sản phẩm; không xóa, skip, làm yếu test, không đổi timeout.

**Lần 2 (spec riêng sau fix1):** 12/12 PASS (RunId `20261219-132955-2b57`), rồi `Test-Web.ps1` đầy đủ 1070/1070 PASS (RunId `20261219-133325-09e5`).
