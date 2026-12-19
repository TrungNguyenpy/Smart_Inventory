# Phase 4.7 – Import CSV và đóng Admin Web

Ngày 19/12/2026. Trạng thái **ĐÃ TRIỂN KHAI, CHỜ NGHIỆM THU**.
Gốc mã 4.6: `42f51c0` (archive do chủ dự án gửi, không phải clone GitHub trực tiếp).
Nguồn: docs/28 §8, docs/29 §7 H5, docs/30. Không đổi Backend, migration V1–V4, API contract, allowlist, proxy, dependency, CI.

## 1. Phạm vi
- /imports (OWNER/MANAGER), menu thật; STAFF không dựng form, không gọi API.
- Hai loại: SKU và Tồn đầu. Tải mẫu CSV khớp nội dung từ ops/samples/excel-check. Giới hạn 1 MB, 500/200 dòng.
- Đọc UTF-8, UTF-16LE/BE có BOM, phân cách phẩy/chấm phẩy/tab, ô trích dẫn, nhiều dòng; cảnh báo dấu hỏi nghi mất dấu, không sửa file. Bảng cuộn xem tất cả dòng. Backend là nguồn quyết định hợp lệ.
- File gốc trong FormData, không tái mã hóa; preview không ghi, xác nhận rõ rồi commit. Dùng chung lớp HTTP raw-fetch (chính sách phiên, CSRF, ID chính xác).
- Tồn đầu: thời điểm tùy chọn theo giờ Việt Nam, ghi chú, requestId ổn định khi gửi lại. Không tự gửi lại. SKU không có requestId: nếu chưa rõ, kiểm tra lại file; nếu mã đã tồn tại, không kết luận là do lần gửi trước và không cho ghi lại.
- Khi gửi chưa rõ, khóa dữ liệu; cảnh báo khi rời trang. Không lưu file/giá vào sessionStorage. Nếu reload, đổi phiên hoặc rời trang vẫn mất file và mã yêu cầu; đối soát ở danh sách trước khi tạo yêu cầu mới. Không có phục hồi file sau đóng tab. Đây là giới hạn chủ ý, không phải idempotency bảo đảm qua mọi phiên.
- Link đến chứng từ sau import tồn đầu (ID hợp lệ theo quy tắc 15 chữ số).

## 2. Test
- Node 24.24.0: typecheck, ESLint, Next production build PASS; toàn bộ Vitest 938/938 PASS (68 file); test mới 20/20 PASS khi chạy lại riêng.
20 unit mới, 4 E2E mới. Chỉ đổi kỳ vọng hai test cũ (shell, phase46-contract) vì menu Import đã triển khai; không xóa/skip. Kiểm thử tĩnh tầng HTTP giữ nguyên, multipart được đặt vào raw-fetch.
- Unit: hai file mẫu, BOM, UTF16, quote, delimiter, lỗi file, cảnh báo, quyền, multipart file gốc, preview, xác nhận, đổi file, replay, ID an toàn.
- E2E: tạo SKU / kiểm mã trùng, tồn đầu mất phản hồi / replay đúng một phiếu, lỗi preview, STAFF.
- E2E thật, Test-Full, CI: **NOT RUN** ở môi trường soạn thảo (không có Docker/PostgreSQL). Không khẳng định PASS.
- Baseline 4.6: 918 unit / 245 E2E; Backend 872. Dự kiến 4.7: 938 unit / 249 E2E. Chỉ nâng theo kết quả thật.

## 3. Nghiệm thu
1. Áp patch tài liệu 4.6 và patch 4.7 theo hướng dẫn, cây Git sạch.
2. `.\ops\Test-Web.ps1 -Spec zz-phase47-imports.spec.ts` (PARTIAL).
3. `.\ops\Test-Full.ps1` trên cùng commit sạch (chạy cả Web và Backend, không cần chạy Test-Web đầy đủ riêng nếu Test-Full PASS).
4. Push và kiểm CI/Web CI trên commit code. Ghi RunId, summary.json, commit/commitDirty, số PASS/FAIL/SKIP.
5. Kiểm tay nhanh: mở Import CSV, tải mẫu, soát tiếng Việt và lỗi dấu, kiểm tra SKU/tồn đầu, STAFF; kiểm thử luồng nghiệp vụ cơ bản ở màn hình thật. Đối soát SQL dữ liệu có sẵn theo docs/78 trước production.
6. Khi có bằng chứng thật, chốt baseline và hồ sơ 4.6/4.7/Phase 04; không tự tuyên bố hoàn thành khi chưa đủ điều kiện.
