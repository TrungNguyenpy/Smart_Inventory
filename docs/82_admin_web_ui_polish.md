# Hoàn thiện UI/UX Admin Web V1 (sau Phase 04)

Ngày 19/12/2026. Trạng thái: **IMPLEMENTED — chờ nghiệm thu Test-Web/Test-Full và GitHub CI**.
Chủ dự án tạm hoãn Phase 05 Mobile, yêu cầu hoàn thiện giao diện Admin Web. Phase 04 nghiệp vụ vẫn COMPLETED (docs/81).

## 1. Phạm vi
- Design system: navy và xanh dương, nền sáng trung tính, màu cảnh báo/không thành công/đã thành công tách biệt; thống nhất control, font, bảng, bo góc, bóng, focus. Không thêm font tải qua mạng.
- AppShell: thương hiệu Smart Inventory, menu icon theo nhóm và quyền hiện hành; giữ drawer ở màn hình hẹp, breadcrumb, phiên và xác nhận đăng xuất. Không đổi menu, route hay quyền trong nav.ts.
- Tổng quan: thao tác nhanh dẫn đến các route có sẵn, lọc theo navFor(role). Số cảnh báo vẫn lấy totalItems từ Backend, độc lập từng loại, không cộng chéo SKU và lô, không thêm request API, không thêm số liệu minh họa trong sản phẩm. Loading, retry, refresh giữ nguyên.
- Bảng và bộ lọc dùng chung: đầu bảng rõ hơn, chiều cao dòng, hover, phân trang, vùng trống; vẫn dùng server pagination, không đổi selector/nhãn truy cập.
- Đăng nhập, hộp thoại, nút, badge, form nhập/xuất/hủy/tồn đầu: làm rõ khối thông tin và dòng hàng. Không đổi mã ghi nghiệp vụ, chống ghi trùng, draft, session, form validation hay API.
- Không thay đổi backend, migration V1–V4, API contract, allowlist/proxy, package, lockfile, scripts hoặc CI. Không triển khai tính năng Mobile.

## 2. Bằng chứng trong môi trường soạn thảo
- Dùng bản mã dựng lại từ archive 42f51c0, patch 4.7, patch nghiệm thu dab2676 và patch đóng Phase 04; không clone hay push trực tiếp GitHub.
- Node 24.24.0: npm ci, typecheck, ESLint, Next production build PASS.
- Vitest: **941/941 PASS** (68 file; 938 cũ + 3 ca quyền thao tác nhanh cho OWNER, MANAGER, STAFF). Không xóa/skip/làm yếu test cũ.
- Preview Chromium bằng response API mô phỏng trong môi trường soạn thảo: Tổng quan, Tồn kho, phiếu Nhập, Đăng nhập; kiểm kích thước 1440x900, 1024x768, 768x1024, 390x844 (OWNER/MANAGER/STAFF). Màn hẹp: mở/đóng drawer, không phát hiện cuộn ngang toàn trang ở các màn đã thử. Không phải kiểm thử Backend thật, không xác nhận mọi màn hình/trạng thái đã kiểm trực quan.
- Thêm 2 E2E trong `admin-web/e2e/zz-ui-polish.spec.ts`: OWNER truy cập form từ Tổng quan, STAFF màn hẹp giữ đúng quyền và không cuộn ngang trang. Chưa chạy E2E Backend thật.
- Test-Web/Test-Full và CI/Web CI mới: **NOT RUN**. Baseline chính thức chưa đổi: 938/249, Backend 872.

## 3. Nghiệm thu trên Windows
Từ repo sạch đã áp patch đóng Phase 04:
```powershell
.\ops\Test-Web.ps1 -Spec zz-ui-polish.spec.ts
.\ops\Test-Full.ps1
```
Chỉ khi cả hai PASS, kiểm thêm localhost (Tổng quan, menu, lọc bảng, Nhập/Xuất, Import, Gợi ý nhập, Nhật ký, tablet; ít nhất vai trò OWNER và STAFF), chốt baseline từ báo cáo thực tế, ghi RunId và hash commit sạch, push và theo dõi CI/Web CI. Kỳ vọng 941 unit, 251 E2E; tổng mục Web 1208, Backend 872 nếu không có thay đổi khác. Không đánh dấu COMPLETED khi chưa có kết quả thật.

## 4. Giới hạn
UI/UX là lớp trình bày trên nghiệp vụ đã nghiệm thu; không thêm biểu đồ hay số tổng hợp thiếu API, không thực hiện kiểm thử production/SQL dữ liệu có sẵn, không đưa ra chứng nhận accessibility. Dữ liệu mock chỉ dùng để soát giao diện trong môi trường soạn thảo; không đưa vào mã sản phẩm.
