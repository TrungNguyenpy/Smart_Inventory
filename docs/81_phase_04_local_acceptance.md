# Phase 04 — Hồ sơ nghiệm thu và đóng Admin Web (4.6 + 4.7)

Ngày 19/12/2026. **COMPLETED 19/12/2026 — chủ dự án xác nhận đóng Phase 04 theo phạm vi nghiệm thu tại mục 3.**
Phạm vi Admin Web 4.1–4.7 và sửa bảo mật/toàn vẹn 4.5S đã triển khai. Không mở rộng phạm vi V1.

## 1. Bằng chứng từ máy của chủ dự án

| Lượt kiểm | Commit | RunId | Kết quả |
|---|---|---|---|
| 4.6 spec riêng | 42f51c0 | 20261219-195500-69f0 | 6/6 PASS, PARTIAL |
| 4.6 Test-Web | 42f51c0 (sạch, chủ dự án xác nhận) | 20261219-195637-a395 | 1179/1179 PASS |
| 4.7 spec riêng | ff0d076 | 20261219-203241-9851 | 4/4 E2E PASS, 17/17 mục PASS, PARTIAL |
| Test-Full tích hợp | ff0d076 (metadata Web xác nhận sạch) | full-20261219-204146 | 2075/2075 PASS |
| Web trong Test-Full | ff0d076 (metadata Web xác nhận sạch) | 20261219-205009-0007 | 1203/1203 PASS |

Kết quả Test-Full do chủ dự án gửi: Backend **872/872**, Web **1203/1203**, tổng **2075/2075**, FAIL 0, SKIP 0, cả hai exit 0. Báo cáo `ops/reports/full-20261219-204146/summary.json`; Web `ops/reports/full-20261219-204146/web/20261219-205009-0007/test-report.json`. Không có bản JSON đầy đủ gửi sang môi trường soạn thảo. Không coi lượt PARTIAL là nghiệm thu đầy đủ.

GitHub Actions (ảnh chủ dự án cung cấp):
- CI #71 PASS (8m 05s) và Web CI #43 PASS (13m 38s), cùng commit `dab2676` trên main.
- CI #70 / Web CI #42 PASS trên `7dd2f88` (4.5S); CI #69 / Web CI #41 PASS trên `8d1a177` (4.5f).
- Chủ dự án xác nhận git HEAD = origin/main = dab2676, cây sạch; lịch sử ngay trước đó là ff0d076 và ba102d8. Metadata Web báo cáo Test-Full: commit ff0d076, commitDirty=False.

## 2. Baseline (số test case, không phải số mục báo cáo)
| Chỉ số | 4.5S | 4.6 | 4.7 tích hợp |
|---|---:|---:|---:|
| Backend, mục / test theo Test-All | 872 | 872 | 872 |
| Web unit | 851 | 918 | 938 |
| Web E2E | 239 | 245 | 249 |
| Web, tổng mục | 1106 | 1179 | 1203 |

Web-Unit 939 mục = 938 test case + 1 mục kiểm lệnh; Web-E2E 252 mục = 249 test case + 3 mục khung. Nâng `ops/web-test-baseline.json` từ 918/245 lên 938/249. Không sửa mã sản phẩm, migration V1–V4, contract, allowlist, proxy, dependency, CI.

## 3. Phạm vi nghiệm thu và quyết định đóng
- Test-Full tích hợp 4.6/4.7 và CI/Web CI cuối Phase 04 đã PASS; không chạy Test-Full/CI riêng 4.6. Baseline hiện hành 938/249 đã push.
- Kiểm tra hiển thị trên localhost với OWNER qua 16 ảnh: Tổng quan, Cảnh báo, Tồn kho (theo SKU/theo lô), Nhập kho, Xuất kho, Tồn đầu, Kiểm kê, Đảo phiếu, Gợi ý nhập, Đơn đã đặt, SKU, Nhà cung cấp, Import CSV, Người dùng, Nhật ký. Các ảnh xác nhận màn hình được hiển thị, không thay thế kiểm thử thao tác nghiệp vụ.
- Không có xác nhận kiểm tay đầy đủ ba vai trò, thao tác ghi/duyệt/đảo/import, điều hướng bàn phím và tablet. Luồng tự động được nghiệm thu theo báo cáo Test-Full; không đánh dấu các thao tác kiểm tay chưa thực hiện là PASS.
- Ngày 19/12/2026, chủ dự án trả lời “Đồng ý, đóng Phase 04” theo phạm vi Test-Full, CI/Web CI và kiểm tra hiển thị OWNER qua ảnh. Phase 04 COMPLETED; 4.6 và 4.7 COMPLETED theo nghiệm thu tích hợp.
- Commit đóng hồ sơ chỉ thay đổi tài liệu; không thay đổi baseline, mã nguồn, migration, CI hay test. Không yêu cầu chạy lại Test-Full local cho commit tài liệu theo cải tiến D (docs/36); theo dõi workflow nếu tự chạy sau push.
- Production: câu SQL kiểm dữ liệu có sẵn trong docs/78 chưa ghi nhận; không coi là PASS. S3 bảo vệ ở tầng ứng dụng, chưa thêm ràng buộc DB. Các giới hạn còn lại trong docs/65, docs/77, docs/78, docs/79, docs/80 (ID chi tiết, a11y, mất dữ liệu file/mã yêu cầu khi rời Import) giữ nguyên. Đóng Phase 04 không đồng nghĩa nghiệm thu production.
- Phase 05 Mobile chưa chốt; không tự khởi động trước quyết định chủ dự án.

## 4. Lịch sử áp dụng
Lỗi áp patch ban đầu 4.7 không phải lỗi sản phẩm. Sau khi áp thành công, spec 4/4 PASS ngay; không thay đổi mã sản phẩm. Baseline mới chỉ được ghi với Test-Full 2075/2075 đã báo PASS. Hồ sơ này ghi lại bằng chứng thực tế, không chạy lại các test trong môi trường soạn thảo.
