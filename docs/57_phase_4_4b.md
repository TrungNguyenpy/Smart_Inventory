# Phase 4.4b: Nhập kho (bàn giao)

Ngày 17/12/2026, bổ sung 18/12/2026. Trạng thái: **ĐÃ NGHIỆM THU LẦN 1 (commit `1535a18`, 668/668); BA QUYẾT ĐỊNH BỔ SUNG (mục 8) CHỜ NGHIỆM THU LẠI**. Kế hoạch `docs/56`. Nền `6ed4ab6` (505 unit / 104 E2E, Backend 859). Không sửa Backend, migration, API, dependency, proxy, allowlist, CI.

## 1. Đã làm
- **Chốt ID**: `apiFetch`, `fetchJsonText`, `sendBody` kiểm cả thành công lẫn lỗi; đăng nhập BFF kiểm trước `JSON.parse`; `?skuId=`, `?supplierId=` chỉ đổi sang số khi ≤ 15 chữ số.
- **`useDraft`**: lưu thân request trước khi gửi; khôi phục "chưa rõ" sau tải lại; gửi lại đúng từng byte.
- **Khung phiếu**: bảng dòng, ô chọn SKU bằng bàn phím, xem trước, khung chưa rõ, hook gửi.
- **Trang `/receipts/new`**: menu "Nhập kho"; cảnh báo đăng xuất khi còn lần gửi chưa rõ.

## 2. File thay đổi (trong `admin-web/`)
Mới: `src/app/(app)/receipts/new/page.tsx`, `src/lib/stock-write.ts`, `src/components/stock-write/{line-table,sku-picker,preview-panel,unresolved-panel,receipt-form}.tsx`, `use-document-submit.ts`, `tests/unit/{id-guard,stock-draft,stock-write}.test.ts`, `receipt-form.test.tsx`, `e2e/zz-phase44-receipts.spec.ts`.

Sửa: `src/lib/{api,raw-fetch,use-draft,draft-store}.ts`, `src/server/session-handlers.ts`, `src/components/{alerts/alert-list,documents/document-list,skus/sku-list}.tsx`, `src/components/shell/{nav.ts,user-actions.tsx}`, `tests/unit/shell.test.tsx` (chỉ thêm "Nhập kho" vào danh sách link), `e2e/support/backend.ts` (chỉ thêm hàm).

Tài liệu: `docs/43`, `docs/56`, `docs/57`, `PROJECT_PROGRESS.md`.

So với `docs/56`: không tạo `document-form`, `submit-bar` (chưa cần). Không có file ngoài danh sách.

## 3. Kết quả lúc bàn giao (môi trường của Claude: Ubuntu, Node 24.24.0)
| Kiểm tra | Kết quả |
|---|---|
| `npm run lint`, `typecheck`, `build` | PASS |
| Unit test | PASS **537/537** (505 cũ + 32 mới) |
| `zz-phase44-receipts.spec.ts` (11 test) với **backend giả lập** | PASS 11/11. Chỉ kiểm giao diện và cách viết spec, **không phải bằng chứng nghiệm thu** |
| E2E với Backend và PostgreSQL thật (115 test) | **NOT RUN** (không build được Backend: proxy chặn Maven) |
| Round-trip 18 chữ số (Q1) với Backend thật qua giao diện | **NOT RUN** |
| `Test-Web.ps1`, `Test-Full.ps1`, CI, Web CI | **NOT RUN** |

Q1 và Q2 **chưa được coi là hoàn tất** cho tới khi `Test-Web.ps1` PASS.

## 4. Tích hợp và nghiệm thu (PowerShell)
```powershell
cd D:\University\Project\Smart_Inventory
git status --short        # chỉ được có docs/56, PROJECT_PROGRESS.md từ gói kế hoạch, hoặc sạch
Expand-Archive -Path "$env:USERPROFILE\Downloads\phase44b.zip" -DestinationPath D:\University\Project\Smart_Inventory -Force
git status --short        # đối chiếu với mục 2
git add -A
git commit -m "feat(web): 4.4b nhap kho, chot ID va khoi phuc lan gui chua ro"
git status --short        # phải rỗng
powershell -ExecutionPolicy Bypass -File .\ops\Test-Web.ps1
```
Đạt khi: exit 0, FAIL 0, SKIP 0, `commitDirty = False`, đúng commit, 537 unit và 115 E2E. Baseline giữ 505/104 cho tới commit nghiệm thu. **Chưa push** trước khi có commit tài liệu + baseline (push một lần). Nếu FAIL: gửi `test-report.json` và log.

### Thử tay (tùy chọn)
1. Menu "Nhập kho": chọn SKU bằng bàn phím, `Ctrl+Enter` xem trước, ghi sổ.
2. Tắt Backend rồi ghi sổ: khung "Chưa rõ kết quả"; bật lại, tải lại trang, "Gửi lại đúng nội dung cũ": đúng 1 phiếu.
3. Đăng nhập STAFF: không có ô giá và thời điểm.

## 5. QĐ4: rà lưu giá trong `sessionStorage` (đã chốt ở mục 8)
**Hiện trạng (chưa phải bảo mật):**
- Thân đã gửi và nháp của lần chưa rõ **vẫn chứa giá** trong `sessionStorage` của tab. Người ngồi ở tab đó đọc được bằng DevTools, kể cả sau khi bị hạ xuống STAFF. Web chỉ không hiển thị và không cho gửi.
- Nháp chưa gửi chỉ bị bỏ giá khi mở lại form Nhập kho.
- Dữ liệu mất khi đóng tab hoặc đăng xuất.

**Đề xuất (cần duyệt vì sẽ xóa giá khỏi thân đã lưu):** khi phát hiện hạ quyền, thay thân có giá bằng bản đối soát không giá `{requestId, giờ gửi, dòng: SKU, đơn vị, số lượng, lô}`. Được: giá không còn trong trình duyệt, vẫn đối soát được. Mất: không gửi lại được nữa kể cả khi được khôi phục quyền.

**Giới hạn đối soát:** API chứng từ **không trả `requestId`**, giao diện không tìm theo mã này được. Quản lý đối chiếu theo người tạo, giờ và dòng hàng; muốn đối chiếu đúng mã phải tra cột `request_id` trong database.

## 6. Đối chiếu BA và Backend (báo cáo riêng, không sửa)
- BA mục 2: "Xem giá nhập" chỉ OWNER, MANAGER. BA **không nói** ai được **nhập** giá.
- Backend (`docs/04` D5): từ chối giá của STAFF trên lô **đã có** (`UNIT_COST_NOT_ALLOWED`), nhưng **nhận** giá của STAFF khi tạo lô mới.
- Không mâu thuẫn câu chữ BA, nhưng là khoảng trống: web ẩn ô giá (Q4) còn gọi API trực tiếp thì STAFF vẫn đặt được giá. Việc chặn gửi lại ở mục 5 cũng chỉ ở web; hạ quyền đúng giữa lúc đọc vai trò và lúc gửi vẫn lọt.
- Cần bạn quyết: giữ nguyên, hay giao một đợt Backend riêng để từ chối mọi `unitCost` của STAFF.

## 7. Giới hạn và rủi ro khác
- Đóng tab thì mất `requestId` (giữ quyết định dùng `sessionStorage`); đã test rời trang và tải lại, không khôi phục được sau khi đóng tab.
- ID phiếu 16 chữ số (≥ 10^15, vẫn an toàn): ghi được, nhưng trang chi tiết chưa mở được; form báo mã phiếu. Route không đổi trong đợt này.
- ID từ 2^53: trang không hiển thị dữ liệu; sau khi ghi thì coi là chưa rõ, gửi lại sẽ tiếp tục báo lỗi cho tới khi người dùng chủ động bỏ.
- Không gửi thời điểm mà gửi lại muộn và lần đầu chưa ghi: phiếu mang giờ gửi lại.
- Xem trước không phát hiện được xung đột lô.
- Ghi nhầm chưa đảo được trên web đến 4.5.

## 8. Bổ sung sau nghiệm thu lần 1 (18/12/2026)
Nghiệm thu lần 1 (chủ dự án): commit `1535a18`, `commitDirty = False`, `Test-Web` 668/668 PASS, báo cáo `20261218-154110-7147` (537 unit, 115 E2E). Ba quyết định chủ dự án chốt, **chưa có trong `1535a18`**, nay được triển khai:

1. **Gỡ giá khỏi `sessionStorage` khi hạ xuống STAFF.** Khi lần gửi còn chưa rõ: thân đã gửi mất `unitCost` (đánh dấu `redacted`), `intent.sentPayload` mất giá, ô giá và thời điểm trong nháp bị xóa. Giữ `requestId`, giờ gửi, SKU, đơn vị, số lượng, mã lô để đối soát. Từ đó **không gửi lại được** kể cả khi khôi phục quyền (giá đã mất). Test phát hiện giá còn nằm trong `sentPayload`, đã sửa.
2. **Chặn STAFF gửi `unitCost` ở Backend**: ghi nhận là hạng mục riêng, **chưa làm** (không sửa Backend ở đợt này). Xem mục 6.
3. **Chỉ OWNER/MANAGER được bỏ yêu cầu chưa rõ kết quả.** STAFF thấy lời nhắc báo quản lý, không có nút bỏ. Giới hạn: đây chỉ là ràng buộc ở giao diện; STAFF vẫn có thể đăng xuất (có cảnh báo) làm xóa nháp tab đó.

File thay đổi so với `1535a18` (trong `admin-web/`): `src/lib/{use-draft,draft-store,stock-write}.ts`, `src/components/stock-write/{receipt-form,unresolved-panel}.tsx`, `tests/unit/{receipt-form.test.tsx,stock-draft.test.ts}`, `e2e/zz-phase44-receipts.spec.ts`; tài liệu `docs/56`, `docs/57`, `PROJECT_PROGRESS.md`. Không đụng baseline, Backend, CI.

| Kiểm tra (môi trường Claude) | Kết quả |
|---|---|
| lint, typecheck, build | PASS |
| Unit | PASS **540/540** (+3 so với 537) |
| 11 E2E Nhập kho với backend giả lập | PASS (không phải bằng chứng nghiệm thu) |
| `Test-Web`, `Test-Full`, CI | **NOT RUN** |

Nghiệm thu lại: giải nén `phase44b-fix.zip`, commit, chạy `Test-Web.ps1`; kỳ vọng 540 unit và 115 E2E (E2E số 7 được viết lại theo quyết định 1 và 3). Baseline chốt sau đó: **540 / 115**, Backend 859.

## 9. Bằng chứng nghiệm thu chính thức (chủ dự án cung cấp, 18/12/2026)
| Mục | Kết quả |
|---|---|
| Commit triển khai | `88d3009`, working tree sạch, `commitDirty = False` |
| RunId / báo cáo | `20261218-161346-fdb9`, `ops/reports/20261218-161346-fdb9/test-report.json` |
| `Test-Web` | **671/671 PASS**, FAIL 0, SKIP 0, mã thoát 0 |
| Web-Env / Web-Static / Web-Baseline / Cleanup | 4/4, 4/4, 2/2, 2/2 |
| Web-E2E | 118/118 mục (115 test case, Backend và PostgreSQL thật) |
| Web-Unit | 541 mục suy ra từ tổng 671 (540 test case); dòng Web-Unit không có trong đoạn chủ dự án dán |
| `Test-Full` | Không chạy ở đợt này |
| `CI`, `Web CI` | **NO RUN** cho `88d3009` lúc lập hồ sơ (cải tiến C) |

Lần `1535a18` (668/668, `20261218-154110-7147`) là nghiệm thu lần 1, chỉ lưu làm lịch sử vì ba quyết định bổ sung chưa có trong commit đó.

**Q1:** E2E "18 chữ số qua giao diện" PASS với Backend và PostgreSQL thật: request, xem trước, chứng từ, lô, sổ cái đúng từng chữ số cho số lượng `123456789012,123456` và giá 12 + 6 chữ số.
**Q2:** đã chốt trong `apiFetch`, `fetchJsonText`, `sendBody`, đăng nhập BFF và tham số URL, có test quét mã nguồn; vẫn tính riêng cho các đợt 4.4c-e khi thêm đường đọc mới.
**Còn mở:** Backend từ chối `unitCost` của STAFF; trang chi tiết chưa mở được phiếu có ID 16 chữ số.
