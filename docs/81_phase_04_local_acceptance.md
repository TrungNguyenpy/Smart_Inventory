# Phase 04 — Hồ sơ nghiệm thu tích hợp local (4.6 + 4.7)

Ngày 19/12/2026. **Test-Full LOCAL PASS; chưa đóng hoàn toàn Phase 04.**
Phạm vi Admin Web 4.1–4.7 và sửa bảo mật/toàn vẹn 4.5S đã triển khai. Không mở rộng phạm vi V1.

## 1. Bằng chứng từ máy chủ dự án

| Lượt kiểm | Commit | RunId | Kết quả |
|---|---|---|---|
| 4.6 spec riêng | 42f51c0 | 20261219-195500-69f0 | 6/6 PASS, PARTIAL |
| 4.6 Test-Web | 42f51c0 (sạch, chủ dự án xác nhận) | 20261219-195637-a395 | 1179/1179 PASS |
| 4.7 spec riêng | ff0d076 | 20261219-203241-9851 | 4/4 E2E PASS, 17/17 mục PASS, PARTIAL |
| Test-Full tích hợp | xác minh metadata Web trước khi áp hồ sơ | full-20261219-204146 | 2075/2075 PASS |
| Web trong Test-Full | xác minh metadata Web trước khi áp hồ sơ | 20261219-205009-0007 | 1203/1203 PASS |

Kết quả Test-Full do chủ dự án gửi: Backend **872/872**, Web **1203/1203**, tổng **2075/2075**, FAIL 0, SKIP 0, cả hai exit 0. Báo cáo `ops/reports/full-20261219-204146/summary.json`; Web `ops/reports/full-20261219-204146/web/20261219-205009-0007/test-report.json`. Không có bản JSON đầy đủ gửi sang môi trường soạn thảo. Không coi lượt PARTIAL là nghiệm thu đầy đủ.

## 2. Baseline (số test case, không phải số mục báo cáo)
| Chỉ số | 4.5S | 4.6 | 4.7 tích hợp |
|---|---:|---:|---:|
| Backend, mục / test theo Test-All | 872 | 872 | 872 |
| Web unit | 851 | 918 | 938 |
| Web E2E | 239 | 245 | 249 |
| Web, tổng mục | 1106 | 1179 | 1203 |

Web-Unit 939 mục = 938 test case + 1 mục kiểm lệnh; Web-E2E 252 mục = 249 test case + 3 mục khung. Nâng `ops/web-test-baseline.json` từ 918/245 lên 938/249. Không sửa mã sản phẩm, migration V1–V4, contract, allowlist, proxy, dependency, CI.

## 3. Điều kiện đóng hoàn toàn
- Đã PASS Test-Full tích hợp 4.6/4.7; không chạy Test-Full riêng từng đợt, để tiết kiệm thời gian. Không khẳng định 4.6 có CI/Test-Full độc lập.
- Trước khi áp patch baseline và tài liệu, xác minh metadata Web của Test-Full có commit ff0d076 và commitDirty=False, và HEAD vẫn ở ff0d076 với cây sạch; nếu khác dừng, đối chiếu trước khi nghiệm thu.
- Push commit mã cùng commit baseline/tài liệu; chờ CI và Web CI xanh trên cùng commit được push; ghi hash và hai số run. CI/Web CI 4.5S đã xanh trên 7dd2f88 (CI #70, Web CI #42 theo ảnh chủ dự án); CI/Web CI của 4.6/4.7 chưa được xác nhận.
- Kiểm tra giao diện thật: đăng nhập ba vai trò, luồng ghi kho/kiểm kê/đảo phiếu, gợi ý nhập/đơn đã đặt/nhật ký, Import CSV SKU/tồn đầu; kiểm tra tiếng Việt, bàn phím, kích thước màn hình. Không đánh dấu kiểm tay PASS nếu chưa có xác nhận.
- Sau khi đủ điều kiện, commit chỉ tài liệu ghi Phase 04 COMPLETED; không chạy lại Test-Full nếu thỏa cải tiến D (docs/36, mục 13), theo dõi CI tự chạy.
- Production: câu SQL kiểm dữ liệu có sẵn trong docs/78 chưa ghi nhận; không coi là PASS. S3 bảo vệ ở tầng ứng dụng, chưa thêm ràng buộc DB. Các giới hạn còn lại trong docs/65, docs/77, docs/78, docs/79, docs/80 (ID chi tiết, a11y, mất dữ liệu file/mã yêu cầu khi rời Import) giữ nguyên. Không phát hành production chỉ dựa trên trạng thái local PASS.
- Phase 05 Mobile chưa chốt; không tự khởi động trước quyết định chủ dự án.

## 4. Lịch sử áp dụng
Lỗi áp patch ban đầu 4.7 không phải lỗi sản phẩm. Sau khi áp thành công, spec 4/4 PASS ngay; không thay đổi mã sản phẩm. Baseline mới chỉ được ghi với Test-Full 2075/2075 đã báo PASS. Hồ sơ này ghi lại bằng chứng thực tế, không chạy lại các test trong môi trường soạn thảo.
