# Smart Inventory — 38. Đợt 4.2b: tra cứu Chứng từ

Trạng thái: **COMPLETED** (chủ dự án nghiệm thu 15/12/2026). Nghiệm thu ở commit `aac9965`: `Test-Web.ps1` PASS 204/204, `CI` #40 và `Web CI` #12 xanh. Mục 3-5 là ghi chép lúc bàn giao.

## 1. Đã làm
- `/documents`: lọc loại, trạng thái, khoảng ngày; lọc SKU, lô, người tạo khi đi từ liên kết; bộ lọc và trang trên URL.
- `/documents/{id}`: đầu phiếu, quyết định duyệt/hủy, phiếu liên quan, cảnh báo cận hạn tại thời điểm nhập, dòng hàng, biến động tồn.
- Phiếu đảo chưa ghi sổ: cảnh báo rõ; dòng của phiếu gốc nằm ở mục tham chiếu riêng. Phiếu đảo đã ghi sổ: chỉ biến động.
- Kiểm kê: phần tổng hợp và biến động điều chỉnh.
- Liên kết: sổ cái → chứng từ; chi tiết SKU → chứng từ của SKU; dòng hàng → SKU và chứng từ của lô; biến động → sổ cái của SKU.
- `DRAFT` hiện là "Chờ duyệt" (đảo), "Đang kiểm" (kiểm kê); giá trị gửi API giữ nguyên.
- Chỉ đọc, không tính tổng tiền. Không sửa Backend, database, migration, API contract, proxy, dependency, workflow.

## 2. File
| Loại | File |
|---|---|
| Mới | `admin-web/src/lib/documents.ts`; `src/components/documents/{document-list,document-detail,document-tables}.tsx`; `src/app/(app)/documents/page.tsx`; `src/app/(app)/documents/[documentId]/page.tsx`; `tests/unit/documents.test.tsx`; `e2e/documents.spec.ts`; `docs/38_batch_4_2b_guide.md` |
| Sửa | `src/components/inventory/{movement-list,parts,sku-detail}.tsx`; `src/components/shell/nav.ts`; `tests/unit/{inventory,shell}.test.tsx`; `e2e/support/backend.ts`; `ops/web-test-baseline.json`; `docs/{30_admin_web_plan,36_testing_process,37_batch_4_2b_plan}.md`; `PROJECT_PROGRESS.md` |

Hai test cũ được sửa vì hành vi đổi, không bị nới: sổ cái nay phải có liên kết `/documents/41` (trước kiểm không có liên kết); menu nay có thêm "Chứng từ". Component `Facts` chuyển từ `sku-detail.tsx` sang `parts.tsx` để dùng chung.

## 3. Áp dụng (PowerShell)
Dừng `npm run dev`. Đặt ZIP ở thư mục dự án:

```powershell
cd D:\University\Project\Smart_Inventory
git log -1 --oneline        # mong doi 5cb8f57
git status --short          # nen sach
tar -xf .\smart-inventory-4.2b.zip
git diff 09b8bfc -- ops     # chi hai so tang: 132->152, 25->36
```

Không có dependency hay migration mới.

## 4. Nghiệm thu
Đủ điều kiện dùng `Test-Web.ps1` (`docs/36` mục 2 và 3): so với `09b8bfc`, trong `backend`, `ops`, `.github`, `.gitattributes`, `docs/28` chỉ có số baseline tăng.

```powershell
git add -A -- admin-web ops docs PROJECT_PROGRESS.md
git commit -m "feat(admin-web): 4.2b read-only documents screens"
git rev-parse --short HEAD
powershell -ExecutionPolicy Bypass -File .\ops\Test-Web.ps1
```

Cần Docker Desktop, Node.js 24.24.0 và jar Backend của lượt `Test-Full` gần nhất. Mong đợi (chưa chạy): 204 mục (152 unit, 36 E2E, 16 hạ tầng), FAIL 0, SKIP 0. PASS thì `git push`, rồi xem `CI` và `Web CI` trên commit đó. FAIL thì gửi thư mục báo cáo, chưa push.

## 5. Kết quả ở môi trường của trợ lý (Linux, Node 24.24.0)
| Bước | Kết quả |
|---|---|
| lint, typecheck, build | PASS |
| Unit test | 152 test, PASS 152 |
| E2E `documents` (11), `inventory` (6), `roles` (4) với **Backend giả lập** | 21 PASS. Chỉ chứng minh giao diện, selector và luồng test |
| E2E `auth`, `session`, `security` (15) | NOT RUN |
| 36 E2E với Backend thật, `Test-Web.ps1`, Windows PowerShell, GitHub Actions | NOT RUN |

Phần dễ lệch nhất với Backend thật là dữ liệu mẫu `seedDocuments` (đảo, hủy, kiểm kê): mới chỉ đối chiếu bằng cách đọc mã Backend.

## 6. Giới hạn
- Lọc theo SKU hoặc lô không gồm phiếu kiểm kê và phiếu đảo.
- Phiếu gốc không liên kết tới yêu cầu đảo đã hủy: API chỉ trả yêu cầu đang chờ và phiếu đảo đã ghi sổ. Chiều từ yêu cầu đã hủy về phiếu gốc vẫn có.
- Chip lọc lô hiện ID (`#12`): không có API tra lô theo ID. Chip người tạo hiện ID khi kết quả rỗng.
- Đơn đã đặt chưa là liên kết (4.6). Không có bảng đếm kiểm kê (4.5).

## 7. Tiêu chí nghiệm thu
- [ ] `Test-Web.ps1` PASS; `CI`, `Web CI` xanh trên cùng commit.
- [ ] Danh sách lọc đúng; tải lại và Back giữ trạng thái.
- [ ] Phiếu nhập, xuất, hủy khớp dữ liệu; số lượng và quy đổi đúng.
- [ ] Phiếu đảo chưa ghi sổ không gây hiểu nhầm; liên kết phiếu gốc ↔ phiếu đảo đúng.
- [ ] Phiếu kiểm kê hiện đúng tóm tắt và biến động.
- [ ] Đi qua lại được giữa chứng từ, SKU và sổ cái.
- [ ] STAFF không thấy giá nhập; response có `unitCost: null`.
- [ ] Không có nút ghi dữ liệu nào.

Xem thử trên `smartinv_dev`: dữ liệu mẫu hiện có phiếu nhập và xuất của `DEMO-SUA`. Phiếu đảo và kiểm kê đã được E2E phủ trên database dùng một lần, không cần tạo trên `smartinv_dev`.
