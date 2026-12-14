# Smart Inventory — 35. Đợt 4.2a: tra cứu Tồn kho

Trạng thái: **ĐÃ BÀN GIAO, CHỜ NGHIỆM THU** (dựng trên commit `21cdf0a`).

## 1. Đã làm
- `/inventory`: tab **Theo SKU** (tìm mã/tên, nhóm hàng, trạng thái SKU, chỉ dưới tối thiểu, gồm SKU hết tồn) và tab **Theo lô** toàn kho (trạng thái hạn, khoảng hạn, gồm lô đã hết hàng).
- `/inventory/{skuId}`: thông tin SKU, số tổng do Backend tính, lô theo FEFO, sổ cái (lọc loại phiếu, khoảng ngày).
- Bộ lọc và trang nằm trên URL; nút **Làm mới**; dòng bảng dùng được bằng ↑ ↓ Enter; phím `/` nhảy vào ô tìm.
- STAFF không có cột giá nhập. Backend đã trả `unitCost: null`; test E2E kiểm nội dung response, không chỉ giao diện.
- Chỉ đọc. Không sửa Backend, database, migration, API contract, proxy, dependency, script `ops`, workflow.

Số lượng hiển thị theo đơn vị gốc, không tự quy đổi. Giá nhập là giá trên một đơn vị gốc.

## 2. File
| Loại | File (trong `admin-web/`) |
|---|---|
| Mới | `src/app/(app)/inventory/page.tsx`, `src/app/(app)/inventory/[skuId]/page.tsx`, `src/components/inventory/*` (6 file), `src/lib/inventory.ts`, `tests/unit/inventory.test.tsx`, `e2e/inventory.spec.ts` |
| Sửa | `src/components/data/filter-bar.tsx`, `src/components/shell/nav.ts`, `src/components/shell/sidebar-nav.tsx`, `tests/unit/shell.test.tsx`, `e2e/support/backend.ts` |

Ngoài `admin-web/`: `docs/30_admin_web_plan.md`, `docs/35_batch_4_2a_guide.md`, `PROJECT_PROGRESS.md`.

Thay đổi ở phần 4.1: `SearchInput` thêm tùy chọn `shortcut`; thêm `FilterCheckbox`, `DateFilter`; menu đánh dấu cả trang con. `shell.test.tsx` đổi một kỳ vọng vì "Tồn kho" đã mở; không bỏ test nào.

## 3. Áp dụng trên Windows (PowerShell)
Dừng `npm run dev`. Đặt ZIP ở thư mục dự án:

```powershell
cd D:\University\Project\Smart_Inventory
git status --short          # nen sach (ngoai file ZIP)
git log -1 --oneline        # mong doi 21cdf0a
tar -xf .\smart-inventory-4.2a.zip
Test-Path -LiteralPath '.\admin-web\src\app\(app)\inventory\[skuId]\page.tsx'   # True
```

Dùng `tar` (có sẵn trong Windows 10/11) vì đường dẫn có `[skuId]`, ký tự mà một số lệnh PowerShell hiểu là ký tự đại diện.

## 4. Kiểm thử
Cần Docker Desktop, Java 21, Node.js 24.24.0.

```powershell
cd D:\University\Project\Smart_Inventory
powershell -ExecutionPolicy Bypass -File .\ops\Test-Full.ps1
```

Mong đợi (chưa chạy trên Windows): Backend 859/859; web 131 unit test, 25 test đầu-cuối; phần Admin Web 170 mục; FAIL 0, SKIP 0.

Test tạo dữ liệu trong database dùng một lần, không đụng `smartinv_dev`.

Xem thử với dữ liệu dev: chạy Backend (`ops\Start-Backend.ps1`), rồi `cd admin-web; npm run dev`, mở `http://localhost:3000/inventory`.

## 5. Đã kiểm ở môi trường của trợ lý (Linux, Node 24.24.0)
| Bước | Kết quả |
|---|---|
| Baseline `21cdf0a`: lint, typecheck, 116 unit test, build | PASS |
| Sau 4.2a: `npm ci`, lint, typecheck, 131 unit test, build (trên clone sạch giải nén từ ZIP) | PASS |
| `inventory.spec.ts` (6) và `roles.spec.ts` (4) với **Backend giả lập**, Google Chrome | PASS. Chỉ chứng minh giao diện và selector |
| 25 test đầu-cuối với **Backend thật** | NOT RUN (không tải được Gradle/Maven) |
| 15 test đầu-cuối còn lại của 4.1d | NOT RUN |
| `Test-Full.ps1`, Windows, GitHub Actions | NOT RUN |

## 6. Giới hạn
- Tab Theo lô không tìm được theo mã/tên SKU hay nhóm: `/api/inventory/lots` không có tham số này. Muốn xem lô của một SKU thì mở chi tiết SKU.
- Không sắp xếp theo cột. Nhóm hàng phải gõ đúng tên.
- Sổ cái không có cột tồn sau biến động và ghi chú phiếu (API không trả). Số chứng từ chưa là liên kết (4.2b).
- `/api/inventory/stock` không lọc theo `skuId`: trang chi tiết tìm theo mã rồi đối chiếu ID.
- Ô chọn ngày hiển thị theo ngôn ngữ trình duyệt (trình duyệt tiếng Anh sẽ là mm/dd/yyyy). Ngày trong bảng luôn là dd/MM/yyyy.
- Trạng thái "Hết hạn" chỉ kiểm bằng unit test: API không cho nhập lô đã hết hạn.

## 7. Vấn đề phát hiện ở 4.1c (chưa sửa, chờ duyệt)
Ô tìm kiếm mất dấu cách cuối khi ngừng gõ hơn 300 ms: gõ "sữa ", đợi, gõ "tươi" sẽ thành "sữatươi". Đã tái hiện bằng test. Đề xuất: chỉ ghi đè nội dung ô khi giá trị trên URL khác phần đã gõ (sau khi cắt khoảng trắng). Bản vá kèm một test được gửi riêng (`fix-search-space.patch`), không nằm trong ZIP:

```powershell
cd D:\University\Project\Smart_Inventory
git apply .\fix-search-space.patch
```

Áp sau ZIP. Nếu áp, số unit test là 132 và số mục Admin Web là 171.

## 8. Tiêu chí nghiệm thu
- [ ] `Test-Full.ps1` PASS trên Windows; `CI` và `Web CI` xanh sau khi push.
- [ ] OWNER/MANAGER: xem được danh sách SKU, tab Theo lô, chi tiết SKU, lô FEFO, sổ cái; thấy giá nhập.
- [ ] STAFF: không thấy cột giá nhập; response trong DevTools có `unitCost: null`.
- [ ] Lọc, chuyển trang, tải lại và Back giữ đúng trạng thái.
- [ ] Số tồn khớp dữ liệu thật; SKU hết tồn chỉ hiện khi chọn.
- [ ] Tablet dọc và bàn phím dùng được.

## 9. Commit đề xuất
```powershell
git add -A -- admin-web docs PROJECT_PROGRESS.md
git commit -m "feat(admin-web): 4.2a read-only inventory screens"
git push
```
