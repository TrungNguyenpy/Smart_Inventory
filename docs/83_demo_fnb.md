# Dữ liệu demo kho nguyên liệu F&B (V1)

Ngày 19/12/2026 — IMPLEMENTED, chờ chạy seed trên Windows/Docker thật. Phase 05 Mobile vẫn DEFERRED.

## 1. Mục đích và phạm vi

Mô hình quán cà phê + đồ ăn nhẹ, toàn bộ tên nhà cung cấp, nhân viên và số liệu là giả định. Không phải dữ liệu kinh doanh thật. Chỉ dùng local, không deploy bộ demo lên production.

- 24 SKU, 6 nhóm nguyên liệu/vật tư, 6 nhà cung cấp, một đơn vị quy đổi mỗi SKU (ngoài đơn vị gốc g/ml/piece).
- 3 tài khoản OWNER, MANAGER, STAFF; mật khẩu do người chạy nhập riêng, không commit.
- Tồn đầu kỳ, nhập nhiều lô, xuất FEFO, một lô sữa đã hết hạn và hủy một phần, tồn thấp/hết tồn/cận hạn/nguy cơ hết hạn/cần đặt.
- 5 đơn đặt: 4 OPEN (1 nhận một phần, 1 đến hạn hôm nay, 1 đã dời ngày), 1 CLOSED sau khi nhận đủ.
- 2 đợt kiểm kê: 1 đã ghi sổ chênh lệch, 1 DRAFT mới đếm một phần. 2 yêu cầu đảo: 1 đã duyệt bởi người khác, 1 chờ duyệt.
- Dữ liệu phát sinh qua API, kể cả audit và ledger. Không SQL INSERT/UPDATE dữ liệu nghiệp vụ; không sửa Backend, migration, dependency, workflow hoặc baseline 941/251.
- Mức tiêu thụ thủ công (MANUAL) để có gợi ý nhập ngay; SKU túi giấy chủ ý không cấu hình mức sử dụng để thấy cảnh báo thiếu dữ liệu. Không ghi lùi quá 48 giờ để tạo lịch sử 28 ngày giả. Đơn đến hạn hôm nay có thể thành quá hạn ngày mai, không cố tạo đơn đã quá hạn.
- Ngày hạn tương đối với thời điểm seed (giờ Việt Nam). Chạy gần lúc nửa đêm có thể làm ngày thay đổi trong lúc seed; nên chạy trước 23:50 hoặc sau 00:10. Lô hết hạn được nhận hợp lệ vào ngày hôm qua, không nhận lô đã hết hạn tại thời điểm nghiệp vụ. Demo không dùng để cung cấp thực phẩm thật.

## 2. Bảo vệ dữ liệu

Ứng dụng Backend demo chạy tại `127.0.0.1:8082`, DB riêng `smartinv_demo` cùng container PostgreSQL local. Script sử dụng cấu hình DB local của dự án để truy cập container/role đã có nhưng thay tên DB; không sửa file .env.local, không xóa DB nào, không dùng smartinv_dev để ghi demo. Backend phải khởi động trên đúng DB demo; kiểm tên DB được in khi chạy. JWT secret ngẫu nhiên riêng mỗi lần boot, session demo hết hiệu lực sau khi boot lại.

Seed mặc định chỉ in kế hoạch; chỉ ghi với `-Apply` và xác nhận `SEED-DEMO`. Bắt buộc tài khoản duy nhất hiện có là demo_owner và catalog, chứng từ, đơn đặt đều trống. Không tự thử lại POST khi lỗi (tránh gửi lại ghi trùng). Mỗi thao tác có requestId riêng nếu API hỗ trợ. Seed một lần trên DB mới; không hỗ trợ resume. Nếu thất bại giữa chừng, giữ nguyên dữ liệu để chẩn đoán rồi dùng DB demo mới, ví dụ smartinv_demo_v2. Không tự DROP/TRUNCATE. Script không phải công cụ reset/backup.

## 3. Chạy trên Windows PowerShell

Dừng Backend/Admin Web dev hoặc test đang chạy trước khi bắt đầu (tránh tranh chấp build/cache). Docker PostgreSQL local phải đang chạy và .env.local gốc của dự án phải trỏ tới smartinv_dev trên localhost hoặc 127.0.0.1. Dùng Node phiên bản dự án 24.24.0 và JDK 21.

### Terminal 1 — Backend demo
```powershell
cd D:\University\Project\Smart_Inventory
powershell -NoProfile -ExecutionPolicy Bypass -File .\ops\Start-DemoBackend.ps1
```
Nhập mật khẩu demo_owner (12–72 byte UTF-8), ghi nhớ để đăng nhập/seed. Chờ Spring Boot sẵn sàng. Terminal này giữ tiến trình, không đóng khi seed.
Nếu DB demo đã tồn tại, giữ nguyên tài khoản/mật khẩu cũ. Với lần seed mới sau khi thất bại, dừng tiến trình cũ và truyền `-Database smartinv_demo_v2`. Chỉ cho phép tên smartinv_demo hoặc smartinv_demo_<chữ/số thường>.

### Terminal 2 — Seed
```powershell
cd D:\University\Project\Smart_Inventory
node --test .\ops\demo\seed.test.mjs
.\ops\Seed-Demo.ps1
.\ops\Seed-Demo.ps1 -Apply
```
Nhập SEED-DEMO, sau đó mật khẩu demo_owner đã đặt, mật khẩu mới cho demo_manager và demo_staff (ba mật khẩu khác nhau, không dùng mật khẩu tài khoản thật). Script chỉ giữ chúng trong môi trường tiến trình khi chạy Node và xóa biến seed sau đó; không ghi file mật khẩu. Chờ DEMO SEED PASS và JSON tổng kết. Nếu lỗi, gửi tên endpoint/mã lỗi; không chạy lại lên DB đã có dữ liệu. Mật khẩu không xuất hiện trong stdout.

### Terminal 3 — Admin Web demo
```powershell
cd D:\University\Project\Smart_Inventory\admin-web
$env:BACKEND_URL = 'http://127.0.0.1:8082'
$env:APP_ORIGINS = 'http://127.0.0.1:3001'
npm run dev -- --hostname 127.0.0.1 --port 3001
```
Mở http://127.0.0.1:3001 (không dùng localhost thay thế). Đăng nhập demo_owner/demo_manager/demo_staff bằng mật khẩu tương ứng. Dùng terminal riêng để biến demo không ảnh hưởng cấu hình dev thông thường. Nếu thiếu node_modules, khi không có dev server đang chạy, chạy npm ci trước.

Để quay về dev: Ctrl+C cả Backend và Web demo, đóng terminal demo, mở terminal mới rồi chạy các script Start-Backend.ps1 / npm run dev như cũ. Không sửa .env.local, không cần xoá DB demo. Không chạy Test-Web khi dev server vẫn hoạt động.

## 4. Kịch bản trình diễn

| Màn hình | Dữ liệu cần thấy |
|---|---|
| Tổng quan / Cảnh báo | Cả 6 loại cảnh báo (OWNER/MANAGER); STAFF không thấy REORDER |
| Tồn theo SKU | FNB-MATCHA dưới tối thiểu, FNB-SUA-YEN-MACH hết hàng (bật gồm SKU hết tồn nếu cần) |
| Tồn theo lô | FNB-SUA-TUOI: lô đã hết hạn và lô còn hạn; FNB-SUA-CHUA có nguy cơ hết hạn |
| Chứng từ / Nhật ký | Nhập, xuất, hủy, tồn đầu, kiểm kê, đảo; audit từ nhiều vai trò |
| Gợi ý nhập | MANUAL, quy cách đặt, lượng đang đặt; FNB-TUI-GIAY thiếu dữ liệu sử dụng |
| Đơn đã đặt | Sữa đặt 12.000 ml / nhận 4.000 ml / còn 8.000 ml; trà đã đóng |
| Kiểm kê | Đợt bao bì DRAFT còn dòng chưa đếm; đợt nguyên liệu khô POSTED |
| Đảo phiếu | Một yêu cầu chờ duyệt và một phiếu đảo POSTED |
| Danh mục / Người dùng | 24 SKU / 6 NCC / 3 tài khoản, tiếng Việt và nhiều nhóm hàng |

Dữ liệu import CSV có thể thử thêm bằng mẫu hiện có ở màn Import CSV; seed này không tạo thêm lượt import giả.

## 5. Kiểm thử và nghiệm thu

- Node 24.24.0: `node --test ops/demo/seed.test.mjs` 5/5 PASS trong môi trường trợ lý; kiểm cấu trúc dữ liệu, biên ngày Việt Nam, chặn DB không trống, kiểm mật khẩu, giới hạn URL/redirect và luồng gọi API bằng mock in-memory. Mock không kiểm công thức cảnh báo hoặc transaction SQL thật.
- Dry-run PASS, không gọi mạng. Các script PowerShell và kết nối PostgreSQL thật chưa chạy trong môi trường trợ lý (không có Docker/PowerShell).
- Seed thực tế tự kiểm 6 loại cảnh báo, số đơn/trạng thái, nhận một phần, đợt kiểm kê DRAFT còn dòng chưa đếm và in tổng kết. Chỉ nghiệm thu sau khi chủ dự án thấy DEMO SEED PASS và kiểm màn hình thực tế.
- Không thêm test vào baseline sản phẩm vì đây là công cụ demo độc lập. CI/UI/UX V1 vẫn cần xác nhận riêng nếu chưa xanh.
