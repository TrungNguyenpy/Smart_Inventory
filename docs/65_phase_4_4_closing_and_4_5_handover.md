# Phase 4.4: Hồ sơ đóng giai đoạn và bàn giao sang Phase 4.5

Ngày 18/12/2026. Trạng thái: **PHASE 4.4 COMPLETED (18/12/2026)**: chủ dự án xác nhận nghiệm thu 4.4f lúc 22:15; `CI` #62 và `Web CI` #34 xanh trên commit nghiệm thu `f624d29`. Phase 4.5 chưa bắt đầu. File này là đầu vào của đoạn chat Phase 4.5.

## 1. Kết quả Phase 4.4
| Đợt | Nội dung | Baseline sau đợt (unit / E2E) |
|---|---|---|
| 4.4a | Số chính xác (O4) | 505 / 104 |
| 4.4b | Nhập kho, khung phiếu chung | 540 / 115 |
| 4.4c | Tồn đầu kỳ | 556 / 125 |
| 4.4d | Xuất kho và FEFO | 582 / 135 |
| 4.4e | Hủy hàng | 610 / 146 |
| 4.4f | Tích hợp và nghiệm thu (không thêm tính năng) | **620 / 153** |
Backend `Test-All` giữ **859**.

## 2. Bằng chứng nghiệm thu 4.4f
- Commit triển khai `f5a8c3f`, `commitDirty = False` ở cả hai lần chạy (đọc từ `test-report.json`).
- `Test-Web.ps1`: **789/789 PASS**, FAIL 0, SKIP 0, mã thoát 0, RunId `20261218-214208-3573` (unit 621 mục = 620 test vitest; E2E thực chạy 153).
- `Test-Full.ps1`: **PASS**, mã thoát 0, `full-20261218-214709` (Backend **859/859**, Admin Web **789/789**, web RunId `20261218-215532-54c5`), cùng commit `f5a8c3f`.
- Spec riêng `zz-phase44-integration.spec.ts`: lần đầu 5/7 (RunId `20261218-213243-7a2a`, PARTIAL); hai lỗi đều của spec (assert chữ nối cả dòng; Tồn đầu thiếu lô/hạn cho SKU theo dõi hạn dùng → 422), đã sửa ở `phase44f-fix1` mà không nới giá trị kỳ vọng; sau đó 7/7 (RunId `20261218-213825-24d7`, PARTIAL). Không có lỗi ứng dụng, không đổi mã sản phẩm.
- Tăng so với 4.4e: +10 unit (`phase44-contract`), +7 E2E (tích hợp). Test cũ không xóa, không skip, không đổi.
- Giả định "khóa tài khoản / hạ quyền giữa chừng thì lần ghi bị từ chối" được Backend thật xác nhận (test 6 PASS).
- Commit nghiệm thu `f624d29` (docs + baseline, push lên `main`): `CI` #62 (7m 53s) và `Web CI` #34 (7m 21s) **PASS** (xanh), theo ảnh chụp trang Actions do chủ dự án cung cấp; Claude không tự xem được CI.

## 3. Rà soát R1–R8
Chi tiết `docs/64` mục 10.3: không có lỗi mới trong mã 4.4; hạn chế đã biết là chứng từ ID 16+ chữ số chưa mở được trang chi tiết.

## 4. Vấn đề bảo mật còn tồn tại (**chặn production**)
| ID | Vấn đề | Mức | Xử lý đề xuất (cần duyệt riêng) |
|---|---|---|---|
| S1 | STAFF gửi được `unitCost` qua API khi tạo lô mới (Backend chỉ chặn khi dùng lại lô có sẵn); web chỉ ẩn ô giá | Trung bình | Backend từ chối `unitCost` của STAFF ở mọi trường hợp + test Backend |
| S2 | `stripPrices` chỉ chạy ở trang Nhập kho/Tồn đầu, chưa phủ toàn app | Thấp–trung bình | Chuyển vào `session-provider` khi vai trò đổi + unit test |
Không triển khai production khi chưa xử lý S1 và S2.

**Cập nhật 19/12/2026:** S1, S2 (và S3, phát hiện ở 4.5f) đã xử lý và được nghiệm thu local ở Phase 4.5S (`docs/78`). Điều kiện còn lại trước production: `CI`/`Web CI` xanh, kiểm tra dữ liệu có sẵn (SQL ở `docs/78`).

## 5. Hạng mục bảo lưu cho Phase 4.5 (bắt buộc đọc)
- Đảo phiếu Tồn đầu nhập nhầm (hiện chưa có đường sửa trên web); Kiểm kê; hủy phiếu nháp.
- Route chi tiết chứng từ cho ID 16+ chữ số.
- Gộp mã lặp `issue-form` / `waste-form` (đợt dọn dẹp riêng, không lẫn tính năng).
- `stripPrices` xóa `occurredAt` ở nháp Nhập/Tồn đầu khi hạ quyền còn nháp Hủy giữ nguyên (quyết định 4.4e); thống nhất nếu có đợt chạm tới.
- Rà a11y bằng công cụ chuyên dụng nếu cần.

## 6. Ràng buộc còn hiệu lực
Migration V1–V4 đã khóa; không đổi Backend/API/allowlist/proxy/dependency/CI khi chưa duyệt; không đánh dấu COMPLETED trước khi chủ dự án xác nhận; không ghi PASS khi không có bằng chứng (phân biệt PASS/FAIL/NOT RUN/NO RUN); quy ước form `docs/43`; test mới dùng database dùng một lần; quy trình B + C + D (commit mã → Test-Web sạch → chủ dự án nghiệm thu → commit docs/baseline riêng, `git diff --name-only <commit mã> HEAD` chỉ ra docs và baseline → push một lần).

## 7. Khởi động Phase 4.5
Đọc theo thứ tự: `PROJECT_PROGRESS.md`, file này, `docs/43`, `docs/54` mục chuyển giao, `docs/36`. Mở đoạn chat riêng; việc đầu tiên là kế hoạch 4.5 (chưa viết mã) kèm câu hỏi nghiệp vụ gộp và khuyến nghị mặc định. Đồng bộ lại Context GitHub trước khi bắt đầu.
