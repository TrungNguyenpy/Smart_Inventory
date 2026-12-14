# Smart Inventory — Bàn giao sang giai đoạn 03: Backend

Ngày: 06/12/2026 (bản gốc); cập nhật 11/12/2026 cho 3.3. Giai đoạn 02: COMPLETED. Giai đoạn 03: ĐANG THỰC HIỆN (3.1, 3.2, 3.3.1-3.3 COMPLETED gồm 3.3.4 (11/12/2026); 3.4 COMPLETED gồm 3.4.4 (12/12/2026, baseline 702; xem docs/19); 3.5 đang thực hiện, 3.5.1 COMPLETED (12/12/2026, baseline 719), 3.5.2 COMPLETED (13/12/2026, baseline 756); 3.5.3a COMPLETED (13/12/2026, baseline 788), 3.5.3b COMPLETED (13/12/2026, baseline 808), 3.5.4a COMPLETED (13/12/2026, baseline 824), 3.5.4b COMPLETED (13/12/2026, baseline 846), 3.5.4 COMPLETED; xem PROJECT_PROGRESS.md).

## Đầu vào đã khóa
- Nghiệp vụ và phạm vi V1/V2: `01_business_analysis.md`.
- Schema: `V1__init.sql` và `V2__fix_approval_rules.sql`, cả hai ĐÃ KHÓA (hash trong PROJECT_PROGRESS.md); giải thích ở `02_database_design.md`. Mọi thay đổi dùng `V3__...` trở đi.
- Duyệt kiểm kê: chỉ cấm người đã từng trực tiếp đếm trong đợt. Duyệt đảo: chỉ cấm người yêu cầu đảo. Cả hai cần MANAGER trở lên. Backend không thêm điều kiện cấm khác.
- Stack: Kotlin + Spring Boot + PostgreSQL 16 + Flyway.
- Môi trường: Windows 10, PowerShell; PostgreSQL trên Docker `smart-inv-pg`, port 5434.

## Cập nhật bàn giao 3.3 (11/12/2026)
Các mục bên dưới là bản bàn giao gốc (06/12); phần đã được quyết định và triển khai nằm ở `PROJECT_PROGRESS.md`, `docs/04` mục 13-22 và `docs/15_phase_3_3_acceptance.md`. Điểm cần nắm khi vào 3.4:
- Đã có: RECEIPT, OPENING, ISSUE (FEFO, ghi lùi, tồn lịch sử), WASTE, `GET /api/documents`, `GET /api/inventory/stock|lots|movements`; idempotency theo `requestId` (actor + loại phiếu + hash), `DeadlockRetry` (3 lượt, 503 `RETRY_LATER`), hợp đồng lỗi RFC 9457 (`errors[]` chỉ ở 422). Baseline `Test-All`: 565 test (3.3 COMPLETED, 11/12/2026).
- Đã có từ 3.4 (3.4 COMPLETED): đảo phiếu, hủy DRAFT, kiểm kê (tạo, đếm, duyệt); tổng kết, ma trận quyền, mã lỗi và bàn giao 3.5 ở `docs/19_phase_3_4_acceptance.md`.
- (Ghi chú lịch sử khi vào 3.4) Chưa có: kiểm kê, đảo phiếu, hủy phiếu DRAFT. Giới hạn cần xử lý (tồn lịch sử khi đảo và kiểm kê, hủy DRAFT, mở rộng loại phiếu của bộ lọc, index; và các điểm cho 3.5) ở `docs/15` mục 7.
- Tái dùng khi viết 3.4: `LotAvailability.CAPS_SQL`, `DeadlockRetry`, khóa tư vấn `si-inv-req:<requestId>`, khóa SKU tăng dần, `LedgerInvariants` và suite `Invariants` (phải vẫn xanh sau mọi đợt ghi kho).
- Câu hỏi 6 (ai hủy DRAFT) và các câu hỏi khác trong bảng dưới vẫn là đề xuất ban đầu; chỉ những mục ghi trong `docs/04` mới là đã duyệt.

## Việc đầu tiên
1. Kiểm tra `git hash-object` của V1, V2 khớp PROJECT_PROGRESS.md và repo đã commit.
2. Chốt các câu hỏi bên dưới.
3. Chạy Flyway (V1, V2) trên một database **trống mới** (đề xuất `smartinv_dev`). Database đã áp V1 bằng psql không có `flyway_schema_history` nên Flyway sẽ từ chối; không dùng lại `smartinv_test`.

## Ràng buộc khi viết Backend
- Biến động kho chỉ đi qua `post_document(doc, actor, request_id, payload_hash)`. Không ghi thẳng `stock_movements`, `stock_balances`.
- Tạo phiếu DRAFT, dòng phiếu và ghi sổ nên nằm trong một transaction (trừ kiểm kê và đảo phiếu vì chờ duyệt).
- Gửi lại request: tra `idempotency_keys` theo `request_id` trước khi tạo phiếu mới. Khóa idempotency gắn cả `document_id`, nên nếu tạo phiếu mới rồi gọi lại cùng `request_id` sẽ nhận SI409. Hai request song song: bên thua rollback rồi đọc lại kết quả.
- `payload_hash` tính từ nội dung đã chuẩn hóa, ổn định giữa các lần gửi.
- Ghi số đếm chỉ qua `record_stocktake_count(doc, lot, actor, qty, request_id, note)`; `actor` lấy từ người đăng nhập. Client giữ nguyên `request_id` khi gửi lại, tạo mới cho mỗi lần đếm. Ghi chú không thuộc idempotency: đổi ghi chú sau khi đã đếm thì sửa `stocktake_lines.note`. Cùng `request_id` khác nội dung luôn là SI409 (HTTP 409).
- Đếm nhiều lô trong một transaction: gọi theo thứ tự SKU id.
- Retry cả transaction khi gặp 40P01.
- Ghi chú không thuộc idempotency của `record_stocktake_count`; mã lỗi cùng `request_id` khác nội dung luôn là SI409.
- Đọc `02_database_design.md`, mục "Backend phải tự lo" và "Ghi nhận đếm".

## Giới hạn kế thừa từ giai đoạn 02
- Flyway chưa chạy; chưa tách role ứng dụng; chưa có test deadlock nhiều SKU, tải cao, hai người cùng đếm một lô.
- Người đếm bị ghi đè trước V2 không khôi phục được.
- Danh sách đầy đủ ở `02_database_design.md`.

## Ánh xạ lỗi (đề xuất)
| SQLSTATE | HTTP |
|---|---|
| SI001, SI005, SI409 | 409 |
| SI002 | 403 |
| SI003, SI004 | 422 |
| 23514 `ck_balance_non_negative` | 409 (không đủ tồn) |
| 23514 khác | 422 |
| 23505 | 409 |

## Câu hỏi cần chốt (kèm mặc định đề xuất, CHƯA được duyệt; chốt một lần ở đầu giai đoạn 03)
| # | Câu hỏi | Đề xuất |
|---|---|---|
| 1 | Xác thực | JWT truy cập 8 giờ, không refresh token; kiểm tra `is_active`, vai trò từ DB mỗi request. Không cần migration |
| 2 | Truy cập dữ liệu | Spring Data JPA cho danh mục; JdbcClient cho ghi sổ và truy vấn tồn. Hibernate chỉ `validate`, không tự sinh schema |
| 3 | Công cụ | JDK 21, Gradle Kotlin DSL, bản Spring Boot ổn định tại lúc khởi tạo |
| 4 | Role DB | Flyway chạy bằng role sở hữu; ứng dụng chạy bằng `smartinv_app`. Tạo role ngoài Flyway, cấp quyền bằng migration mới (số phiên bản kế tiếp sau V2) |
| 5 | Tài khoản OWNER đầu tiên | Tạo lúc khởi động từ biến môi trường khi bảng người dùng trống; không đưa mật khẩu vào migration |
| 6 | Ai được hủy phiếu DRAFT | Người tạo hoặc MANAGER trở lên |
| 7 | H trong công thức Q_max | Dùng cột `skus.shelf_life_days`; cần xác nhận vì tên cột khác định nghĩa H |
| 8 | Test tích hợp | Testcontainers với PostgreSQL 16 (cần Docker đang chạy) |

## Đợt triển khai đề xuất
| Đợt | Nội dung | Nghiệm thu |
|---|---|---|
| 3.1 | Khung dự án, cấu hình, Flyway, role DB | `.\gradlew.bat build` qua; Flyway áp V1, V2 trên DB trống; khởi động lại không lỗi checksum |
| 3.2 | Đăng nhập, phân quyền, người dùng, danh mục | Test theo bảng quyền |
| 3.3 | Nhập, xuất (FEFO), hủy, tồn đầu; idempotency; ánh xạ lỗi | Test xuất âm, gửi lại, hai request song song qua API |
| 3.4 | Kiểm kê, đảo phiếu | Test người đếm tự duyệt, người tạo đợt không đếm được duyệt, người yêu cầu đảo tự duyệt, đếm lại, biến động hồi tố |
| 3.5 | Cảnh báo, gợi ý nhập, đơn đã đặt, nhật ký, import CSV | Ví dụ mục 4.5 ra Q = 24.000, ngày còn lại 3,5 |

Mỗi đợt giao mã kèm lệnh chạy; chỉ đánh dấu COMPLETED khi chủ dự án xác nhận.

## Câu mở đầu cho đoạn chat mới
> Bắt đầu giai đoạn 03 Backend. Đọc PROJECT_PROGRESS.md và 03_backend_handover.md, rồi hỏi mình chốt các câu hỏi trước khi viết mã.
