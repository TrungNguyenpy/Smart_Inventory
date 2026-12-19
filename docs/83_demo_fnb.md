# Dữ liệu demo kho nguyên liệu F&B (V1)

Ngày 19/12/2026 — **LOCAL DEMO ACCEPTANCE PASS** theo phạm vi dữ liệu đã tạo và ảnh hiển thị OWNER; chưa có lần seed tự động PASS hoàn chỉnh sau fix. Phase 05 Mobile vẫn DEFERRED.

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

Ứng dụng Backend demo chạy tại `127.0.0.1:8082`, DB riêng `smartinv_demo` cùng container PostgreSQL local. Script sử dụng cấu hình DB local của dự án để truy cập container/role đã có nhưng thay tên DB; không sửa file .env.local, không xóa DB nào, không dùng smartinv_dev hoặc smartinv_ui để ghi demo. Backend phải khởi động trên đúng DB demo; kiểm tên DB được in khi chạy. JWT secret ngẫu nhiên riêng mỗi lần boot, session demo hết hiệu lực sau khi boot lại.

Seed mặc định chỉ in kế hoạch; chỉ ghi với `-Apply` và xác nhận `SEED-DEMO`. Bắt buộc tài khoản duy nhất hiện có là demo_owner và catalog, chứng từ, đơn đặt đều trống. Không tự thử lại POST khi lỗi (tránh gửi lại ghi trùng). Mỗi thao tác có requestId riêng nếu API hỗ trợ. Seed một lần trên DB mới; không hỗ trợ resume. Nếu thất bại giữa chừng, giữ nguyên dữ liệu để chẩn đoán rồi dùng DB demo mới, ví dụ smartinv_demo_v2. Không tự DROP/TRUNCATE. Script không phải công cụ reset/backup.

## 3. Chạy trên Windows PowerShell

Dừng Backend/Admin Web dev hoặc test đang chạy trước khi bắt đầu (tránh tranh chấp build/cache). Docker PostgreSQL local phải đang chạy và .env.local gốc của dự án phải trỏ tới smartinv_dev hoặc smartinv_ui trên localhost hoặc 127.0.0.1 (fix1). Dùng Node phiên bản dự án 24.24.0 và JDK 21.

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
- Seed thực tế tự kiểm 6 loại cảnh báo, số đơn/trạng thái, nhận một phần, đợt kiểm kê DRAFT còn dòng chưa đếm và in tổng kết. Mục 6 ghi rõ kết quả chạy thật, phần xác minh qua ảnh và các kiểm tra chưa chạy lại; không ghi nhận DEMO SEED PASS nếu script chưa thoát 0.
- Không thêm test vào baseline sản phẩm vì đây là công cụ demo độc lập. CI/UI/UX V1 vẫn cần xác nhận riêng nếu chưa xanh.

## 6. Bằng chứng chạy thật và nghiệm thu demo (19/12/2026)

Commit bổ sung công cụ demo trên Windows: `a01bf63`. Hai file sửa local được chủ dự án báo cáo sau lần chạy thật: `ops/Start-DemoBackend.ps1` và `ops/demo/seed.mjs`; chưa có hash commit fix tại thời điểm lập tài liệu. Không thay đổi mã sản phẩm.

- Fix1 (launcher): máy chủ dự án thực tế dùng JDBC `jdbc:postgresql://localhost:5434/smartinv_ui`, Docker map 127.0.0.1:5434. Điều kiện URL ban đầu chỉ chấp nhận smartinv_dev, đã mở đúng phạm vi smartinv_dev/smartinv_ui trên loopback; tên database đích vẫn là smartinv_demo, Backend port 8082. Không thay đổi .env.local.
- Seed chạy thật: Preflight PASS; Catalog PASS 24 SKU, 6 NCC, 3 tài khoản; script báo đã tạo chứng từ, đơn, kiểm kê và đảo phiếu. Thất bại ở bước xác minh cuối `Missing demo alert EXPIRY_RISK` (exit 1), không phải bước ghi dữ liệu. Không seed lại, không xóa dữ liệu.
- Fix2 (fixture): FNB-SUA-CHUA còn hạn 2 ngày nhưng expiryWarnDays=3 nên đã vào NEAR_EXPIRY; Backend cố ý không phát EXPIRY_RISK lặp cho lô cận hạn. Đổi expiryWarnDays riêng SKU này thành 1 trong demo (chỉnh qua Admin Web trên DB đã seed và sửa cấu hình script cho lần seed sau); các SKU khác giữ 3 ngày. Không sửa công thức Backend. Sau chỉnh sửa, ảnh OWNER hiện đủ 6 loại cảnh báo. Kiểm tra diff seed trước khi commit vì đoạn diff được gửi lên chat chưa hiện đầy đủ.
- Node test sau sửa trên máy chủ dự án: 5/5 PASS, 0 FAIL/SKIP (82,7012 ms). Mock không xác minh công thức thật, không thay thế lượt seed hoàn chỉnh.

### 6.1. Kết quả quan sát (ảnh localhost 127.0.0.1:3001, Demo Owner, 22:42–22:43)

| Màn hình | Kết quả trực quan |
|---|---|
| Tổng quan | OUT_OF_STOCK 1 SKU, EXPIRED 1 lô, LOW_STOCK 1 SKU, NEAR_EXPIRY 2 lô, EXPIRY_RISK 1 lô, REORDER 6 SKU: đủ 6 loại tại thời điểm đó |
| Gợi ý nhập | 6 dòng cần đặt: sandwich 60 cái; dâu 4500 g; sữa chua 5000 g; ly 750 cái; nắp 950 cái; syrup caramel 2250 ml. Sữa yến mạch và matcha chưa cần đặt khi đã có đơn đang mở. Mức dùng ước lượng thủ công |
| Đơn đã đặt | 5 đơn; 4 đang chờ và 1 đã đóng. Sữa đặt 12000 ml, nhận 4000 ml, còn 8000 ml. Trà nhài nhận đủ 2000 g, đã đóng. |
| Kiểm kê | Đợt #15 bao bì Đang kiểm, có hành động Đếm/Duyệt; ảnh chỉ lọc DRAFT, chưa quan sát đợt POSTED hoặc từng dòng đã đếm |

### 6.2. Kết luận và giới hạn

**LOCAL DEMO ACCEPTANCE PASS** cho mục đích trình diễn dữ liệu đã tạo qua API và kiểm hiển thị bốn màn hình OWNER. Không tuyên bố lượt seed exit 0, không tuyên bố đã thực hiện kiểm thử lại toàn bộ tác vụ trên UI. Các kiểm tra tự động sau lỗi EXPIRY_RISK (bao gồm kiểm đợt DRAFT có dòng đếm/chưa đếm) chưa chạy lại; cần xác minh bằng lượt seed trên DB demo mới nếu yêu cầu tái lập tự động hoàn chỉnh. Số cảnh báo phụ thuộc ngày hạn sử dụng.

Không bắt buộc chạy seed lần nữa trên DB hiện tại; không xóa/reset demo. Giữ baseline Backend 872, Web 941 unit / 251 E2E; chưa chạy lại Test-Full vì không thay đổi mã sản phẩm. CI/Web CI của UI/UX V1 chưa được xác nhận trong cuộc trao đổi này; phải theo dõi riêng. Chốt công cụ demo và tài liệu trước khi triển khai Deployment, không mở Phase 05 Mobile.
