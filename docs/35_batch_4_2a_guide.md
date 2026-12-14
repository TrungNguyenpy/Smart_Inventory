# Smart Inventory — 35. Đợt 4.2a: tra cứu Tồn kho

Trạng thái: **COMPLETED** (chủ dự án nghiệm thu 14/12/2026). Commit `09b8bfc` (màn hình ở `69f28aa`, cộng baseline test, sửa ô tìm kiếm, tài liệu). `Test-Full.ps1` và GitHub Actions: `docs/36` mục 7. Mục 3-5 bên dưới là ghi chép lúc bàn giao.

## 1. Đã làm
- `/inventory`: tab **Theo SKU** (tìm mã/tên, nhóm hàng, trạng thái SKU, chỉ dưới tối thiểu, gồm SKU hết tồn) và tab **Theo lô** toàn kho (trạng thái hạn, khoảng hạn, gồm lô đã hết hàng).
- `/inventory/{skuId}`: thông tin SKU, số tổng do Backend tính, lô theo FEFO, sổ cái (lọc loại phiếu, khoảng ngày).
- Bộ lọc và trang nằm trên URL; nút **Làm mới**; dòng bảng dùng được bằng ↑ ↓ Enter; phím `/` nhảy vào ô tìm.
- STAFF không có cột giá nhập. Test E2E kiểm `unitCost` là `null` trong response.
- Chỉ đọc. Không sửa Backend, database, migration, API contract, proxy, dependency, workflow.
- Sửa lỗi 4.1c (duyệt 14/12/2026): ô tìm kiếm không còn mất dấu cách khi ngừng gõ; có test hồi quy trong `tests/unit/data.test.tsx`.
- `ops/Test-Web.ps1` kiểm baseline số test (`docs/36` mục 4).

Số lượng hiển thị theo đơn vị gốc, không tự quy đổi. Giá nhập là giá trên một đơn vị gốc.

## 2. File của gói bổ sung
| Loại | File |
|---|---|
| Mới | `ops/web-test-baseline.json`, `ops/tests/WebBaseline.ps1`, `ops/tests/WebBaseline.SelfTest.ps1`, `docs/36_testing_process.md` |
| Sửa | `ops/Test-Web.ps1`, `admin-web/src/components/data/filter-bar.tsx`, `admin-web/tests/unit/data.test.tsx`, `docs/30_admin_web_plan.md`, `docs/35_batch_4_2a_guide.md`, `PROJECT_PROGRESS.md` |

`Test-All.ps1`, `Test-Full.ps1`, workflow và baseline Backend (622 test Gradle, 859 mục) không đổi.

## 3. Áp dụng trên Windows (PowerShell)
Dừng `npm run dev`. Đặt ZIP ở thư mục dự án:

```powershell
cd D:\University\Project\Smart_Inventory
git status --short          # nen sach (ngoai file ZIP)
git log -1 --oneline        # mong doi 69f28aa
tar -xf .\smart-inventory-4.2a-update.zip
git status --short          # 4 file moi, 6 file sua
```

Không áp thêm `fix-search-space.patch`: bản sửa đã nằm trong ZIP.

## 4. Nghiệm thu
4.2a dùng `Test-Full.ps1` một lần (`docs/36` mục 7). Cần Docker Desktop, Java 21, Node.js 24.24.0.

```powershell
# 1. Tu kiem co che baseline (vai giay)
powershell -ExecutionPolicy Bypass -File .\ops\tests\WebBaseline.SelfTest.ps1

# 2. Commit tren may de bao cao khop voi commit
git add -A -- admin-web ops docs PROJECT_PROGRESS.md
git commit -m "test(web): enforce web test baseline; fix search input spacing; 4.2a test process"
git status --short
git rev-parse --short HEAD

# 3. Nghiem thu
powershell -ExecutionPolicy Bypass -File .\ops\Test-Full.ps1
```

`git status` không được liệt kê file ZIP hay báo cáo trong commit. Mong đợi (chưa chạy trên Windows): Backend 859/859; Admin Web 173 mục (132 unit, 25 E2E, 16 hạ tầng); FAIL 0, SKIP 0.

Kiểm riêng bản sửa đọc `.env.local` bằng UTF-8 của 4.1: `Test-Full.ps1` **không** chạy phần này. Dùng đoạn lệnh ở `docs/34` mục 9 (phải in `True`).

PASS thì push, rồi xem `CI` và `Web CI` trên commit đó:

```powershell
git push
```

FAIL thì gửi lại thư mục báo cáo hoặc nguyên văn lỗi; chưa push.

## 5. Đã kiểm ở môi trường của trợ lý (Linux, Node 24.24.0)
| Bước | Kết quả |
|---|---|
| lint, typecheck, 132 unit test, build | PASS |
| 10 test E2E (`inventory.spec.ts`, `roles.spec.ts`) với **Backend giả lập** | PASS. Chỉ chứng minh giao diện và selector |
| Bỏ riêng `inventory.test.tsx`: Vitest vẫn PASS với 118 test case (thấp hơn baseline 132) | Đã xác nhận lỗ hổng mà baseline chặn |
| `WebBaseline.SelfTest.ps1`, `Test-Web.ps1` sau khi sửa, `Test-Full.ps1` | **NOT RUN**, kể cả kiểm cú pháp (không có PowerShell) |
| 25 test E2E với Backend thật, Windows PowerShell 5.1, GitHub Actions cho gói này | NOT RUN |

## 6. Giới hạn
- Tab Theo lô không tìm được theo mã/tên SKU hay nhóm: `/api/inventory/lots` không có tham số này.
- Không sắp xếp theo cột. Nhóm hàng phải gõ đúng tên.
- Sổ cái không có cột tồn sau biến động và ghi chú phiếu. Số chứng từ chưa là liên kết (4.2b).
- `/api/inventory/stock` không lọc theo `skuId`: trang chi tiết tìm theo mã rồi đối chiếu ID.
- Ô chọn ngày hiển thị theo ngôn ngữ trình duyệt. Ngày trong bảng luôn là dd/MM/yyyy.
- Trạng thái "Hết hạn" chỉ kiểm bằng unit test: API không cho nhập lô đã hết hạn.

## 7. Kết quả nghiệm thu (14/12/2026)
- [x] `Test-Full.ps1` PASS trên Windows: commit `09b8bfc`, `full-20261214-225039`.
- [x] `CI` và `Web CI` xanh trên đúng commit đó.
- [x] Kiểm UTF-8 in `True`.

Chủ dự án kiểm trực tiếp trên `smartinv_dev` và xác nhận đúng: danh sách theo SKU; `DEMO-SUA` tồn 12.500 ml; số lượng hai lô và thứ tự FEFO; cận hạn và dưới tối thiểu; chi tiết SKU và sổ cái; bộ lọc SKU hết tồn; giữ dấu cách khi tìm; phân quyền hiển thị giá nhập.

Chủ dự án không nêu riêng kết quả thử tay trên tablet dọc và bàn phím.

`smartinv_dev` hiện có dữ liệu mẫu tạo qua API: SKU `DEMO-SUA`, `DEMO-RONG` (sổ cái không xóa được).
