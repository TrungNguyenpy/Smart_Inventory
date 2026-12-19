# Phase 4.5f: Tích hợp, nghiệm thu và hồ sơ đóng Phase 4.5 (hướng dẫn, bàn giao 4.5S)

Ngày lập: 19/12/2026. Trạng thái: **4.5f COMPLETED local 19/12/2026** (chủ dự án nghiệm thu 16:06; commit nghiệm thu `e5986c9`, `commitDirty=False`). **Phase 4.5 COMPLETED local, chưa đóng hoàn toàn** cho tới khi `CI` và `Web CI` xanh trên commit đã push. Kế hoạch đã duyệt: `docs/76` (P0-P15 kèm 7 điều chỉnh).

## 1. Phạm vi đã làm (chỉ test và helper, KHÔNG sửa `src/`)
- `e2e/zz-phase45-integration.spec.ts` (18 E2E, mỗi ca chuỗi có `test.setTimeout(120_000-180_000)`):
  - 4 ca bắt buộc của 4.5e: `STOCKTAKE_HISTORY_NEGATIVE`; `IDEMPOTENCY_CONFLICT` thật ở Backend (ghim requestId, kiểm thân POST); đợt bị hủy ở nơi khác (kèm biến thể đã được người khác duyệt); người từng đếm bị ghi đè vẫn không duyệt được.
  - Chuỗi I1 (nhập kho, kiểm kê, đảo phiếu nhập bị chặn bởi kiểm kê), I2 (kiểm kê, xuất kho, yêu cầu đảo, duyệt đảo), I3 (rút yêu cầu đảo, hủy đợt giữ số đã đếm, đợt mới cùng SKU).
  - Ma trận phân quyền ba vai trò (API và nút ẩn/hiện); lỗi nghiệp vụ không ghi sổ; replay và đồng thời (tạo đợt, đếm, duyệt, yêu cầu đảo, duyệt đảo).
  - Số lớn: hệ thống 9007199254740998 và Long.MAX 9223372036854775807 qua đơn vị hệ số lớn.
  - Đếm mù, cache, nháp `approve:<id>` và `approved:<id>`, đổi quyền, đăng xuất.
  - Bàn phím (hộp duyệt/đảo/hủy, màn đếm) và tablet 768x1024, 1024x768 (mục tiêu 44 CSS px).
- Helper bổ sung ở cuối `e2e/support/backend.ts`: đọc đủ mọi trang lô (kể cả hết tồn) và biến động bằng BigInt, so trước/sau, bất biến sổ cái, đếm audit, đọc dòng kiểm kê chính xác, thêm đơn vị hệ số lớn.
- `tests/unit/phase45-audit.test.ts` (7 unit sau fix3): không ép `Number/parseFloat/parseInt` trên trường số lượng ở mã kiểm kê; màn đếm không có trường số hệ thống; `approved:` không lưu phản hồi đầy đủ; chỉ kho nháp chạm sessionStorage; endpoint 4.5 nằm trong allowlist; nút duyệt khóa khi đang gửi.
- Không đổi: Backend, migration V1-V4, API contract, allowlist, proxy, dependency, CI, `src/`.

## 2. Đính chính so với `docs/76` bản đầu
Bản đầu ghi "vượt 2^53 không thể xuất hiện". **Sai.** Giới hạn 12 chữ số chỉ áp cho số nhập; hệ số đơn vị là bigint nên lượng đơn vị gốc tới Long.MAX tạo được. E2E phủ hai giá trị biên đó; không tuyên bố phủ toàn miền 64 bit. Giá trị vượt Long chỉ có unit test (4.4a, 4.5d, 4.5e).

## 3. Bảng kiểm chứng (kết quả nghiệm thu của chủ dự án)
| Hạng mục | Kết quả |
|---|---|
| Commit nghiệm thu | `e5986c9`, `commitDirty=False` |
| `Test-Web.ps1` đầy đủ | **PASS 1101/1101**, 0 FAIL, 0 SKIP (RunId `20261219-153035-d49c`) |
| `Test-Full.ps1` | **PASS 1960/1960**, 0 FAIL, 0 SKIP, exit 0 (`ops/reports/full-20261219-154701/summary.json`) |
| Trong đó Backend (`Test-All`) | **859/859 PASS** (không đổi) |
| Trong đó Admin Web | **1101/1101 PASS** (RunId `20261219-155552-717b`) |
| Web trong số báo cáo | 846 unit + 239 E2E; Web-Unit 847 mục = 846 + 1 mục khung, Web-E2E 242 mục = 239 + 3 mục khung (không có chênh lệch số test thực tế) |
| Spec tích hợp `zz-phase45-integration.spec.ts` | 18/18 E2E PASS, gồm bốn ca bắt buộc chuyển từ 4.5e |
| Kiểm tay trình duyệt/tablet/cảm ứng thật, trình đọc màn hình | **chưa ghi nhận** (mục 6) |
| `CI`, `Web CI` | **PENDING, chưa xác minh** (chưa push; chủ dự án sẽ push và kiểm tra) |
| Sandbox của tôi | `tsc`, `eslint --max-warnings=0` PASS; vitest chỉ `toolchain.test.ts` lỗi vì Node 22 (giống baseline); không chạy E2E |

**Baseline mới (`ops/web-test-baseline.json`): 846 unit / 239 E2E**; Backend giữ 859. Test mới của 4.5f: 13 unit (7 `phase45-audit.test.ts` + 6 `phase45-regression.test.tsx`) và 18 E2E.

**Ghi riêng: lần `Test-Full.ps1` lỗi môi trường.** Một lần chạy `Test-Full.ps1` trước đó thất bại vì tiến trình Java còn giữ file JAR (lỗi môi trường, không liên quan tới mã hay test); sau khi giải phóng tiến trình, chạy lại thành công và cho kết quả nghiệm thu ở trên. Lần lỗi không được dùng làm bằng chứng và không có RunId được cung cấp.

## 3b. Lịch sử chạy thật và nguyên nhân fix1-fix5
| Lần | Kết quả | Nguyên nhân và xử lý |
|---|---|---|
| Spec lần 1 (`8340ba2`, RunId `20261219-142816-034a`) | 12/18 PASS | 6 lỗi: ba do test, hai do mã sản phẩm (STATE_CONFLICT, tiêu điểm), một timeout do test (idempotency) |
| **fix1** (`ec5cec5`, RunId `20261219-144147-79e9`) | 13/18 | Sửa fixture/locator: `unitIdOf` tra không phân biệt hoa thường (Backend chuẩn hóa mã đơn vị); `openReview` không đòi bảng khi đợt đếm khớp hết (mặc định chỉ hiện dòng có chênh lệch) |
| **fix2** | (cùng đợt) | Sửa locator và luồng: sau `reload` màn đối chiếu quay về bước xác nhận, phải xác nhận lại trước khi duyệt; chọn đúng dòng dữ liệu duy nhất sau khi mở lại kết quả bằng GET |
| **fix3** (`26f7e5e`, RunId `20261219-150248-18e5`) | 16/18 | **Hai sửa mã sản phẩm** (mục 3c): trạng thái cũ sau `STATE_CONFLICT`; trả tiêu điểm của `Dialog` và `ConfirmDialog`. Ba chỗ E2E chỉnh theo hành vi mới |
| **fix4** | | Sửa đường dẫn mở lại kết quả POSTED: tải lại ngay tại `/stocktakes/{id}/review` chỉ hiện thông báo POSTED, không có bảng kết quả; phải mở lại bằng `/stocktakes/{id}`. Thêm kiểm tra biến động, điều chỉnh và dạng số mũ sau khi mở lại |
| `Test-Web` (RunId `20261219-151414-4739`) | 14 E2E lỗi, đều ở `zz-phase45-stocktake-create` | Hồi quy do fixture Long.MAX của spec tích hợp (mục 3d) |
| **fix5** | | Fixture Long.MAX dùng SKU chỉ có lô LBIG (tổng đúng bằng Long.MAX) để không làm hỏng danh sách tồn dùng chung. **Chỉ sửa fixture, không khắc phục khoảng hở Backend (S3)** |
| Nghiệm thu (`e5986c9`) | `Test-Web` 1101/1101 (RunId `20261219-153035-d49c`); `Test-Full` 1960/1960 (Web RunId `20261219-155552-717b`) | Một lần `Test-Full` trước đó lỗi môi trường (Java giữ file JAR), đã xử lý khi chạy lại (mục 3) |
Không có assertion nào bị bỏ, nới, skip hay tăng timeout; không mock API. Đổi kỳ vọng test cũ: một dòng ở `zz-phase45-stocktake-approve.spec.ts` (ca hai người duyệt cùng lúc) theo hành vi mới của mục 3c.

## 3c. Hai sửa mã sản phẩm trong 4.5f (ngoại lệ có kiểm soát đối với P1, chủ dự án duyệt 19/12/2026 14:57)
1. **Trạng thái cũ sau `STATE_CONFLICT`:** truy vấn trạng thái đợt có `staleTime` 30 giây nên màn vẫn hiện DRAFT. Sửa: `refreshStatusAfterConflict` (`lib/stocktake-approve.ts`), gọi từ hộp duyệt khi `STATE_CONFLICT`; chỉ làm mới truy vấn đọc, không gửi lại, không requestId mới, không ghi sổ. Hệ quả: người dùng thấy thông báo "Đợt đã được ghi sổ…/Đợt đã bị hủy…" kèm liên kết thay vì liên kết trong hộp.
2. **Tiêu điểm sau Esc/Hủy:** Radix chỉ trả tiêu điểm về `Trigger`; các hộp thoại mở bằng state không có `Trigger`. Sửa: hook `useReturnFocus` (`components/ui/return-focus.ts`) áp vào `Dialog` và `ConfirmDialog` dùng chung, nên ảnh hưởng mọi hộp thoại của ứng dụng (tất cả chỉ được lợi); focus trap, Esc và khóa khi đang gửi không đổi.
Test hồi quy: `tests/unit/phase45-regression.test.tsx` (6) và 1 kiểm tra tĩnh trong `phase45-audit.test.ts`; E2E được chỉnh theo hành vi mới (3 chỗ, vẫn kiểm trạng thái, dữ liệu, số lần ghi sổ).

## 3d. Phát hiện Backend: tràn tổng tồn SKU (chuyển thành S3)
- `GET /api/inventory/stock` (`InventoryQueryService.STOCK_CTE`, dùng chung với `AlertService`) tính `CAST(sum(quantity) AS bigint)` theo SKU cho mọi SKU trước khi lọc/phân trang. Một SKU có tổng tồn vượt Long.MAX làm lỗi toàn bộ danh sách tồn và cảnh báo của mọi SKU.
- Backend vẫn cho tạo trạng thái đó: `toBaseQty` chỉ chặn từng dòng trong 63 bit, hệ số đơn vị `factor` chỉ cần `>= 2`.
- Trạng thái xác nhận: nguyên nhân được suy ra từ mã Backend và khớp mọi triệu chứng (14 lỗi chỉ ở spec chạy sau spec tích hợp, biến mất sau fix5); log `out of range` chưa được cung cấp.
- Việc sửa fixture (fix5: SKU Long.MAX chỉ có lô LBIG, tổng đúng bằng Long.MAX) **không khắc phục lỗi Backend**; chỉ để ca biên kiểm đúng giá trị mà API đọc hiện hỗ trợ.

## 4. Lệnh trên máy (PowerShell, Windows 10)
```powershell
Expand-Archive -Path "$HOME\Downloads\Smart_Inventory_4.5f.zip" -DestinationPath "$HOME\si45f" -Force
cd <thư-mục-repo>
git status --short            # phải rỗng
git am "$HOME\si45f\patches\0001-*.patch"
# Chạy riêng spec mới (PARTIAL, không dùng để nghiệm thu)
.\ops\Test-Web.ps1 -Spec zz-phase45-integration.spec.ts
# Nghiệm thu: cây sạch, cùng một commit
git status --short
.\ops\Test-Web.ps1
.\ops\Test-Full.ps1
# Sau khi báo kết quả: patch tài liệu tổng hợp thay patch 0002
```
Nếu một ca E2E thất bại: gửi RunId, tên ca và đoạn lỗi. Tôi phân tích trước. Nếu nguyên nhân là mã sản phẩm hoặc Backend thì báo cáo và chờ duyệt; không sửa `src/` trong gói này.

## 5. Tiêu chí nghiệm thu
- [x] Spec tích hợp 18/18 PASS; mọi E2E cũ PASS.
- [x] `Test-Web.ps1` PASS đầy đủ (1101/1101), `commitDirty=False`.
- [x] `Test-Full.ps1` PASS (1960/1960, Backend 859) trên cùng commit sạch `e5986c9`.
- [x] Không còn lỗi nghiệp vụ, quyền, toàn vẹn dữ liệu hoặc hồi quy nghiêm trọng chưa xử lý trong phạm vi 4.5. Ba hạng mục S1, S2, S3 là khoảng hở đã biết, chặn production, chuyển 4.5S.
- [x] Chủ dự án xác nhận kết quả (19/12/2026 16:06).

## 6. Checklist kiểm tay (CHƯA ghi nhận)
- [ ] Cảm ứng thật trên tablet: nút đếm, ghi chú, hộp duyệt.
- [ ] Bàn phím ảo không che ô nhập; nút "Tiếp".
- [ ] Trình đọc màn hình: tên bảng, vùng, hộp thoại.
- [ ] Ngắt mạng lúc duyệt rồi gửi lại trên trình duyệt thật.

## 7. Giới hạn đã chấp nhận (P9)
- Đếm mù là quy ước giao diện, không phải bảo mật.
- `preQty`/`driftQty` chỉ có trong phản hồi duyệt/replay; sau tải lại hiện "—".
- Chứng từ có ID 16+ chữ số không mở được trang chi tiết (Q13).
- Backend không có kiểm tra lạc quan khi hai người đếm cùng dòng.
- Tra tên lỗi tối đa 20 trang (2000 dòng).
- E2E số lớn chỉ tới Long.MAX; vượt Long chỉ unit test.
- Mục tiêu cảm ứng 44px là tiêu chí thiết kế nội bộ, không phải chứng nhận truy cập.

## 8. Phân biệt trạng thái đóng
- **COMPLETED local 4.5f:** chủ dự án xác nhận Test-Web và Test-Full PASS trên cùng commit sạch. Chưa đạt.
- **COMPLETED toàn Phase 4.5:** cần thêm `CI` và `Web CI` xanh trên commit nghiệm thu đã push, hoặc chủ dự án chấp nhận ghi PENDING. Hiện: PENDING/chưa xác minh.

## 9. Bàn giao sang 4.5S (ĐÃ TRIỂN KHAI và nghiệm thu local 19/12/2026 17:29, xem `docs/78`)
Ba hạng mục **chặn production**; 4.5S phải được nghiệm thu trước khi triển khai production (cập nhật `docs/65` mục 4 khi xong):
- **S1: Backend từ chối `unitCost` trái quyền STAFF** ở mọi trường hợp + test Backend. Đụng Backend: cần duyệt phương án riêng; baseline Backend 859 sẽ đổi và phải ghi rõ.
- **S2: xóa giá khỏi nháp khi hạ quyền:** chuyển `stripPrices` vào `session-provider` (chạy khi vai trò đổi, phủ toàn ứng dụng) + unit test. Chỉ ở web.
- **S3: Inventory Quantity Overflow Protection** (ngăn tràn số tổng tồn SKU). Fix5 chỉ sửa fixture, **chưa khắc phục** khoảng hở Backend (mục 3d). Chưa sửa Backend hay migration; chờ duyệt phạm vi S3 riêng. Khi lập kế hoạch ưu tiên: (1) kiểm soát **tổng tồn SKU trong giao dịch** (không chỉ từng dòng), (2) kiểm tra đồng thời (hai giao dịch cùng cộng vào một SKU), (3) dữ liệu hiện có (rà trạng thái đã vượt), (4) đường đọc `STOCK_CTE`, cảnh báo, gợi ý nhập. Không chỉ đặt giới hạn `factor`. E2E Long.MAX hiện chỉ kiểm tổng đúng bằng Long.MAX; khi S3 xong cần thêm ca từ chối trạng thái vượt.
- Refactor gộp form Xuất/Hủy chỉ làm khi được duyệt riêng.
- Đầu vào cho 4.5S: `docs/66` mục 5, hồ sơ này, `docs/76`.

## 10. Việc còn lại để đóng hoàn toàn Phase 4.5
- Chủ dự án áp patch tài liệu, push, kiểm tra `CI` và `Web CI` trên commit đã push, rồi đồng bộ GitHub Context. Đến lúc đó mới ghi `CI`/`Web CI` xanh (hiện PENDING) và đóng hoàn toàn Phase 4.5.
- Checklist kiểm tay (mục 6) vẫn chưa ghi nhận; không tự ghi PASS.
