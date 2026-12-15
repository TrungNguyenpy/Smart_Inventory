# Smart Inventory — 39. Kế hoạch đợt 4.2c: Cảnh báo và Tổng quan (chỉ đọc)

Trạng thái: **ĐÃ DUYỆT** (chủ dự án 15/12/2026, Q1-Q7 theo đề xuất, kèm bổ sung ở `docs/40` mục 1). Đã triển khai: xem `docs/40`. Lập ngày 15/12/2026 trên commit `285e648` (HEAD của main, gồm "docs: accept 4.2b"; `aac9965` là commit code 4.2b trước đó).

## 1. Phạm vi
- `/alerts`: danh sách cảnh báo, lọc theo loại, nhóm hàng, SKU.
- Trang **Tổng quan** (`/`): số cảnh báo theo từng loại, bấm mở `/alerts` đã lọc.
- Bật mục "Cảnh báo" trên menu; liên kết từ chi tiết SKU sang cảnh báo của SKU.
- **Không làm:** trang Gợi ý nhập và công thức chi tiết (4.6); tạo phiếu; đơn đã đặt; biểu đồ; tự tính số liệu ở trình duyệt.
- Không sửa Backend, database, migration, API contract, proxy, dependency, workflow. `GET /api/alerts` đã nằm trong allowlist.

## 2. API (đã đối chiếu `AlertService.kt`)
`GET /api/alerts?type&skuId&category&page&size`, mọi vai trò, không có giá nhập. Không có endpoint tổng hợp số lượng.

| Loại | Ý nghĩa | Một dòng là | Ai thấy |
|---|---|---|---|
| `OUT_OF_STOCK` | Hết hàng | SKU | Tất cả |
| `EXPIRED` | Lô hết hạn còn tồn | Lô | Tất cả |
| `LOW_STOCK` | Dưới tối thiểu (còn hàng) | SKU | Tất cả |
| `NEAR_EXPIRY` | Lô cận hạn | Lô | Tất cả |
| `EXPIRY_RISK` | Lô dự kiến không dùng kịp (`wasteRiskQty`) | Lô | Tất cả |
| `REORDER` | Cần đặt hàng | SKU | Chỉ OWNER, MANAGER |

Điểm ảnh hưởng thiết kế:
1. **Đếm theo loại:** gọi `type=X&size=1` rồi đọc `totalItems` (5 lời gọi cho STAFF, 6 cho OWNER/MANAGER). Đã kiểm mã: `totalItems` đúng cho cả loại tính bằng engine.
2. `EXPIRY_RISK` và `REORDER` chạy engine gợi ý nhập trên toàn bộ SKU nên chậm hơn bốn loại còn lại. Mỗi ô đếm tải độc lập, ô nào xong trước hiện trước.
3. STAFF gọi `type=REORDER` nhận trang rỗng chứ không báo lỗi, nên web phải tự chặn để không hiện "0 cảnh báo" gây hiểu nhầm.
4. `EXPIRED`, `NEAR_EXPIRY` gồm cả lô của SKU đã ngừng dùng.
5. Sắp xếp cố định theo loại rồi theo hạn. Lọc nhóm hàng không phân biệt hoa thường, khớp chính xác tên.

## 3. Màn hình
### 3.1 Tổng quan
- Giữ dòng chào hiện có. Bên dưới là bảng gọn (không dùng thẻ lớn): Loại cảnh báo, Số lượng (kèm đơn vị đếm: "SKU" hoặc "lô"), Mô tả ngắn. Cả dòng bấm được, mở `/alerts?type=X`.
- STAFF không có dòng Cần đặt hàng, và không gọi API loại này.
- Mỗi dòng có trạng thái đang tải và lỗi riêng (có nút thử lại). Nút **Làm mới**. Không tự làm mới nền. Ghi giờ tải gần nhất.
- Số 0 hiện là "0", dòng vẫn bấm được.

### 3.2 `/alerts`
- Lọc: loại (một giá trị), nhóm hàng (gõ đúng tên); chip SKU khi đến từ liên kết, bấm để bỏ. Bộ lọc và trang trên URL; Làm mới; dòng dùng được bằng ↑ ↓ Enter.
- Cột: Loại (nhãn màu), Mã SKU (liên kết `/inventory/{id}`), Tên, Lô (mã lô), Hạn dùng, Còn (số ngày), Số lượng của lô, Khả dụng của SKU, Tối thiểu, SL có nguy cơ hết hạn (chỉ `EXPIRY_RISK`; tên cột đã đổi theo yêu cầu 15/12/2026). Ô không áp dụng hiện "—". SKU ngừng dùng có nhãn "Ngừng dùng".
- Bấm dòng mở chi tiết SKU (cảnh báo thuộc về SKU/lô).
- Mỗi loại có một câu giải thích số liệu, hiện khi lọc loại đó:
  - `EXPIRY_RISK`: "Lượng ước tính không dùng kịp trước hạn, theo mức tiêu thụ. Chỉ là ước tính."
  - `REORDER`: "Tồn dự kiến chạm điểm đặt hàng. Công thức chi tiết ở đợt Gợi ý nhập (4.6)."
  Web không tự tính hay diễn giải lại số của Backend.
- Số "Còn" âm hiện là "Quá hạn n ngày" (dùng hàm định dạng sẵn có).

## 4. Câu cần bạn chốt (kèm mặc định đề xuất)
| # | Câu hỏi | Đề xuất |
|---|---|---|
| Q1 | Dạng Tổng quan | Bảng gọn như 3.1, không thẻ lớn |
| Q2 | Đơn vị đếm | Ghi rõ "SKU" hay "lô" theo từng loại (bảng mục 2) |
| Q3 | Bộ lọc loại | Chọn một giá trị, mặc định tất cả (như 4.2a, 4.2b) |
| Q4 | STAFF mở `/alerts?type=REORDER` | Hiện thông báo "Loại này chỉ dành cho Chủ kho và Quản lý", không gọi API |
| Q5 | Có hiện thêm số liệu khác ở Tổng quan (tổng tồn, số chứng từ)? | Không, chỉ số cảnh báo theo quyết định đã duyệt |
| Q6 | Làm mới | Chỉ nút Làm mới, không tự làm mới nền (khớp quyết định "không realtime") |
| Q7 | Nghiệm thu 4.2c | Dùng `Test-Full.ps1` một lần (cuối 4.2, theo `docs/36` mục 1 và yêu cầu 14/12), kèm `CI`, `Web CI` xanh trên đúng commit |

## 5. Triển khai (một đợt bàn giao)
1. `lib/alerts.ts`: kiểu, nhãn, đơn vị đếm, quy tắc theo vai trò (hàm thuần) + unit test.
2. Danh sách `/alerts` + bộ lọc URL.
3. Tổng quan: các dòng đếm.
4. Bật menu "Cảnh báo", liên kết từ chi tiết SKU.
5. Unit, E2E, tài liệu (`docs/40`), baseline, `PROJECT_PROGRESS.md`.

Dự kiến file mới: `app/(app)/alerts/page.tsx`, `components/alerts/alert-list.tsx`, `lib/alerts.ts`, `tests/unit/alerts.test.tsx`, `e2e/alerts.spec.ts`. Sửa: `shell/overview.tsx`, `shell/nav.ts`, `inventory/sku-detail.tsx`, `e2e/support/backend.ts`, `tests/unit/shell.test.tsx`, `ops/web-test-baseline.json` (chỉ tăng số).

## 6. Kiểm thử
- Unit: nhãn và đơn vị đếm; STAFF không có `REORDER` và không gọi API loại đó; bộ lọc URL; số 0; lỗi từng dòng đếm không làm hỏng dòng khác; trạng thái loading, rỗng, lỗi; `wasteRiskQty` chỉ ở `EXPIRY_RISK`; SKU ngừng dùng.
- E2E với Backend thật (database dùng một lần): tồn kho thấp và hết hàng, cận hạn; số trên Tổng quan khớp `totalItems` của danh sách; bấm dòng mở danh sách đã lọc; STAFF không thấy `REORDER` và proxy trả trang rỗng; Back giữ bộ lọc.
- Baseline hiện 152 unit, 36 E2E; tăng theo số test thực tế.

**Rủi ro đã biết:**
- `EXPIRED` không tạo được trên Backend thật (API không cho nhập lô đã hết hạn) nên chỉ có unit test, như 4.2a.
- `EXPIRY_RISK` và `REORDER` cần mức tiêu thụ. Tôi dự định dùng `manualDailyUsage` và thời gian giao hàng của SKU để tạo dữ liệu, nhưng chưa kiểm được trên Backend thật. Nếu Backend không sinh hai loại này từ dữ liệu như vậy, tôi sẽ báo cáo, không làm yếu test để cho qua.

## 7. Tiêu chí nghiệm thu
- [ ] `Test-Full.ps1` PASS; `CI`, `Web CI` xanh trên cùng commit.
- [ ] Số trên Tổng quan khớp tổng số dòng trong danh sách lọc cùng loại.
- [ ] Bấm dòng Tổng quan mở đúng danh sách; lọc và Back giữ trạng thái.
- [ ] Cảnh báo hết hàng, dưới tối thiểu, cận hạn đúng với dữ liệu thật.
- [ ] STAFF không thấy Cần đặt hàng, trên giao diện lẫn danh sách.
- [ ] Không có nút ghi dữ liệu nào.
