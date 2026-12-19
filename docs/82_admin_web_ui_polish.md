# Hoàn thiện UI/UX Admin Web V1 (sau Phase 04)

Ngày 19/12/2026. Trạng thái: **LOCAL ACCEPTANCE PASS — chờ CI/Web CI và chốt nghiệm thu cuối**.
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
- Tại thời điểm soạn patch triển khai: Test-Web/Test-Full và CI/Web CI mới chưa chạy; baseline khi đó 938/249, Backend 872. Bằng chứng Windows sau triển khai ở mục 3.

## 3. Bằng chứng nghiệm thu trên Windows (19/12/2026)

Commit triển khai trên máy chủ dự án: `c1b654c`. Git status sạch và báo cáo Web xác nhận `info.commit = c1b654c`, `commitDirty = False`. Chủ dự án xác nhận Backend được chạy trên cùng phiên bản mã sạch; script Backend không tự ghi metadata commit (xem docs/36 mục 7). Không có thay đổi Backend trong patch UI/UX.

| Lượt chạy | Báo cáo tương đối từ ops/reports | Kết quả |
|---|---|---|
| Backend trong Test-Full | `full-20261219-215206/backend/20261219-215206-4b39/test-report.json` | PASS 872/872, 0 FAIL, 0 SKIP, exit 0 |
| Web trong Test-Full | `full-20261219-215206/web/20261219-220029-6f5f/test-report.json` | FAIL ở npm ci (EPERM unlink next-swc.win32-x64-msvc.node); 4/6 mục PASS; chưa chạy unit/E2E |
| Test-Web đầy đủ sau khi dừng dev server | `20261219-220202-b0ad/test-report.json` | PASS 1208/1208, 0 FAIL, 0 SKIP, exit 0 |

Lượt Test-Full nêu trên có **exit 1**, nguyên nhân môi trường Windows giữ file SWC do npm run dev còn chạy (chủ dự án xác nhận). Dừng dev server và chạy lại Test-Web, không sửa mã. Tổng số mục PASS của hai bộ riêng là 2080 (872 + 1208), **không phải** kết quả một lượt Test-Full PASS.

### 3.1. Baseline và kiểm tra hiển thị
- Web Unit 942 mục = 941 test case + 1 mục kiểm lệnh; Web E2E 254 mục = 251 test case + 3 mục hạ tầng; toàn bộ Web 1208 mục. Tăng baseline 938/249 lên **941/251** (3 unit, 2 E2E mới); Backend 872 giữ nguyên.
- Chủ dự án gửi ảnh localhost OWNER: Tổng quan, Cảnh báo, Tồn kho, Chứng từ, Nhập kho, Xuất kho, Hủy hàng, Tồn đầu kỳ; đã kiểm hiển thị qua ảnh, chủ dự án đồng ý giữ UI/UX V1. Không ghi là đã kiểm tay toàn bộ thao tác/quyền hoặc tablet trên máy chủ dự án.
- Chưa có báo cáo riêng cho spec UI/UX; 2 ca mới đã thuộc bộ E2E đầy đủ PASS. Không cần chạy riêng để thay thế kiểm thử đầy đủ.

### 3.2. Việc còn lại
- [x] Backend PASS và Web PASS đầy đủ trên cùng phiên bản mã theo xác nhận chủ dự án; Web commit sạch.
- [x] Kiểm hiển thị OWNER qua ảnh và chủ dự án đồng ý giữ giao diện.
- [x] Ghi nhận bằng chứng local và tăng baseline từ số test thực hiện.
- [ ] Áp patch nghiệm thu, kiểm diff, push lên main, xác nhận CI và Web CI xanh ở commit nghiệm thu.
- [ ] Chạy Test-Full đầy đủ nếu cần bằng chứng tích hợp một lượt và kiểm baseline mới; không đánh dấu lượt cũ là PASS.
- [ ] Ghi hash và số workflow thực tế khi CI xanh; chốt COMPLETED theo bằng chứng, không mở Phase 05 Mobile.

Không thay đổi mã sản phẩm hay test trong patch nghiệm thu; chỉ tài liệu và file baseline (do có baseline, không áp dụng ngoại lệ documentation-only D). CI chưa được xác nhận.

## 4. Giới hạn
UI/UX là lớp trình bày trên nghiệp vụ đã nghiệm thu; không thêm biểu đồ hay số tổng hợp thiếu API, không thực hiện kiểm thử production/SQL dữ liệu có sẵn, không đưa ra chứng nhận accessibility. Dữ liệu mock chỉ dùng để soát giao diện trong môi trường soạn thảo; không đưa vào mã sản phẩm.
