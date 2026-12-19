# Phase 4.7 – Import CSV và đóng Admin Web

Ngày 19/12/2026. Trạng thái **COMPLETED 19/12/2026 (nghiệm thu tích hợp cuối Phase 04)**.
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
- Baseline 4.6: 918 unit / 245 E2E; Backend 872. Baseline 4.7 thực tế: 938 unit / 249 E2E, Backend 872.

## 3. Nghiệm thu
1. Áp patch tài liệu 4.6 và patch 4.7 theo hướng dẫn, cây Git sạch.
2. `.\ops\Test-Web.ps1 -Spec zz-phase47-imports.spec.ts` (PARTIAL).
3. `.\ops\Test-Full.ps1` trên cùng commit sạch (chạy cả Web và Backend, không cần chạy Test-Web đầy đủ riêng nếu Test-Full PASS).
4. Push và kiểm CI/Web CI trên commit code. Ghi RunId, summary.json, commit/commitDirty, số PASS/FAIL/SKIP.
5. Kiểm tay nhanh: mở Import CSV, tải mẫu, soát tiếng Việt và lỗi dấu, kiểm tra SKU/tồn đầu, STAFF; kiểm thử luồng nghiệp vụ cơ bản ở màn hình thật. Đối soát SQL dữ liệu có sẵn theo docs/78 trước production.
6. Khi có bằng chứng thật, chốt baseline và hồ sơ 4.6/4.7/Phase 04; không tự tuyên bố hoàn thành khi chưa đủ điều kiện.

## 4. Bằng chứng nghiệm thu thực tế (19/12/2026)
- Áp hai patch bằng `git am --no-3way --ignore-whitespace` sau khi lượt đầu `--keep-cr --3way` lỗi áp patch; không phải lỗi mã ứng dụng. Spec chưa chạy ở lượt lỗi (`20261219-203117-f6d2`, commit `42f51c0`).
- Spec riêng `zz-phase47-imports.spec.ts`: 4/4 PASS, 17/17 mục PASS, 0 FAIL/SKIP, exit 0; RunId `20261219-203241-9851`, commit `ff0d076`; PARTIAL, không dùng riêng để nghiệm thu.
- Test-Full tích hợp 4.6 + 4.7: **2075/2075 PASS**, Backend 872/872, Web 1203/1203, 0 FAIL/SKIP, mã thoát 0; `ops/reports/full-20261219-204146/summary.json`. Web RunId `20261219-205009-0007`. Số test case: 938 unit (939 mục, gồm kiểm lệnh), 249 E2E (252 mục, gồm ba mục khung).
- Chốt baseline **938/249** theo kết quả thật; không thay đổi mã nguồn.
- Metadata Web trong Test-Full: commit ff0d076, commitDirty=False (chủ dự án xác nhận). CI #71 / Web CI #43 PASS trên dab2676, đã push main. Chủ dự án duyệt đóng Phase 04; kiểm hiển thị OWNER qua ảnh, không xác nhận toàn bộ thao tác kiểm tay. Xem hồ sơ tích hợp `docs/81`.
