# Smart Inventory — 37. Kế hoạch đợt 4.2b: Chứng từ (chỉ đọc)

Trạng thái: **ĐÃ DUYỆT** (14/12/2026, gồm Q1-Q7 theo đề xuất) và đã triển khai; bàn giao ở `docs/38`. Lập trên commit `09b8bfc`.

## 1. Phạm vi
- `/documents`: danh sách phiếu. `/documents/{id}`: chi tiết phiếu.
- Liên kết từ sổ cái (cột Chứng từ) và từ chi tiết SKU.
- **Không làm:** tạo, sửa, hủy phiếu nháp (4.5); yêu cầu và duyệt đảo, nghiệp vụ kiểm kê (4.5); in, xuất file; trang sổ cái toàn kho.
- Không sửa Backend, database, migration, API contract, proxy, dependency, workflow.

## 2. Dữ liệu từ API (đã đối chiếu mã Backend)
| API | Dùng cho | Ghi chú |
|---|---|---|
| `GET /api/documents` | Danh sách | Lọc `type, status, from, to, skuId, lotId, createdBy`; phân trang; cố định mới nhất trước; không có giá nhập |
| `GET /api/documents/{id}` | Chi tiết | `lines`, `movements`, `warnings`, `reversal`, `decision`; STAFF nhận `unitCost: null` |
| `GET /api/skus/{id}` | Mã, tên SKU cho phiếu không có dòng hàng | `movements` chỉ có `skuId` |
| `GET /api/stocktakes/{id}` | Tóm tắt phiếu kiểm kê | Chỉ đọc phần `summary` |

Ba điểm ảnh hưởng thiết kế:
1. Phiếu **kiểm kê** và **đảo** không có dòng hàng (`document_lines`): `lines` rỗng, `lineCount` = 0.
2. Vì vậy lọc theo SKU hoặc lô **không trả về** phiếu kiểm kê và phiếu đảo.
3. Phiếu `DRAFT` (yêu cầu đảo, đợt kiểm kê) chưa có `movements`.

## 3. Màn hình
### 3.1 Danh sách
- Cột: Số phiếu (`#id`), Loại, Trạng thái, Thời điểm, Người tạo, Số dòng ("—" với kiểm kê, đảo), Lý do (cắt ngắn).
- Lọc: loại, trạng thái, từ ngày, đến ngày; chip SKU / lô / người tạo khi đến từ liên kết, bấm để bỏ. Bộ lọc và trang trên URL.
- Bấm tên người tạo để lọc (đã duyệt cho 4.2). Dòng bảng dùng được bằng ↑ ↓ Enter; nút **Làm mới**.
- Khi lọc theo SKU/lô hiện ghi chú: không gồm phiếu kiểm kê và phiếu đảo.

### 3.2 Chi tiết
- Đầu phiếu: loại, trạng thái, thời điểm nghiệp vụ, thời điểm tạo, người tạo, người ghi sổ, lý do/ghi chú, kho; quyết định (ai, lúc nào, lý do).
- Liên kết hai chiều phiếu gốc ↔ phiếu đảo; nhãn "Đang chờ duyệt đảo" khi có yêu cầu `DRAFT`.
- Bảng dòng hàng: SKU (liên kết), lô, hạn, số lượng nhập + đơn vị, hệ số, số lượng quy đổi + đơn vị gốc; giá nhập (chỉ OWNER, MANAGER); lý do chọn khác FEFO; "Đơn đặt #n" (chữ, chưa là liên kết).
- Bảng biến động: SKU, lô, thay đổi (+/−), thời điểm. Phân trang tại trình duyệt, 20 dòng; chỉ tải mã/tên SKU cho trang đang xem.
- Cảnh báo cận hạn (phiếu nhập, tồn đầu) ghi rõ là **tại thời điểm nhập**, không phải hôm nay.
- Phiếu không tồn tại: "Không tìm thấy trang".

| Loại phiếu | Phần hiển thị |
|---|---|
| Tồn đầu, Nhập, Xuất, Hủy | Đầu phiếu, dòng hàng, biến động |
| Đảo đã ghi sổ | Đầu phiếu, liên kết phiếu gốc, biến động |
| Đảo đang chờ / đã hủy | Đầu phiếu, liên kết phiếu gốc, dòng hàng của phiếu gốc (ghi rõ) |
| Kiểm kê | Đầu phiếu, tóm tắt (tổng dòng, đã đếm, chưa đếm, lệch), biến động điều chỉnh nếu đã duyệt |

## 4. Câu cần bạn chốt (kèm mặc định đề xuất)
| # | Câu hỏi | Đề xuất |
|---|---|---|
| Q1 | Phiếu kiểm kê trong 4.2b hiện tới đâu? | Tóm tắt và biến động; bảng đếm từng dòng để 4.5 |
| Q2 | Phiếu đảo chưa ghi sổ không có dòng hàng | Hiện dòng của phiếu gốc, ghi rõ "Nội dung phiếu gốc" |
| Q3 | Mặc định danh sách | Mọi loại, mọi trạng thái (gồm đã hủy) |
| Q4 | Bộ lọc loại và trạng thái | Chọn một giá trị, giống 4.2a (API cho nhiều giá trị) |
| Q5 | Tên trạng thái `DRAFT` | "Chờ duyệt" với đảo; "Đang kiểm" với kiểm kê |
| Q6 | Tổng tiền phiếu nhập | Không hiện (API không trả; không tự tính ở trình duyệt) |
| Q7 | `web-test-baseline.json` nằm trong `ops/`, nên theo `docs/36` mục 3 mỗi lần tăng baseline lại buộc chạy `Test-Full.ps1` | Ngoại lệ: chỉ **tăng số** trong file này thì không tính là thay đổi `ops/`; sửa `docs/36` mục 3 |

## 5. Triển khai (một đợt bàn giao)
1. `lib/documents.ts`: kiểu dữ liệu, nhãn, hàm thuần + unit test.
2. Danh sách + bộ lọc URL.
3. Chi tiết: đầu phiếu, dòng hàng, biến động theo từng loại.
4. Bật mục "Chứng từ" trên menu; liên kết từ sổ cái và chi tiết SKU.
5. E2E, tài liệu, baseline.

Dự kiến file mới: `app/(app)/documents/page.tsx`, `app/(app)/documents/[id]/page.tsx`, `components/documents/*`, `lib/documents.ts`, `tests/unit/documents.test.tsx`, `e2e/documents.spec.ts`. Sửa: `shell/nav.ts`, `inventory/movement-list.tsx`, `inventory/sku-detail.tsx`, `e2e/support/backend.ts`, test liên quan menu.

## 6. Kiểm thử (theo `docs/36`)
- Unit: nhãn và quy tắc hiển thị theo loại/trạng thái; bộ lọc URL; STAFF không có cột giá; phiếu không dòng hàng; lỗi và trạng thái rỗng.
- E2E với Backend thật: danh sách, lọc, Back; chi tiết nhập và xuất; liên kết từ sổ cái; đảo (MANAGER yêu cầu, OWNER duyệt); kiểm kê (STAFF đếm, OWNER duyệt); STAFF nhận `unitCost: null` trong response.
- Baseline hiện 132 unit, 25 E2E. Tăng theo số test thực tế khi bàn giao, ghi vào `docs/36` mục 4.
- Đợt này dự kiến chỉ đổi `admin-web/`, tài liệu và số trong `ops/web-test-baseline.json`. Nếu Q7 được duyệt: nghiệm thu bằng `Test-Web.ps1` trên Windows cùng `CI`, `Web CI` xanh trên đúng commit. Nếu không: `Test-Full.ps1`. Mốc so sánh `09b8bfc`.

## 7. Tiêu chí nghiệm thu
- [ ] Script nghiệm thu PASS (theo Q7); `CI`, `Web CI` xanh trên cùng commit.
- [ ] Danh sách lọc đúng, giữ trạng thái khi tải lại và Back.
- [ ] Chi tiết từng loại phiếu khớp dữ liệu; liên kết phiếu gốc ↔ phiếu đảo đúng.
- [ ] STAFF không thấy giá nhập trên giao diện và trong response.
- [ ] Không có nút ghi dữ liệu nào.
