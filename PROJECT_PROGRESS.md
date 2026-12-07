# Smart Inventory — PROJECT_PROGRESS

Cập nhật: 06/12/2026 (chốt quyết định kỹ thuật giai đoạn 03)

| Giai đoạn | Trạng thái |
|---|---|
| 01 Business Analysis | COMPLETED (chủ dự án duyệt 05/12/2026) |
| 02 Database Design | COMPLETED 100% (chủ dự án nghiệm thu 06/12/2026 trên Docker local; commit `9ee0c79`, đóng giai đoạn `ae5e18d`) |
| 03 Backend | ĐANG LẬP KẾ HOẠCH: 10 quyết định kỹ thuật đã được chủ dự án duyệt 06/12/2026 (`docs/04_backend_technical_decisions.md`). Kế hoạch 3.1 và V3 đã duyệt. Source đợt 3.1 đã bàn giao (docs/05), CHƯA biên dịch/chạy test; chờ chủ dự án nghiệm thu |
| 04 Admin Web | CHƯA BẮT ĐẦU |
| 05 Mobile | CHƯA CHỐT |

Phạm vi V1/V2: giữ nguyên theo `docs/01_business_analysis.md` mục 1.
Repo: https://github.com/TrungNguyenpy/Smart_Inventory (nhánh `main`).

## Migration đã khóa

| File | Git blob | Commit nghiệm thu |
|---|---|---|
| `backend/src/main/resources/db/migration/V1__init.sql` | `a86ffa03609b45e5a71440424e30c97ee38fc534` | `fb8f905` |
| `backend/src/main/resources/db/migration/V2__fix_approval_rules.sql` | `10150924f917100f107022daafa7743c64ca266e` | `9ee0c79` |

- Ngày khóa V2: 06/12/2026.
- SHA256 V2: `997b841d4d527b9029823299a0e0fbcb951a16ffd3ece8ea0fb3b08de0420edf`.
- Không sửa, không đổi tên hai migration đã khóa.
- Mọi thay đổi schema tiếp theo sử dụng migration mới; V3 (role và GRANT) đã dùng, migration kế tiếp bắt đầu từ `V4__...`.
- Kiểm tra bằng `git hash-object <file>`, kết quả phải trùng với git blob trong bảng.
- Số phiên bản migration không liên quan đến phạm vi sản phẩm V1/V2.

## Lý do mở lại giai đoạn 02 (05/12/2026)
- Nghiệm thu trước đó ghi COMPLETED. Review lại cho thấy V1 chặn người duyệt chặt hơn quy tắc chính thức:
  - V1 dòng 391: cấm người tạo đợt kiểm kê duyệt.
  - V1 dòng 439-441: cấm người tạo/ghi sổ phiếu gốc duyệt đảo.
- Kết luận cũ "V1 đúng, test sai" là SAI. Bản test đề xuất kèm theo bị hủy, không dùng.
- `01_business_analysis.md` mục 2 cũng ghi sai và đã đính chính.
- Test ở `0be311d`: kỳ vọng người tạo được duyệt là đúng; nhưng ca "người đếm" dùng STAFF nên chỉ kiểm được quyền vai trò, và thiếu ca đảo phiếu.

## Phương án sửa đã nghiệm thu
- Giữ nguyên V1. V2: sửa quy tắc duyệt; `stocktake_count_history` chỉ ghi thêm; `record_stocktake_count()` bắt buộc `request_id`; chặn ghi số đếm trực tiếp; backfill; đợt kiểm kê DRAFT trước V2 phải hủy và tạo lại.
- Idempotency của `record_stocktake_count`: `note` không thuộc nội dung; cùng `request_id` khác nội dung (kể cả khác SKU) luôn SI409 nhờ khóa tư vấn theo `request_id`. Đã kiểm chứng: trước khi thêm khóa, trường hợp khác SKU nhận 23505.

## Kết quả nghiệm thu (chủ dự án xác nhận 06/12/2026)
Docker local Windows, container `smart-inv-pg`, PostgreSQL 16, port 5434:
- Hash V1 đúng; V1 + V2 áp thành công.
- ALL RULE TESTS PASSED, ALL CONCURRENCY TESTS PASSED, ALL UPGRADE TESTS PASSED.
- Trước đó, tại môi trường Linux của Claude: 66 PASS quy tắc, 24 PASS tranh chấp, test nâng cấp qua, lặp 2-3 lần.

## Checklist đóng giai đoạn 02
- [x] Hash V1 không đổi.
- [x] Ba bộ test qua trên Docker local.
- [x] Đồng ý `request_id` bắt buộc, hủy đợt DRAFT cũ, lịch sử append-only, giữ phạm vi V1/V2.
- [x] Xác nhận `note` và mã lỗi SI409.
- [x] Chủ dự án commit và push (V2 ở `9ee0c79`, đóng giai đoạn ở `ae5e18d`).

## Điểm lịch sử
Kết luận nghiệm thu đầu tiên (05/12/2026) "V1 đúng, test sai" là SAI và đã bị thay thế; quy tắc duyệt chính thức nằm ở `docs/01_business_analysis.md` mục 2.

## Giai đoạn 03 — Backend (06/12/2026)

### Đã chốt (chủ dự án duyệt)
Toàn văn ở `docs/04_backend_technical_decisions.md`: JWT HS256 8 giờ; JPA cho 4 bảng danh mục + JdbcClient cho phần còn lại; JDK 21, Kotlin, Gradle Kotlin DSL, Spring Boot 4.x GA; role `smartinv_app` tạo bằng `V3`; bootstrap OWNER từ biến môi trường; hủy DRAFT bởi người tạo hoặc MANAGER trở lên; H = `skus.shelf_life_days`; Testcontainers PostgreSQL 16; lý do duyệt ghi `audit_log`; W = 28 trong `application.yml`.

### Đợt triển khai
| Đợt | Nội dung | Trạng thái |
|---|---|---|
| 3.1 | Khung dự án, cấu hình, Flyway, role DB | Kế hoạch và V3 ĐÃ DUYỆT; source đã bàn giao nhưng CHƯA biên dịch/chạy test trên máy chủ dự án; CHƯA COMPLETED |
| 3.2 | Đăng nhập, phân quyền, người dùng, danh mục | Chưa bắt đầu |
| 3.3 | Nhập, xuất (FEFO), hủy, tồn đầu; idempotency | Chưa bắt đầu |
| 3.4 | Kiểm kê, đảo phiếu | Chưa bắt đầu |
| 3.5 | Cảnh báo, gợi ý nhập, đơn đã đặt, nhật ký, import CSV | Chưa bắt đầu |

### Đã kiểm thử và chưa kiểm thử (giai đoạn 03)
- `V3` (đã duyệt 06/12/2026, nằm trong `backend/.../db/migration/`): đã chạy thử bằng psql trên PostgreSQL 16.15 Linux (chưa qua Flyway, chưa qua Docker/Windows của chủ dự án): 3 kịch bản provisioning x 60 ca smoke và 44 ca ma trận lỗi, tất cả qua (`tests/v3-linux-reference/`, chỉ để tham khảo). Source Kotlin, test Testcontainers và script PowerShell của đợt 3.1: viết xong, CHƯA biên dịch, CHƯA chạy. Chờ chủ dự án chạy `ops\Test-Backend.ps1`.
- Bộ phiên bản ứng viên (chủ dự án kiểm nguồn chính thức 06/12/2026): Spring Boot 4.2.0 GA, Gradle 9.7.0 (SHA-256 bản phân phối đã đối chiếu; SHA-256 wrapper jar CHƯA xác minh), JDK 21.0.12, Kotlin plugin 2.4.21 (trong dải KGP đã công bố; tổ hợp với Boot 4.2.0 CHƯA xác minh bằng build thật). Patch 01 thay bộ 9.9.3/2.3.0 do ngoài dải tương thích, phần còn lại theo BOM. Chưa khóa cho tới khi build xanh trên máy chủ dự án (xem `docs/04` mục 3).
- Flyway và Kotlin/Spring Boot vẫn chưa được kiểm thử.

- Patch 01 (đợt 3.1): thêm requestId (filter + MDC + body lỗi + log), `ops/preflight.ps1`, `.kotlin/` trong `.gitignore`, đổi bộ phiên bản. Chưa biên dịch/chạy. Đợt 3.1 vẫn CHƯA COMPLETED.

- Patch 02/03 (đợt 3.1): sửa cú pháp phiên bản plugin (chuyển sang `pluginManagement`), sửa V3 mục 1e cho cluster nhiều database (phương án A đã duyệt). Build thật đã biên dịch được với Boot 4.2.0 + Kotlin 2.4.21 + Gradle 9.7.0; test của chủ dự án trước patch 03: 30 pass, 12 fail do lỗi V3 nói trên. Chờ chạy lại.

## Việc nhỏ tồn đọng
- Thêm `.gitattributes` (`*.sql text eol=lf`) ở đợt 3.1 để hash migration không đổi theo cấu hình CRLF của Git trên Windows.
- Hai file `claude/PROJECT_PROGRESS.md` và `claude/03_backend_handover.md` trong Project Docs là bản cũ; nên xóa hoặc đồng bộ để tránh nhầm với bản trong repo.

## Chưa kiểm thử và giới hạn (giữ nguyên)
Chi tiết ở `docs/02_database_design.md`, mục "Giới hạn" và "Chưa kiểm thử". Chính:
- Flyway chưa chạy (V1, V2 mới áp bằng psql). Chưa có code Kotlin/Spring Boot.
- Deadlock nhiều SKU, tải cao, hai người cùng đếm một lô; nhiều quy tắc phụ chưa có test riêng.
- Người đếm bị ghi đè trước V2 không khôi phục được.
- Người có quyền SQL trực tiếp có thể cố ý vượt cờ và trigger; role ứng dụng được tách bằng `V3` (đã duyệt; chờ nghiệm thu chạy thật).

## Bàn giao
Giai đoạn 03 tiếp tục trong đoạn chat riêng. Đọc theo thứ tự: file này, `docs/04_backend_technical_decisions.md`, `docs/03_backend_handover.md`, `docs/02_database_design.md`, `docs/01_business_analysis.md`, `V1__init.sql`, `V2__fix_approval_rules.sql`. Không đánh dấu COMPLETED khi chưa được chủ dự án xác nhận kết quả kiểm thử.
