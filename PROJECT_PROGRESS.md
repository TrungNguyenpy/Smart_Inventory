# Smart Inventory — PROJECT_PROGRESS

Cập nhật: 18/12/2026 (**Phase 4.4 COMPLETED 100%** 18/12/2026, `docs/65`; **Phase 4.5** (Kiểm kê, Đảo phiếu, Hủy phiếu nháp): kế hoạch `docs/66` đã duyệt 18/12/2026, **4.5a COMPLETED local 18/12/2026** (`docs/67`, baseline Web 640 unit / 162 E2E, Backend 859); **4.5b COMPLETED local 18/12/2026** (`docs/68`, `docs/69`, baseline Web 673 unit / 181 E2E, Backend 859); **4.5c COMPLETED local 19/12/2026** (`docs/70`, `docs/71`, baseline Web 714 unit / 197 E2E, Backend 859); **4.5d COMPLETED local 19/12/2026** (`docs/72`, `docs/73`, baseline Web 784 unit / 209 E2E, Backend 859); **4.5e COMPLETED local 19/12/2026** (`docs/74`, `docs/75`, baseline Web 833 unit / 221 E2E, Backend 859); **Phase 4.3 COMPLETED 100%**, `docs/53`; Phase 4.4: kế hoạch `docs/54` đã duyệt 17/12/2026; 4.4a Số chính xác (O4) COMPLETED local (`docs/55`, commit `161b481`, baseline 505 unit / 104 E2E, Backend 859; commit nghiệm thu `6ed4ab6`, đã push); 4.4b Nhập kho COMPLETED local (`docs/57`, commit `88d3009`, baseline 540 unit / 115 E2E, Backend 859); bảo trì công cụ kiểm thử, cải tiến B `-Spec`: COMPLETED; 4.2c COMPLETED, giai đoạn 4.2 hoàn tất; 4.2b COMPLETED; 3.5.5a COMPLETED, baseline Test-All 859; 3.5.5b COMPLETED; GIAI ĐOẠN 3.5 và GIAI ĐOẠN 03 BACKEND COMPLETED, baseline Test-All 859; giai đoạn 3.3 COMPLETED, baseline 565 test; giai đoạn 3.4 Stocktake & Reversal: 3.4.1 Reversal & Document Lifecycle COMPLETED, baseline Test-All 601; 3.4.2 Stocktake Foundation & Counting COMPLETED, baseline Test-All 642; 3.4.3 Stocktake Approval & Posting COMPLETED, baseline Test-All 676; 3.4.4 Integration & Acceptance COMPLETED, baseline Test-All 702; giai đoạn 3.4 COMPLETED; 3.5 đang thực hiện: 3.5.1 Inventory Alerts COMPLETED, baseline Test-All 719; 3.5.2 Replenishment Suggestions COMPLETED, baseline Test-All 756; 3.5.3a Expected Orders Foundation & V4 COMPLETED, baseline Test-All 788; 3.5.3b COMPLETED, baseline Test-All 808; 3.5.4a COMPLETED, baseline Test-All 824; 3.5.4b Import CSV COMPLETED, baseline Test-All 846; 3.5.4 COMPLETED)

| Giai đoạn | Trạng thái |
|---|---|
| 01 Business Analysis | COMPLETED (chủ dự án duyệt 05/12/2026) |
| 02 Database Design | COMPLETED 100% (chủ dự án nghiệm thu 06/12/2026 trên Docker local; commit `9ee0c79`, đóng giai đoạn `ae5e18d`) |
| 03 Backend | COMPLETED (chủ dự án nghiệm thu 3.5.5b và đóng Backend 14/12/2026; baseline Test-All 859). Gồm đợt 3.1-3.5; chi tiết ở bảng "Đợt triển khai" bên dưới |
| 04 Admin Web | ĐANG THỰC HIỆN: 4.1 Admin Web Foundation COMPLETED (4.1a-4.1d, chủ dự án nghiệm thu 14/12/2026); 4.2a Tồn kho COMPLETED (chủ dự án nghiệm thu 14/12/2026); 4.2b Chứng từ COMPLETED (chủ dự án nghiệm thu 15/12/2026); 4.2c Cảnh báo và Tổng quan COMPLETED (chủ dự án nghiệm thu 15/12/2026; kế hoạch `docs/39`, hướng dẫn `docs/40`); giai đoạn 4.2 hoàn tất; đợt bảo trì công cụ kiểm thử (cải tiến B, `-Spec`) COMPLETED (chủ dự án nghiệm thu 15/12/2026), không thuộc phạm vi nghiệp vụ 4.3; 4.3 Danh mục và Quản trị: kế hoạch đã duyệt 15/12/2026 (`docs/42`, `docs/43`); 4.3a Nền tảng form và Nhà cung cấp COMPLETED (chủ dự án nghiệm thu 15/12/2026; hướng dẫn `docs/44`); 4.3b COMPLETED local 16/12/2026 (`docs/45`, `docs/46`); 4.3c COMPLETED local 17/12/2026 (`docs/47`, `docs/48`); 4.3d COMPLETED local 17/12/2026 (`docs/49`, `docs/50`); 4.3e COMPLETED 17/12/2026 (`docs/51`, `docs/52`); **Phase 4.3 COMPLETED 100%** (CI #54, Web CI #26 xanh trên `25b6eaa`; hồ sơ đóng `docs/53`); Phase 4.4 Ghi kho: **COMPLETED 100% 18/12/2026** (4.4a-4.4f; commit nghiệm thu `f624d29`, `CI` #62 và `Web CI` #34 xanh; hồ sơ `docs/65`; còn mở S1, S2 chặn production); Phase 4.5 Kiểm kê, Đảo phiếu, Hủy phiếu nháp: ĐANG THỰC HIỆN (kế hoạch `docs/66` đã duyệt 18/12/2026; 4.5a COMPLETED local 18/12/2026 `docs/67`; 4.5b COMPLETED local 18/12/2026 `docs/69`; 4.5d COMPLETED local 19/12/2026 `docs/73`; 4.5e COMPLETED local 19/12/2026 `docs/75`; 4.5f và 4.5S chưa làm) |
| 05 Mobile | CHƯA CHỐT |

Phạm vi V1/V2: giữ nguyên theo `docs/01_business_analysis.md` mục 1.
Repo: https://github.com/TrungNguyenpy/Smart_Inventory (nhánh `main`).

## Migration đã khóa

| File | Git blob | Commit nghiệm thu |
|---|---|---|
| `backend/src/main/resources/db/migration/V1__init.sql` | `a86ffa03609b45e5a71440424e30c97ee38fc534` | `fb8f905` |
| `backend/src/main/resources/db/migration/V2__fix_approval_rules.sql` | `10150924f917100f107022daafa7743c64ca266e` | `9ee0c79` |
| `backend/src/main/resources/db/migration/V3__app_role_and_grants.sql` | `7b464b3a8e8ee97f0228614b964a44a7bf6d4651` (chủ dự án đã đối chiếu trên Windows 07/12/2026: KHÓA) | `03b3b2c` (nội dung không đổi ở `e907d61`) |

- Ngày khóa V2: 06/12/2026.
- SHA256 V2: `997b841d4d527b9029823299a0e0fbcb951a16ffd3ece8ea0fb3b08de0420edf`.
- Không sửa, không đổi tên các migration đã khóa (V1, V2; V3 sau khi đối chiếu hash). `ops\Verify-MigrationHashes.ps1` kiểm cả V1, V2, V3 (V3: git blob và SHA-256 `bdc95680fbc71c1d8d8f2047442bffbce9c5411d78af15f13d4a9e7aa30cb1ba`). V4 khóa từ 13/12/2026 (git blob `e91508715ea20a53c86057c37601cb718744d527`, SHA-256 `1e902bf41676400c119e1b8126e0cd4ba8b7c055e805c043340abf9a751a587f`).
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
| 3.1 | Khung dự án, cấu hình, Flyway, role DB | COMPLETED (chủ dự án nghiệm thu 07/12/2026; build + 53 test qua trên Windows; commit `03b3b2c`) |
| 3.2 | Đăng nhập, phân quyền, người dùng, danh mục | Kế hoạch được duyệt 07/12/2026 (D1-D5 ở `docs/04` mục 13), không cần V4. 3.2.1 Foundation Cleanup & Authentication: COMPLETED (nghiệm thu 07/12/2026; build + 115 test PASSED trên Windows; API thật PASS). 3.2.2 User Management & Authorization: COMPLETED (nghiệm thu 08/12/2026; build + 131 test PASSED trên Windows; API thật PASS). 3.2.3 Master Data: COMPLETED (nghiệm thu 08/12/2026; build + 150 test PASSED trên Windows; API thật PASS). 3.2.4 Test Automation & Integration Acceptance: COMPLETED (nghiệm thu 08/12/2026; `Test-All.ps1` 250 test PASS trên Windows; CI xanh) |
| 3.3 | Nhập, xuất (FEFO), hủy, tồn đầu; idempotency | Kế hoạch được duyệt 09/12/2026 (chia 3.3.1-3.3.4). 3.3.1 Inventory Foundation & Inbound: COMPLETED (chủ dự án nghiệm thu 09/12/2026; Test-All 337/337 PASS). 3.3.2 Outbound & FEFO: COMPLETED (chủ dự án nghiệm thu 10/12/2026; Test-All 425/425 PASS). 3.3.3 Waste, Document Lifecycle & Inventory Queries: COMPLETED toàn bộ (chủ dự án nghiệm thu 11/12/2026; baseline mới Test-All 539 test), kế hoạch được duyệt 11/12/2026, chia 3.3.3a (WASTE, COMPLETED: chủ dự án nghiệm thu 11/12/2026; Test-All 489/489 PASS) -> 3.3.3b (danh sách phiếu `GET /api/documents`, COMPLETED: chủ dự án nghiệm thu 11/12/2026; Test-All 512/512 PASS) -> 3.3.3c (`/api/inventory/*`, COMPLETED: chủ dự án nghiệm thu 11/12/2026; Test-All 539/539 PASS); 3.3.4 Integration & Acceptance: COMPLETED (chủ dự án nghiệm thu 11/12/2026; Test-All 565/565 PASS). GIAI ĐOẠN 3.3 COMPLETED (chủ dự án xác nhận 11/12/2026); baseline mới 565 test |
| 3.4 | Kiểm kê, đảo phiếu | Quyết định D1-D8 đã duyệt 11/12/2026. 3.4.1 Reversal & Document Lifecycle: COMPLETED (chủ dự án nghiệm thu 12/12/2026; Test-All 601/601 PASS). 3.4.2 Stocktake Foundation & Counting: COMPLETED (chủ dự án nghiệm thu 12/12/2026; Test-All 642/642 PASS). 3.4.3 Stocktake Approval & Posting: COMPLETED (chủ dự án nghiệm thu 12/12/2026; Test-All 676/676 PASS, runId 20261212-203554-d8b3). 3.4.4 Integration & Acceptance: COMPLETED (chủ dự án nghiệm thu 12/12/2026; Test-All 702/702 PASS, runId 20261212-215341-b95b; commit `853f1ab`). GIAI ĐOẠN 3.4 COMPLETED |
| 3.5 | Cảnh báo, gợi ý nhập, đơn đã đặt, nhật ký, import CSV | Kế hoạch và QĐ1-QĐ10 được duyệt 12/12/2026 (`docs/04` mục 27). 3.5.1 Inventory Alerts: COMPLETED (chủ dự án nghiệm thu 12/12/2026; Test-All 719/719 PASS, runId 20261212-232137-0731). 3.5.2 Replenishment Suggestions: COMPLETED (chủ dự án nghiệm thu 13/12/2026; Test-All 756/756 PASS, runId 20261213-103840-35ee). 3.5.3a Expected Orders Foundation & V4: COMPLETED (chủ dự án nghiệm thu 13/12/2026; Test-All 787/787 PASS, runId 20261213-151757-7185; sau khóa hash V4: 788/788). 3.5.3b: COMPLETED (chủ dự án nghiệm thu 13/12/2026; Test-All 808/808 PASS, runId 20261213-160841-259e). 3.5.4a Audit Log: COMPLETED (chủ dự án nghiệm thu 13/12/2026; Test-All 824/824 PASS, runId 20261213-163535-c6ba). 3.5.4b Import CSV: COMPLETED (chủ dự án nghiệm thu 13/12/2026; Test-All 846/846 PASS, runId 20261213-202910-9e74); 3.5.4 COMPLETED. 3.5.5a Integration tests: COMPLETED (chủ dự án nghiệm thu 14/12/2026; Test-All 859/859 PASS, runId 20261214-112251-41c8). 3.5.5b Tài liệu đóng Backend: COMPLETED (chủ dự án nghiệm thu 14/12/2026). GIAI ĐOẠN 3.5 COMPLETED |

### Đã kiểm thử và chưa kiểm thử (giai đoạn 03)
Kết quả thực tế do chủ dự án chạy trên Windows 10, JDK Temurin 21.0.12, Docker 29.9.2, PostgreSQL 16 (07/12/2026):
- `gradlew clean build` (qua `ops\Test-Backend.ps1`): BUILD SUCCESSFUL, 53 test, 0 fail (chủ dự án báo 53 test, build thành công; sau patch 05 không còn test bị JUnit bỏ qua).
- Backend chạy trên `smartinv_dev` (cổng 8081 vì 8080 bị tiến trình khác chiếm): Flyway V1, V2, V3 đều `success`; khởi động lại lần hai "validated 3 migrations", không lỗi checksum; `/actuator/health` UP; `/api/anything` trả 401 `application/problem+json` có `requestId` trùng header `X-Request-Id`.
- Hash V1/V2 khớp trước và sau mọi bước (`ops\Verify-MigrationHashes.ps1`).
- Bộ phiên bản đã dùng thành công: Spring Boot 4.2.0, Kotlin plugin 2.4.21, Gradle 9.7.0, JDK 21. SHA-256 bản phân phối và `gradle-wrapper.jar` (`7a9ce74c...2c5d`) khớp trang gradle.org/release-checksums mục 9.7.0 (chủ dự án đối chiếu 07/12/2026).
- Lỗi phát hiện và đã sửa khi chạy thật: (1) `by settings` trong khối `plugins {}` không biên dịch ở Gradle 9.7.0, chuyển sang `pluginManagement` (patch 02); (2) V3 mục 1e từ chối migrate database thứ hai của cùng cluster vì `CONNECT` của app trên database khác, sửa theo phương án A đã duyệt, thêm 2 test (patch 03); (3) một ca `RoleIsolationIT` dùng role `postgres` không tồn tại trong container (lỗi của test, patch 04); (4) hai test `V3ProvisioningIT` bị JUnit bỏ qua vì trả về giá trị (patch 05).
- `V3` cũng đã chạy thử bằng psql trên PostgreSQL 16.15 Linux sau khi sửa: 44 ca ma trận lỗi và 3 kịch bản x 60 ca smoke qua (`tests/v3-linux-reference/`, chỉ để tham khảo).

Các cảnh báo biên dịch tồn đọng của 3.1 (cú pháp đọc property trong `settings.gradle.kts`, cờ `-Xannotation-default-target`, `HttpStatus.UNPROCESSABLE_ENTITY`) được xử lý ở 3.2.1 (xem bên dưới; chờ xác nhận bằng build thật).

## Patch đợt 3.1 đã giao
- Patch 01: requestId (filter + MDC + body lỗi + log), `ops/preflight.ps1`, `.kotlin/` trong `.gitignore`, bộ phiên bản mới.
- Patch 02: `pluginManagement` trong `settings.gradle.kts`.
- Patch 03: V3 mục 1e cho cluster nhiều database.
- Patch 04: ca `SET SESSION AUTHORIZATION` trong `RoleIsolationIT`.
- Patch 05: `withCluster` trả `Unit` để JUnit chạy đủ test.
- Patch 06: tài liệu này và `.env.local.example`.

### Đợt 3.2.1 (07/12/2026): COMPLETED
- Dọn dẹp 3.1: `providers.gradleProperty(...)` thay `by settings`; bỏ cờ `-Xannotation-default-target`; `HttpStatus.UNPROCESSABLE_CONTENT` thay `UNPROCESSABLE_ENTITY` (vẫn 422, bảng SQLSTATE không đổi); `SERVER_PORT` trong `.env.local.example` và `backend/README.md`; `.gitattributes` giữ LF cho `.env.local.example`; V3 trong `Verify-MigrationHashes.ps1`.
- Mới: JWT HS256 (Nimbus), Spring Security stateless, BCrypt, bootstrap OWNER (khóa tư vấn), `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/change-password`, giới hạn đăng nhập, `AuditService`, `UserAdminLock` (khóa tư vấn + kiểm tra lại actor), 422 `VALIDATION_FAILED`.
- Nghiệm thu trên Windows (chủ dự án xác nhận 07/12/2026): `Test-Backend.ps1` BUILD SUCCESSFUL, 115 test PASSED (53 cũ + 62 mới), 0 fail, 0 skipped; hash V1/V2/V3 khớp trước và sau build.
- API thật PASS: bootstrap OWNER, login/JWT/`/me`, 401, 429 + `Retry-After`, RFC 9457 + `requestId`, đổi mật khẩu 204 (mật khẩu cũ bị từ chối, mới đăng nhập được), BCrypt và `audit_log` đúng; xóa ba biến `SI_BOOTSTRAP_OWNER_*` rồi khởi động lại: health UP, không thêm OWNER, không audit trùng.
- Sửa trong lúc nghiệm thu: `com.nimbusds:nimbus-jose-jwt` không có phiên bản trong BOM, đã chuyển sang `org.springframework.security:spring-security-oauth2-jose`.
- Giới hạn đã biết (giữ cho 3.2.2 trở đi): không thu hồi từng token; đổi mật khẩu không vô hiệu token cũ (tối đa 8 giờ, khóa tài khoản chặn ngay); bộ đếm đăng nhập trong bộ nhớ, mỗi instance riêng; đăng nhập sai chưa ghi audit; DB có user nhưng không có OWNER hoạt động thì bootstrap không khôi phục.

### Đợt 3.2.2 (08/12/2026): COMPLETED
- Mới: `GET/POST /api/users`, `GET/PATCH /api/users/{id}`, `PUT /api/users/{id}/role`, `POST /api/users/{id}/deactivate|activate|reset-password`; chỉ OWNER; luật OWNER cuối cùng (409 `LAST_OWNER`); audit `CREATE/UPDATE/CHANGE_ROLE/DEACTIVATE/ACTIVATE/RESET_PASSWORD`, thao tác lặp là no-op không audit lần hai. Bảng API ở `docs/04` mục 14 (dựng lại vì bảng của kế hoạch đã duyệt không nằm trong repo; cần chủ dự án đối chiếu).
- Test mới: `UserManagementIT` (12), `LastOwnerRaceIT` (2), `UserAdminServiceTest` (2).
- Nghiệm thu trên Windows (chủ dự án xác nhận 08/12/2026): `Test-Backend.ps1` BUILD SUCCESSFUL, 131 test PASSED (115 cũ + 16 mới), 0 fail, 0 skipped; hash V1/V2/V3 khớp. Lần chạy đầu 130/131: một test sai kỳ vọng (Bean Validation chặn trường trống trước service), đã sửa test, code sản phẩm không đổi.
- API thật PASS: tạo, danh sách, xem, đổi tên, đổi vai trò, khóa, mở lại, đặt lại mật khẩu; OWNER cuối cùng trả 409; STAFF/MANAGER 403; không token 401; khóa tài khoản làm token cũ 401 ngay, mở lại được; đổi vai trò có hiệu lực ngay trên token cũ; audit đúng, không trùng, không chứa mật khẩu hay hash.
- Bốn quyết định API ở `docs/04` mục 14 đã được chủ dự án duyệt: `PATCH` chỉ đổi họ tên; `PUT /role` đổi vai trò; tự đặt lại mật khẩu bị từ chối (422); cho phép đặt lại mật khẩu tài khoản đang bị khóa.
- Hướng dẫn và checklist: `docs/07_batch_3_2_2_integration_guide.md`.
- Không có V4; V1/V2/V3 không đổi.

### Đợt 3.2.3 (08/12/2026): COMPLETED (chủ dự án nghiệm thu 08/12/2026)
- Mới: địa điểm chỉ đọc (`/api/locations`); NCC (`/api/suppliers`: danh sách, xem, tạo, `PUT`, khóa, mở); SKU (`/api/skus`: danh sách, xem, tạo, `PUT`, khóa, mở) và đơn vị (`GET/POST /api/skus/{id}/units`). Đọc: mọi vai trò (D5). Ghi: OWNER, MANAGER. D1: tạo SKU sinh luôn đơn vị gốc `factor = 1`. Bảng API và các mặc định ở `docs/04` mục 15 đã được chủ dự án duyệt 08/12/2026 (bảng được dựng lại vì bảng của kế hoạch không nằm trong repo).
- JPA cho `suppliers`, `skus`, `sku_units` (đúng quyết định ở `docs/04` mục 2); đọc bằng JdbcClient; audit `SUPPLIER`/`SKU`.
- Test mới (19): `SupplierApiIT` (6), `SkuApiIT` (10), `SkuPolicyTest` (3). Kết quả trên Windows (chủ dự án báo): 150/150 PASSED, 0 fail, 0 skipped; hash V1/V2/V3 khớp.
- API thật đã thử tay: địa điểm, NCC, SKU (tạo, sửa, khóa, mở), đơn vị (`factor = 1` trả 422), 409/422, STAFF đọc được và ghi bị 403, MANAGER ghi được, không token 401, audit đúng. Chỉ có test tự động chứng minh (chưa thử tay): NCC đã khóa không gán mới (422), tạo song song cùng mã SKU, `PUT` không đổi mã/đơn vị gốc/cờ hạn.
- Quyết định đã duyệt: `PUT` thay toàn bộ trường sửa được (trường tùy chọn thiếu hoặc null là xóa); địa điểm chỉ đọc; tên NCC so khớp chính xác sau khi cắt khoảng trắng; thêm đơn vị cho SKU đang khóa được phép; audit cho NCC và SKU; mã SKU chữ hoa, mã đơn vị chữ thường.
- Chữ "Kho chÃnh" khi gọi bằng `Invoke-RestMethod` là do PowerShell 5.1 đọc JSON không kèm charset theo ISO-8859-1. Đã xác minh DB lưu đúng UTF-8 (`4b686f206368c3ad6e68`) và Backend trả đúng ("Kho chính"). Không đổi code.
- Không có V4; V1/V2/V3 không đổi.

### Đợt 3.2.4 (08/12/2026): COMPLETED (chủ dự án nghiệm thu 08/12/2026)
- Mới: `ops\Test-All.ps1` (một lệnh nghiệm thu), `ops\Test-Api.ps1`, `ops\New-BuildStamp.ps1`, `ops\tests\*` (TestKit, BuildStamp, E2eEnv, 8 suite), `.github/workflows/ci.yml`. Sửa nhỏ: `Initialize-DevDatabase.ps1` (thêm `-FromProcessEnv`), `Verify-MigrationHashes.ps1` (đường dẫn portable).
- Mỗi lần chạy có runId, container PostgreSQL 16 dùng một lần, Backend cổng ngẫu nhiên (không 8081), báo cáo JSON + JUnit trong `ops\reports\<runId>\`, hash V1-V3 kiểm trước và sau.
- Nghiệm thu: `.\ops\Test-All.ps1` trên Windows 250 test PASS (156 Unit gồm 150 Gradle, 94 API/DB), mã thoát 0. Đã kiểm: chạy lặp, `-Suite` sai (mã 1), timeout (FAIL, dọn sạch), `-SkipBuild` với nguồn đã đổi (FAIL), Ctrl+C giữa chừng (dọn sạch), `-CleanupStale` xóa container của lần chạy đã chết, chạy song song với Backend dev 8081. GitHub Actions run #1 (commit `01f7333`) xanh, 3m28s.
- Lưu ý: `-CleanupStale` chỉ chạy khi nhóm test cần Backend (không có tác dụng với `-Suite Migration`/`Unit`); đóng cửa sổ hoặc kill tiến trình thì không tự dọn, dùng `-CleanupStale`.
- Hướng dẫn, danh sách test, tiêu chí nghiệm thu: `docs/09_batch_3_2_4_integration_guide.md`.
- Không có V4; V1/V2/V3 không đổi.

### Đợt 3.3.1 (09/12/2026): COMPLETED (chủ dự án nghiệm thu 09/12/2026)
- Mới: `POST /api/receipts/preview`, `POST /api/receipts`, `POST /api/openings` (OWNER, MANAGER), `GET /api/documents/{id}`; idempotency theo `requestId` (hash giữ thứ tự dòng, kiểm actor/loại phiếu/occurredAt), lô bất biến, xác nhận số lượng lớn, ẩn `unitCost` với STAFF, retry deadlock cả transaction, đọc lại quyền sau khi chờ khóa. Quyết định ở `docs/04` mục 17; hướng dẫn ở `docs/10_batch_3_3_1_integration_guide.md`.
- Test mới: 74 Gradle (36 unit + 37 IT + 1) và 12 E2E; `MinUnitTests` 150 -> 224. Kết quả chủ dự án báo 09/12/2026 trên Windows: `.\ops\Test-All.ps1` 337/337 PASS (Gradle 224, E2E `Receipts` 12/12), mã thoát 0.
- Sửa trong lúc chạy thật: (1) `InboundApiIT` preview thiếu `expiryDate` (lỗi test); (2) 21 IT cũ đỏ do hết kết nối PostgreSQL vì mỗi ApplicationContext giữ pool 10, đã giới hạn pool test (`AppTestSupport.kt`: tối đa 8, idle 1); (3) `bootJar` báo không tìm thấy lớp main (chập chờn, chưa rõ nguyên nhân gốc), đã chỉ định `springBoot.mainClass` tường minh trong `build.gradle.kts`; (4) E2E STAFF vào `/api/openings` trả `FORBIDDEN` (SecurityConfig), đã sửa kỳ vọng.
- Đã chốt (09/12/2026): (1) D7: OPENING dành cho MANAGER trở lên, không thêm giới hạn số lần theo SKU ngoài BA và DB; (2) STAFF gửi `unitCost` trên lô đã tồn tại -> 422 `UNIT_COST_NOT_ALLOWED`; (3) FEFO xuất lùi ngày: loại lô có biến động đầu tiên sau `occurredAt`, xét hạn theo Asia/Ho_Chi_Minh. ĐIỀU KIỆN TRƯỚC 3.3.2: làm rõ nguy cơ xuất vượt lượng tồn tại thời điểm nghiệp vụ khi phân bổ theo tồn hiện tại (lô có thể đã nhận thêm hàng sau `occurredAt` khi dùng lại lô), và chốt cách tính tồn theo thời điểm.
- Chênh lệch số test: dự kiến 336 (250 + 74 + 12), thực tế 337. Test mới đúng 86 (Gradle 150 -> 224 = +74; Receipts +12); chênh 1 nằm ở nền 250 của 3.2.4 (các dòng không phải Gradle hiện là 95, ghi chú 3.2.4 ghi 94), không phải test thêm của 3.3.1. Chưa đối chiếu với báo cáo 3.2.4 gốc.
- Nguyên nhân `bootJar` không tìm thấy lớp main: CHƯA XÁC ĐỊNH (chập chờn; `gradlew bootJar` riêng thì qua). Đã né bằng `springBoot.mainClass` tường minh; theo dõi nếu lặp lại.
- Không có V4; V1/V2/V3 không đổi.

### Đợt 3.3.2 (10/12/2026): COMPLETED
- Mới: `POST /api/issues/preview`, `POST /api/issues` (mọi vai trò; chỉ định lô = FEFO override, MANAGER trở lên + lý do). Tồn lịch sử theo lô (phương án A), phân bổ FEFO tách dòng nhiều lô, nhiều dòng cùng SKU không lấy trùng, `INSUFFICIENT_STOCK` và `INSUFFICIENT_STOCK_AT_TIME`, audit `FEFO_OVERRIDE` cùng transaction, idempotency như nhập kho. Quyết định ở `docs/04` mục 18; hướng dẫn ở `docs/11_batch_3_3_2_integration_guide.md`.
- Test mới: 77 Gradle (39 unit thuần + 37 IT + 1 đối chiếu SQL) và 11 E2E (`Issues`, Order 82); `MinUnitTests` 224 -> 301; `Test-All.ps1` 425 (337 + 77 + 11).
- Nghiệm thu (chủ dự án chạy trên Windows, 10/12/2026): `.\ops\Test-All.ps1` 425/425 PASS, 0 FAIL, 0 SKIP, mã thoát 0. Gradle 301 test; suite Unit 307/307 PASS; `Issues` E2E 11/11 PASS; toàn bộ 337 test cũ vẫn PASS; Migration và Cleanup PASS, hash V1/V2/V3 khớp. Ghi chú: một lần chạy trung gian có 1 FAIL do lỗi script test (`Get-Actor 'OWNER'`, đã sửa thành `Get-OwnerToken`), và một lần Build lỗi do thư mục build hỏng, không do mã nguồn; lần chạy cuối xanh.
- Giới hạn: kiểm tra tồn tại thời điểm nghiệp vụ chỉ ở Backend; người có quyền SQL trực tiếp vẫn có thể xuất lùi làm tồn âm tại thời điểm nghiệp vụ (DB chỉ chặn tồn hiện tại âm).
- Không có V4; V1/V2/V3 không đổi; hành vi nhập kho không đổi (chỉ thêm một overload `IdempotencyService.verify` theo `doc_type` dạng chuỗi).

### Đợt 3.3.3a (11/12/2026): COMPLETED
- Mới: `POST /api/wastes/preview`, `POST /api/wastes` (mọi vai trò). Mọi dòng chỉ định đích danh lô; bắt buộc `reason` 3-200 ký tự (lưu ở `documents.reason`); STAFF được chỉ định lô, không có quyền/lý do FEFO override và không ghi audit `FEFO_OVERRIDE`; lô hết hạn và SKU vô hiệu vẫn hủy được; tồn lịch sử theo lô, nhiều dòng cùng lô dùng chung tồn, `INSUFFICIENT_STOCK` / `INSUFFICIENT_STOCK_AT_TIME`; idempotency như nhập/xuất (loại phiếu `WASTE` nằm trong hash); hủy không tính vào tiêu thụ `d`. Quyết định, bảng API chính thức và quy ước hạn dùng cho 3.3.3c ở `docs/04` mục 19; hướng dẫn ở `docs/12_batch_3_3_3a_integration_guide.md`.
- Thay đổi phạm vi (chủ dự án duyệt 11/12/2026): endpoint hủy phiếu DRAFT chuyển sang 3.4 vì chưa có nghiệp vụ lưu nháp (mọi phiếu ghi sổ trong một transaction). Nhóm `/api/inventory/*` thuộc 3.3.3c; bảng API chính thức nằm ở `docs/04` mục 19, không có contract thứ hai.
- Test mới: 53 Gradle (18 unit thuần: `WasteRequestParserTest` 8, `WastePayloadTest` 5, `WasteAllocationTest` 5; 35 IT: `WasteApiIT` 18, `WasteIdempotencyIT` 7, `WasteGuardsIT` 5, `WasteConcurrencyIT` 5) và 11 E2E (`Wastes`, Order 83); `MinUnitTests` 301 -> 354; `Test-All.ps1` 489 (425 + 53 + 11) và suite Unit 360 (307 + 53).
- Nghiệm thu (chủ dự án chạy trên Windows, 11/12/2026): `.\ops\Test-All.ps1` 489/489 PASS, 0 FAIL, 0 SKIP, mã thoát 0. Gradle 354 test; suite Unit 360/360 PASS; `Wastes` E2E 11/11 PASS; `Issues` 11/11, `Receipts` 12/12 và toàn bộ 425 test cũ vẫn PASS; Migration và Cleanup PASS, hash V1/V2/V3 khớp. Ghi chú: một lần chạy trước dừng ở Preflight vì Docker Desktop chưa bật (không do mã nguồn); lần chạy sau xanh.
- Không đổi hành vi RECEIPT, OPENING, ISSUE: chỉ thêm tham số `allowExpiredLots` (mặc định `false`) vào `OutboundSupport.plan` và đổi hai hàm của `IssueRequestParser` từ `private` sang `internal`. Không có V4; V1/V2/V3 không đổi.
- Giới hạn: giữ nguyên ghi chú của 3.3.2 (kiểm tra tồn lịch sử chỉ ở Backend); không có mã lý do hủy có cấu trúc.

### Đợt 3.3.3b (11/12/2026): COMPLETED
- Mới: `GET /api/documents` (mọi vai trò): lọc `type`/`status` nhiều giá trị (phân tách bằng dấu phẩy), `from`/`to` theo ngày Asia/Ho_Chi_Minh, `skuId`, `lotId` (cùng có thì khớp trên CÙNG một dòng phiếu), `createdBy`; `page` từ 0, `size` 1-100 (mặc định 20); sắp xếp cố định `occurred_at DESC, id DESC`; item có `lineCount`, không có `totalBaseQty`, giá nhập hay dòng hàng. COUNT và trang dùng chung một WHERE; 2 truy vấn mỗi lần, không N+1; SKU vô hiệu còn tồn không bị loại. Quyết định, tham số và giới hạn ở `docs/04` mục 20; hướng dẫn ở `docs/13_batch_3_3_3b_integration_guide.md`.
- Ghi nhận mở rộng: bộ lọc `type` thêm `STOCKTAKE` và `REVERSAL` khi triển khai 3.4 (hiện bị từ chối 422).
- Test mới: 17 Gradle (8 unit thuần `DocumentListParserTest`; 9 IT `DocumentListApiIT`, database `si_doclist`) và 6 E2E (`Documents`, Order 84); `MinUnitTests` 354 -> 371. `Test-All.ps1` 512 (489 + 17 + 6) và suite Unit 377 (360 + 17).
- Nghiệm thu (chủ dự án chạy trên Windows, 11/12/2026): `.\ops\Test-All.ps1` 512/512 PASS, 0 FAIL, 0 SKIP, mã thoát 0 (runId 20261211-191557-94e3). Gradle 371 test; suite Unit 377/377; `Documents` E2E 6/6; 489 test cũ vẫn PASS; Migration và Cleanup PASS. Quá trình: lần 1 có 3 fail (ca `order` của `DocumentListApiIT`: kỳ vọng `page` sai trong test mới; hai ca `WasteApiIT` `SKU_CODE_TAKEN`: lỗi chập chờn có sẵn của `InboundTestKit`, đã đổi sang bộ đếm chung toàn JVM); lần 2 Gradle xanh, 2 ca E2E `Documents` lỗi script (`Get-Actor 'OWNER'`, sửa bằng `Get-OwnerToken`); lần 3 xanh. Không lỗi nào ở mã `GET /api/documents`.
- Không đổi hành vi RECEIPT, OPENING, ISSUE, WASTE; không V4; V1/V2/V3 không đổi.
- Giới hạn: `documents` chưa có index cho `occurred_at`/`created_by`; phân trang OFFSET (xem `docs/04` mục 20).

### Đợt 3.3.3c (11/12/2026): COMPLETED
- Mới (chỉ đọc, mọi vai trò): `GET /api/inventory/stock` (tồn theo SKU: `quantity`, `expiredQty`, `nearExpiryQty`, `availableQty = quantity - expiredQty`, `lotCount`, `belowMin`, lô gần hạn nhất), `GET /api/inventory/lots` (lô, `daysLeft`, `expiryStatus` EXPIRED/NEAR/OK/NO_EXPIRY, FEFO, `unitCost` ẩn với STAFF), `GET /api/inventory/movements` (sổ cái, bắt buộc có điều kiện lọc). `hasStock=false` trả cả còn tồn và hết tồn; `expiredQty`/`nearExpiryQty` là tổng số lượng đơn vị gốc, không tính trùng; SKU vô hiệu còn tồn vẫn hiện (cờ `active`); COUNT và trang dùng chung WHERE và cùng mốc ngày; 2 truy vấn mỗi lần, không N+1. Quyết định, đối chiếu BA và giới hạn ở `docs/04` mục 21; hướng dẫn ở `docs/14_batch_3_3_3c_integration_guide.md`.
- `belowMin = minStock > 0 AND availableQty <= minStock` (theo BA 3.6 và 4.6: tồn khả dụng, `U <= M`; BA không định nghĩa chữ "belowMin"): chủ dự án đã xác nhận khi nghiệm thu.
- Test mới: 21 Gradle (9 unit thuần `InventoryQueryParserTest`; 12 IT `InventoryQueryApiIT`, database `si_invq`) và 6 E2E (`Inventory`, Order 85); `MinUnitTests` 371 -> 392. `Test-All.ps1` 539 (512 + 21 + 6) và suite Unit 398 (377 + 21).
- Nghiệm thu (chủ dự án chạy trên Windows, 11/12/2026): `.\ops\Test-All.ps1` 539/539 PASS, 0 FAIL, 0 SKIP, mã thoát 0 (runId 20261211-214629-2f70). Gradle 392 test; suite Unit 398/398; `Inventory` E2E 6/6; 512 test cũ vẫn PASS; Migration và Cleanup PASS. Chạy một lần là xanh. Chủ dự án xác nhận quy tắc `belowMin = minStock > 0 AND availableQty <= minStock`.
- Không đổi hành vi RECEIPT, OPENING, ISSUE, WASTE, `GET /api/documents`; không V4; V1/V2/V3 không đổi.
- Giới hạn: chỉ tồn hiện tại; `belowMin` chưa dùng dự báo tiêu thụ (3.5); `movements` cần điều kiện lọc, phân trang OFFSET.

### Đợt 3.3.4 (11/12/2026): COMPLETED (chủ dự án nghiệm thu 11/12/2026); giai đoạn 3.3 COMPLETED
- Phạm vi (duyệt 11/12/2026): chỉ test và tài liệu; không endpoint mới, không đổi nghiệp vụ, không V4, V1/V2/V3 không đổi; mã sản xuất không đổi. Tài liệu đóng 3.3: `docs/15_phase_3_3_acceptance.md`; thiết kế test: `docs/04` mục 22.
- Test mới (26): 9 Gradle (`Phase33IntegrationIT` 7, db `si_p33`; `Phase33RetryIT` 2, db `si_p33_retry`; hỗ trợ `LedgerInvariants.kt`) và 17 E2E (`Integration` Order 86: 5; `Performance` Order 88: 3; `Invariants` Order 89: 9). `MinUnitTests` 392 -> 401. Kỳ vọng `Test-All.ps1`: 565 (539 + 9 + 17); suite Unit 407.
- Nội dung kiểm: tồn lịch sử không âm theo lô (`occurred_at`, `id`) cùng tồn hiện tại; mỗi phiếu ghi sổ đúng một audit `POST` (`FEFO_OVERRIDE` bổ sung, replay không thêm); hợp đồng lỗi RFC 9457 (`errors[]` chỉ ở 422); 503 bằng mô phỏng deadlock có kiểm soát; idempotency chéo OPENING/RECEIPT/ISSUE/WASTE; tranh chấp hỗn hợp (cho phép deadlock nếu retry thành công); smoke hiệu năng nạp qua API, warm-up, ngưỡng 3 giây, số đo ghi vào `perf-smoke.json`; bất biến toàn cục chạy sau mọi suite ghi kho và dữ liệu smoke.
- Nghiệm thu (Windows 10, 11/12/2026): `.\ops\Test-All.ps1` **565/565 PASS**, 0 FAIL, 0 SKIP, mã thoát 0 (runId 20261211-223912-0a08). Gradle 401; Unit 407/407; `Integration` 5/5, `Performance` 3/3, `Invariants` 9/9; 539 test cũ vẫn PASS. Lần chạy đầu có 1 test đỏ (`backdated operations...`, lỗi của test: ISSUE chỉ định lô thiếu lý do FEFO, 422); đã sửa (ISSUE không chỉ định lô, FEFO tự chọn), không đổi mã sản xuất.
- Smoke hiệu năng (60 SKU, 460 lô, 656 phiếu, 1036 biến động; Windows 10, 16 CPU logic, PostgreSQL 16.16 trong Docker): mọi endpoint đọc max 6-16 ms, ngưỡng 3000 ms (xem `docs/15` mục 6).
- CI sau push (`4f6c25e`) đỏ do test chập chờn của 3.3.1: `InboundGuardsIT` kiểm `contains("555")` trên toàn body nên trùng ngẫu nhiên với UUID/timestamp. Đã sửa bằng regex `"unitCost":555` (và `31337`); chỉ sửa test, mã sản xuất không đổi, số test vẫn 565.
- Giới hạn ghi nhận cho 3.4: `docs/15` mục 7 (tồn lịch sử khi đảo phiếu, kiểm kê, hủy DRAFT; mở rộng loại phiếu của bộ lọc; index và OFFSET).

### Đợt 3.4.1 (11-12/12/2026): COMPLETED (chủ dự án nghiệm thu 12/12/2026)
- Phạm vi: `POST /api/reversals`, `POST /api/reversals/{id}/approve`, `POST /api/documents/{id}/cancel`; bộ lọc loại phiếu thêm STOCKTAKE, REVERSAL; `DocumentView` thêm `reversal`, `decision`. Không V4, V1/V2/V3 không đổi. Quyết định, API, mã lỗi: `docs/04` mục 23; tích hợp: `docs/16_batch_3_4_1_integration_guide.md`.
- Test mới (36): 27 Gradle (`ReversalRequestParserTest` 5; `ReversalApiIT` 11, db `si_rev`; `ReversalLifecycleIT` 11, db `si_rev_life`) và 9 E2E (`Reversals` Order 87: 8; `Invariants` thêm 1 ca bất biến đảo/hủy). `MinUnitTests` 401 -> 428. Kỳ vọng `Test-All.ps1`: 601 (565 + 27 + 9); suite Unit 434.
- Test cũ chỉnh (số test không đổi): bốn test trước đây dùng STOCKTAKE/REVERSAL làm ví dụ loại phiếu không hợp lệ (`DocumentListParserTest`, `InventoryQueryParserTest`, `DocumentListApiIT`, `InventoryQueryApiIT`, và hai suite PowerShell `Documents`, `Inventory`) nay dùng `TRANSFER`, vì mở rộng bộ lọc đã được lên kế hoạch ở `docs/04` mục 20.
- Đã chạy thật (sandbox, không phải máy chủ dự án): các câu SQL của luồng đảo/hủy với role `smartinv_app` trên PostgreSQL 16 sau V1+V2+V3 (GRANT đủ, ràng buộc và `post_document` cho kết quả đúng); các truy vấn bất biến mới. CHƯA chạy: build Gradle, mọi test Kotlin, E2E PowerShell, CI (sandbox không tải được Gradle/Maven). 
- Nghiệm thu (Windows 10, 12/12/2026): `.\ops\Test-All.ps1` **601/601 PASS**, 0 FAIL, 0 SKIP, mã thoát 0 (runId 20261212-164943-5025). Gradle 428; Unit 434/434; `Reversals` 8/8; `Invariants` 10/10; 565 test cũ vẫn PASS. CI #10 (commit `1486fc3`) xanh. Trong nghiệm thu có 2 lỗi của test, đã sửa, mã sản xuất không đổi: (1) `ReversalApiIT` nhập kho thiếu lô và hạn dùng (422), đổi sang `k.receive`; (2) ca E2E `movements?type=REVERSAL` thiếu điều kiện lọc bắt buộc (422), thêm `from`. Chủ dự án xác nhận COMPLETED 12/12/2026.

### Đợt 3.4.2 (12/12/2026): COMPLETED (chủ dự án nghiệm thu 12/12/2026)
- Phạm vi: `POST /api/stocktakes`, `GET /api/stocktakes/{id}`, `POST /api/stocktakes/{id}/counts`, `GET /api/stocktakes/{id}/counts`. Không duyệt/ghi sổ kiểm kê (3.4.3). Không V4, V1/V2/V3 không đổi, tạo/đếm/hủy không đổi sổ cái. Quyết định Q1-Q8, API, DTO, mã lỗi, hợp đồng replay/ghi chú: `docs/04` mục 24; tích hợp: `docs/17_batch_3_4_2_integration_guide.md`.
- Thay đổi dùng chung (chủ dự án duyệt): `IdempotencyService.find()` trả 409 khi `requestId` đã dùng cho số đếm (idempotency hai chiều).
- Test mới (41): 31 Gradle (`StocktakeRequestParserTest` 9; `StocktakeApiIT` 13, db `si_stk`; `StocktakeConcurrencyIT` 9, db `si_stk_cc`) và 10 E2E (`Stocktakes` Order 87: 9; `Invariants` thêm 1). `MinUnitTests` 428 -> 459. Kỳ vọng `Test-All.ps1`: 642 (601 + 31 + 10); suite Unit 465.
- Nghiệm thu (Windows 10, 12/12/2026): `.\ops\Test-All.ps1` **642/642 PASS**, 0 FAIL, 0 SKIP, mã thoát 0 (runId 20261212-181714-77fb). Gradle 459; Unit 465/465; `Stocktakes` 9/9; `Invariants` 11/11; 601 test cũ vẫn PASS. Trong nghiệm thu có 2 lỗi của test, đã sửa, mã sản xuất không đổi: (1) `StocktakeConcurrencyIT` dựng SKU trong lúc đo số phiếu (lệch 11 vs 12); (2) ca E2E đếm theo thùng thiếu đơn vị `thung` (422), thêm bước tạo đơn vị. Chủ dự án xác nhận COMPLETED 12/12/2026.

### Đợt 3.4.3 (12/12/2026): COMPLETED (Test-All 676/676 PASS, runId 20261212-203554-d8b3; Gradle 483, Unit 489, E2E +10)
- Phạm vi: `POST /api/stocktakes/{id}/approve` (duyệt và ghi sổ chênh lệch qua `post_document`); `GET /api/stocktakes/{id}` thêm `approval` khi POSTED. Không V4, V1/V2/V3 không đổi. Quyết định A1-A7, API, DTO, mã lỗi, thuật toán tồn lịch sử, bất biến: `docs/04` mục 25; tích hợp: `docs/18_batch_3_4_3_integration_guide.md`.
- Mã lỗi mới: `STOCKTAKE_INCOMPLETE`, `STOCKTAKE_RETROACTIVE`, `STOCKTAKE_HISTORY_NEGATIVE` (409).
- Test mới (34): 24 Gradle (`StocktakeApprovalParserTest` 4; `StocktakeApprovalIT` 12, db `si_stk_apr`; `StocktakeApprovalConcurrencyIT` 8, db `si_stk_apr_cc`) và 10 E2E (`StocktakeApprovals` Order 87: 9; `Invariants` thêm 1). `MinUnitTests` 459 -> 483. Kỳ vọng `Test-All.ps1`: 676 (642 + 24 + 10); suite Unit 489.
- Đã chạy thật (sandbox): kịch bản SQL tạo/đếm/xuất/nhập/duyệt với role `smartinv_app` trên PostgreSQL 16 sau V1+V2+V3 (DB không chặn tồn lịch sử âm nên kiểm tra ở backend là bắt buộc; truy vấn hồi tố, truy vấn `preQty` từ audit, ba bất biến mới cho kết quả đúng). CHƯA chạy: build Gradle, biên dịch Kotlin, mọi test Gradle, E2E, CI.

### Đợt 3.4.4 (12/12/2026): COMPLETED (Test-All 702/702 PASS, runId 20261212-215341-b95b); giai đoạn 3.4 COMPLETED
- Phạm vi: chỉ test tích hợp, bất biến, hiệu năng smoke, tài liệu. Không đổi mã sản xuất, không V4, V1/V2/V3 không đổi, không endpoint/trường mới. Tài liệu: `docs/19_phase_3_4_acceptance.md`, `docs/04` mục 26.
- Đính chính: DB CÓ chặn hai đợt DRAFT cùng SKU (trigger SI005); backend trả `STOCKTAKE_SKU_BUSY` trước. Phạm vi bảo vệ đúng ở `docs/19` mục 6.
- Test mới (26): 14 Gradle (`Phase34IntegrationIT` 8, `Phase34ConcurrencyIT` 4, `Phase34RetryIT` 2) và 12 E2E (`Integration34` Order 87: 5; `Performance` +4; `Invariants` +3). `MinUnitTests` 483 -> 497.
- Commit nghiệm thu mã và test: `853f1ab` ("test(inventory): complete phase 3.4 integration and acceptance").
- Nghiệm thu (Windows 10, 12/12/2026): `.\ops\Test-All.ps1` **702/702 PASS**, 0 FAIL, 0 SKIP, mã thoát 0. Gradle 497; Unit 503/503; `Integration34` 5/5; `Performance` 7/7; `Invariants` 15/15; 676 test cũ vẫn PASS; hash V1/V2/V3 khớp; CI xanh. **Baseline mới: 702.**
- Hiệu năng (ngưỡng đọc/tạo < 3 s, duyệt < 10 s, không hạ): đợt 360 dòng tạo 45-51 ms, duyệt 44 ms (240 điều chỉnh, 120 âm); đợt 2000 dòng tạo 456-786 ms, duyệt 142 ms (1334 điều chỉnh, 667 âm); đọc tối đa 35 ms. Chi tiết và giới hạn của phép đo: `docs/19` mục 9.
- Giới hạn còn lại và bàn giao 3.5: `docs/19` mục 10 và 11.
- Giai đoạn 3.4 COMPLETED (3.4.1 601, 3.4.2 642, 3.4.3 676, 3.4.4 702), chủ dự án xác nhận 12/12/2026.

## Việc nhỏ tồn đọng
- Đã xử lý: Project Docs hiện không còn file nào (kiểm 15/12/2026), nên không còn bản cũ của file này hay `03_backend_handover.md`. Bản trong repo là nguồn duy nhất.

## Chưa kiểm thử và giới hạn (giữ nguyên)
Chi tiết ở `docs/02_database_design.md`, mục "Giới hạn" và "Chưa kiểm thử". Chính:
- Deadlock nhiều SKU, tải cao, hai người cùng đếm một lô; nhiều quy tắc phụ chưa có test riêng.
- Người đếm bị ghi đè trước V2 không khôi phục được.
- Người có quyền SQL trực tiếp có thể cố ý vượt cờ và trigger; role ứng dụng được tách bằng `V3` (đã duyệt và nghiệm thu chạy thật).

## Bàn giao
**Phase 4.5 (Kiểm kê, Đảo phiếu, Hủy phiếu nháp): đọc trước `docs/65` (hồ sơ đóng 4.4 và bàn giao), `docs/66` (kế hoạch đã duyệt), `docs/67` (4.5a), `docs/68`, `docs/69` (4.5b), `docs/70`, `docs/71` (4.5c), `docs/72`, `docs/73` (4.5d), `docs/74`, `docs/75` (4.5e), rồi `docs/43` (quy ước form), `docs/36` (quy trình kiểm thử), `docs/04` mục 23-25 (Backend đảo phiếu và kiểm kê). Bản cũ của Phase 4.4: đọc trước `docs/53` (hồ sơ đóng Phase 4.3 và bàn giao), rồi `docs/52` mục 5.2 và 10 (O4), `docs/43` (quy ước form), `docs/36` (quy trình kiểm thử).** Sang giai đoạn 04 Admin Web (đoạn chat riêng; Backend đã đóng 14/12/2026): đọc file này, `docs/27_phase_3_5_acceptance.md`, `docs/28_api_contract.md`, `docs/29_admin_web_handover.md`, `docs/01_business_analysis.md`. CORS đã chốt ở C1 (`docs/30`: Next.js làm proxy). Phase 4.3 (4.3d: `docs/49` kế hoạch, `docs/50` bàn giao; 4.3c: `docs/47`, `docs/48`): đọc `docs/42` (kế hoạch, quyết định đã duyệt), `docs/43` (quy ước form) và `docs/44` (bàn giao 4.3a, đã nghiệm thu) và `docs/45` (kế hoạch 4.3b, đã duyệt) và `docs/46` (bàn giao 4.3b, chờ nghiệm thu).

Hướng dẫn bàn giao cũ của giai đoạn 03:
Giai đoạn 03 tiếp tục trong đoạn chat riêng. Đọc theo thứ tự: file này, `docs/04_backend_technical_decisions.md`, `docs/03_backend_handover.md`, `docs/02_database_design.md`, `docs/01_business_analysis.md`, `V1__init.sql`, `V2__fix_approval_rules.sql`. Không đánh dấu COMPLETED khi chưa được chủ dự án xác nhận kết quả kiểm thử.

### Đợt 3.5.1 (12/12/2026): COMPLETED (chủ dự án nghiệm thu 12/12/2026; Test-All 719/719 PASS, runId 20261212-232137-0731)
- Mới: `GET /api/alerts` (`OUT_OF_STOCK`, `LOW_STOCK`, `EXPIRED`, `NEAR_EXPIRY`). Quyết định ở `docs/04` mục 27; hướng dẫn, phần đã/chưa chạy ở `docs/20_batch_3_5_1_integration_guide.md`.
- Test thêm: 12 Gradle, 5 E2E; `MinUnitTests` 497 -> 509; `Test-All.ps1` 719/719 PASS (702 + 17), 0 FAIL, 0 SKIP, mã thoát 0. Gradle 509, suite Unit 515, E2E 204. Trong lúc nghiệm thu đã sửa lỗi 500 của `/api/alerts` (patch 1, `docs/20` mục 5). Baseline mới: 719.
- Không có V4; V1/V2/V3 không đổi.

### Đợt 3.5.2 (13/12/2026): COMPLETED (chủ dự án nghiệm thu 13/12/2026; Test-All 756/756 PASS, 0 FAIL, 0 SKIP, runId 20261213-103840-35ee)
- Mới: `GET /api/replenishment/suggestions` và `/{skuId}` (OWNER, MANAGER); `/api/alerts` thêm `EXPIRY_RISK`, `REORDER`. Quyết định phương án B và công thức ở `docs/04` mục 28; hướng dẫn, phần đã/chưa chạy ở `docs/21_batch_3_5_2_integration_guide.md`.
- Test thêm: 32 Gradle, 5 E2E; `MinUnitTests` 509 -> 541. Gradle 541, suite Unit 547, E2E 209, Test-All 756 (gồm `ReplenishmentApiIT` 13/13, E2E `Replenishment` 5/5). **Baseline mới: 756.**
- Đã xác nhận: STAFF không thấy `REORDER`; không cần đặt thì Q = 0; thiếu mức tiêu thụ hoặc lead time thì không đề xuất số lượng.
- Không có V4; V1/V2/V3 không đổi.

### Đợt 3.5.3a (13/12/2026): COMPLETED (chủ dự án nghiệm thu 13/12/2026; Test-All 787/787 PASS, 0 FAIL, 0 SKIP, runId 20261213-151757-7185)
- Mới: `/api/expected-orders` (tạo, danh sách, chi tiết, dời ngày, đóng); migration V4; `IdempotencyService.find()` kiểm thêm `expected_orders`. Quyết định D1-D6 ở `docs/04` mục 29; hướng dẫn, phần đã/chưa chạy ở `docs/22_batch_3_5_3a_integration_guide.md`.
- Test thêm: 25 Gradle, 6 E2E; `MinUnitTests` 541 -> 566. Test-All 787 (**baseline mới: 787**). Lần chạy đầu (runId 20261213-151118-d8c8): Gradle 564/566, 2 lỗi do seed test, đã sửa (patch 1); lần chạy sau PASS toàn bộ.
- V1/V2/V3 không đổi; V4 đã khóa hash sau nghiệm thu (+1 test, `MinUnitTests` 567). Chạy lại sau khi khóa: Test-All 788/788 PASS (runId 20261213-154607-98aa), commit `5af69e8`, CI xanh. **Baseline: 788.**

### Đợt 3.5.3b (13/12/2026): COMPLETED (chủ dự án nghiệm thu 13/12/2026; Test-All 808/808 PASS, 0 FAIL, 0 SKIP, runId 20261213-160841-259e)

- `lines[].expectedOrderId` (tùy chọn) cho `POST /api/receipts` và preview; chi tiết phiếu trả lại trường này. Quyết định E1-E4 đã duyệt (`docs/04` mục 30). Không migration mới.
- Test thêm: 17 Gradle (`ExpectedOrderLinkTest` 5, `ExpectedOrderReceiptIT` 12), 3 E2E; `MinUnitTests` 567 -> 584. Test-All 808 (Gradle 584, suite Unit 590, E2E 218). **Baseline mới: 808.**
- Hướng dẫn: `docs/23_batch_3_5_3b_integration_guide.md`.
- **Vấn đề còn mở (test chập chờn):** lần chạy đầu (runId 20261213-160213-86a5) trượt 1/584 ở `AuditFailureRollbackIT` (đăng nhập 401); chạy lại đạt 808/808, không sửa mã. Phân tích ở `docs/23` mục 8.

### Đợt 3.5.4a (13/12/2026): COMPLETED (chủ dự án nghiệm thu 13/12/2026; Test-All 824/824 PASS, 0 FAIL, 0 SKIP, runId 20261213-163535-c6ba)

- `GET /api/audit-logs` (OWNER, MANAGER), quyết định F1-F7 ở `docs/04` mục 31. Không migration.
- Test thêm: 13 Gradle (`AuditLogParserTest` 4, `AuditLogApiIT` 9), 3 E2E; `MinUnitTests` 584 -> 597. Test-All 824 (Gradle 597, suite Unit 603, E2E 221). **Baseline mới: 824.**
- Hướng dẫn: `docs/24_batch_3_5_4a_integration_guide.md`.

### Đợt 3.5.4b (13/12/2026): COMPLETED (chủ dự án nghiệm thu 13/12/2026; Test-All 846/846 PASS, 0 FAIL, 0 SKIP, runId 20261213-202910-9e74); đợt 3.5.4 COMPLETED

- Import CSV danh mục và tồn đầu (`/api/imports/**`, OWNER, MANAGER), quyết định F3-F7 và G1-G3 ở `docs/04` mục 31. Không migration, không đổi dependency.
- Test thêm: 16 Gradle (`ImportParserTest` 9, `ImportApiIT` 7), 6 E2E (suite `Imports`); `MinUnitTests` 597 -> 613. Test-All 846 (Gradle 613, suite Unit 619, E2E 227). **Baseline mới: 846.**
- Đã kiểm trên PostgreSQL 16 bằng khung thử của trợ lý (80/80) và `ImportParserTest` 9/9. Gradle, IT, E2E và multipart thật đã chạy trong lần nghiệm thu của chủ dự án.
- Hướng dẫn: `docs/25_batch_3_5_4b_integration_guide.md`.

### Checklist chuyển sang 3.5.5 (không chặn nghiệm thu 3.5.4b)

- [x] Import file lưu từ Excel thật (preview và ghi trên dữ liệu thử). Excel của chủ dự án không có "CSV UTF-8" nên kiểm bằng "Unicode Text" (3.5.5a).
- [x] Đo thời gian import 500 SKU qua JPA (3.5.5a).

### Đợt 3.5.5a (14/12/2026): COMPLETED (chủ dự án nghiệm thu 14/12/2026; Test-All 859/859 PASS, 0 FAIL, 0 SKIP, runId 20261214-112251-41c8)

- Ma trận quyền 60 endpoint, luồng tích hợp 3.5, idempotency chéo cho import tồn đầu, bất biến `received_qty`, đo hiệu năng, suite tùy chọn `ExcelCsv`.
- Một thay đổi mã production được duyệt riêng (H4): import nhận "Unicode Text" của Excel (`docs/04` mục 31.5). Không migration, không đổi dependency.
- Test thêm: 9 Gradle, 4 E2E; `MinUnitTests` 613 -> 622. Test-All 859 (Gradle 622, suite Unit 628, E2E 231). **Baseline mới: 859.**
- Hiệu năng (runId 20261214-104941-1417, máy chủ dự án, không phải thử tải): đọc API 3.5 tối đa 56 ms; import 500 SKU xem trước 22 ms, ghi 3.349 ms.
- Excel thật (runId 20261214-114957-5ab5, 12/12 PASS): file "Unicode Text" đi hết tới ghi sổ, tên tiếng Việt đúng. Hai mục checklist chuyển từ 3.5.4b đã xong.
- Giới hạn đã biết: "CSV (Comma delimited)" có thể làm mất dấu (`docs/04` mục 31.5).
- Hướng dẫn: `docs/26_batch_3_5_5a_integration_guide.md`.

### Đợt 3.5.5b (14/12/2026): COMPLETED (chủ dự án nghiệm thu 14/12/2026)

- Chỉ tài liệu: `docs/27` (nghiệm thu 3.5 và đối chiếu BA V1), `docs/28` (hợp đồng 60 endpoint), `docs/29` (bàn giao Admin Web). Không đổi mã, test, migration; baseline giữ 859.
- H5: không chặn file mất dấu ở Backend. API xem trước import không trả nội dung dòng, nên Admin Web phải tự đọc file để hiện và cảnh báo (`docs/29` mục 7).
- Đối chiếu BA V1: không thấy mục nào thiếu ở tầng Backend (`docs/27` mục 7). Chủ dự án xác nhận đóng giai đoạn 3.5 và 03 (14/12/2026); commit tài liệu `25578d1`.

## Giai đoạn 04 — Admin Web (14/12/2026)

Kế hoạch, quyết định C1-C9 và lộ trình 4.1-4.7: `docs/30_admin_web_plan.md` (chủ dự án duyệt 14/12/2026).

| Đợt | Nội dung | Trạng thái |
|---|---|---|
| 4.1a | Khung dự án, design token, component cơ bản, định dạng vi-VN, CI tĩnh | COMPLETED (chủ dự án nghiệm thu 14/12/2026; 35 test web; commit `0170062`; `Web CI` #1 và `CI` #29 xanh). Hướng dẫn: `docs/31` |
| 4.1b | Proxy, phiên, CSRF, đăng nhập | COMPLETED (chủ dự án nghiệm thu 14/12/2026; commit `649560f`; 79 test web). Chủ dự án đăng nhập OWNER được với Backend thật trên Windows. Trợ lý chưa kiểm được kết quả `Web CI`/`CI` của commit này. Hướng dẫn: `docs/32` |
| 4.1c | App shell, menu, bảng, bộ lọc, nháp | COMPLETED (chủ dự án nghiệm thu 14/12/2026; 116 test web). Đã thấy chạy trên Windows với tài khoản OWNER. Lúc ghi nhận, code chưa có trên GitHub nên `Web CI`/`CI` chưa kiểm. Bảng, bộ lọc, nháp chưa gắn vào màn nào. Hướng dẫn: `docs/33` |
| 4.1d | Playwright, script tổng hợp, CI E2E | COMPLETED (chủ dự án nghiệm thu 14/12/2026; commit `995e8d1`). `Test-Full.ps1` trên Windows PASS: Backend 859/859, Admin Web 149/149 mục (gồm 116 unit test, 19 test đầu-cuối); `CI` #34 và `Web CI` #6 xanh. Hướng dẫn: `docs/34` |

| 4.2a | Tồn kho: theo SKU, theo lô, chi tiết SKU, FEFO, sổ cái (chỉ đọc); baseline test web; sửa ô tìm kiếm 4.1c | COMPLETED (chủ dự án nghiệm thu 14/12/2026). Commit `09b8bfc`; `Test-Full.ps1` PASS (Backend 859/859, Admin Web 173/173); `CI`, `Web CI` xanh; chủ dự án kiểm trực tiếp trên `smartinv_dev` với dữ liệu mẫu tạo qua API. Hướng dẫn: `docs/35` |
| 4.2b | Chứng từ: danh sách, chi tiết theo loại phiếu, liên kết với SKU và sổ cái (chỉ đọc) | COMPLETED (chủ dự án nghiệm thu 15/12/2026). Commit `aac9965`; `Test-Web.ps1` PASS 204/204 (`ops\reports\20261215-153219-e548`); `CI` #40 và `Web CI` #12 xanh. Commit `3671312` có lỗi dữ liệu mẫu E2E (`size=200`, Web CI #11 đỏ), đã sửa ở `aac9965`. Hướng dẫn: `docs/38` |
| 4.2c | Cảnh báo (`/alerts`) và Tổng quan: số cảnh báo theo loại, bấm mở danh sách đã lọc (chỉ đọc) | COMPLETED (chủ dự án nghiệm thu 15/12/2026). Commit `323215e`; `Test-Full.ps1` PASS (`ops\reports\full-20261215-164036`): Backend 859/859, Admin Web 232/232 (173 unit gồm 172 test, 47 E2E gồm 44 test, FAIL 0, SKIP 0); `CI` #42 và `Web CI` #14 xanh. `EXPIRED` chỉ có unit test (không tạo được lô quá hạn với Backend thật). Hướng dẫn: `docs/40` |
| Bảo trì B | Công cụ kiểm thử, không thuộc phạm vi nghiệp vụ Phase 4.3: `Test-Web.ps1 -Spec <file>` chạy riêng một file E2E với Backend thật, kết quả luôn PARTIAL | COMPLETED (chủ dự án nghiệm thu 15/12/2026). Commit `b5c4928`; `WebSpec.SelfTest.ps1` và `WebBaseline.SelfTest.ps1` PASS; `Test-Full.ps1` PASS (`ops\reports\full-20261215-173637`): Backend 859/859, Admin Web 232/232, FAIL 0, SKIP 0; `CI` #44 và `Web CI` #16 xanh. `ops/web-test-baseline.json` giữ nguyên (172 unit, 44 E2E). Lần tự kiểm đầu tìm ra 2 lỗi (biến `$name` trùng tham số; `Get-GitCommitInfo` mất mã thoát git), đã sửa trước khi nghiệm thu. Chưa chạy tay ca có Docker `-Spec` (tùy chọn). Hướng dẫn: `docs/41`; quy tắc: `docs/36` mục 9 |
| 4.3a | Nền tảng form và thao tác ghi + Nhà cung cấp (danh sách, chi tiết, tạo, sửa, khóa/mở) | **COMPLETED** (chủ dự án nghiệm thu 15/12/2026). Commit triển khai mã nguồn 4.3a: `c950dda` (`CI` #46 và `Web CI` #18 xanh). **Bằng chứng nghiệm thu chính thức:** commit `4be858f`, working tree sạch, `Test-Web.ps1` đầy đủ PASS trên Windows, Node 24.24.0, báo cáo `ops/reports/20261215-224545-16bd`: Web-Env 4/4, Web-Static 4/4, Web-Unit 253/253 (252 unit test), Web-Baseline 2/2, Web-E2E 58/58 (55 E2E test, Backend thật), Cleanup 2/2; tổng 323/323 PASS, FAIL 0, SKIP 0, mã thoát 0; `CI` và `Web CI` xanh trên `4be858f`. Báo cáo `20261215-214249-70df` chạy trên working tree chưa commit, chỉ giữ làm lịch sử. Kế hoạch `docs/42`, `docs/43`; hướng dẫn `docs/44`. Backend, migration, API contract, allowlist, proxy, CI, dependency không đổi. Lần chạy đầu cùng ngày (`20261215-211505-120e`) FAIL 1 E2E do lỗi thứ tự thao tác trong test danh sách (sửa trong `e2e/suppliers.spec.ts`, không sửa mã ứng dụng) |
| 4.3b | SKU (danh sách, chi tiết, tạo, sửa, khóa/mở) | **COMPLETED (local)**, LOCAL ACCEPTANCE PASS 16/12/2026. Kế hoạch `docs/45`; bàn giao và bằng chứng `docs/46` mục 8. `Test-Web.ps1` đầy đủ trên Windows: 398/398 PASS, FAIL 0, SKIP 0, báo cáo `ops/reports/20261216-235620-8db2` (unit 315 mục = 314 test case, E2E 71 mục = 68 test case), `info.commit = 659b4e8`, `info.commitDirty = False`; `CI` #49 và `Web CI` #21 xanh trên `659b4e8` (CI VERIFIED). Báo cáo `9ab7` (chạy trên `138b54f`, `commitDirty = True`) không hợp lệ, chỉ là lịch sử; hai lần FAIL trước (`5bf8`, `3486`) chỉ do lỗi trong `e2e/skus.spec.ts` (`docs/36` mục 11). **Baseline chốt 314 unit / 68 E2E.** Backend, migration, API contract, allowlist, proxy, dependency, CI không đổi. **Hạng mục bảo trì B12 (phải xử lý trước khi đóng Phase 4.3, ưu tiên trong 4.3e):** `useListParams` có thể ghi lại bộ lọc cũ từ `search` cũ khi gõ ngay sau "Xóa lọc"; kèm test hồi quy "Xóa lọc rồi nhập ngay giá trị tìm kiếm mới". Chưa sửa trong 4.3b |
| 4.3c | Đơn vị và quy đổi (thêm đơn vị, hiển thị hệ số) | **COMPLETED (local)**, LOCAL ACCEPTANCE PASS 17/12/2026. Kế hoạch `docs/47` (C1-C8 đã duyệt); bàn giao và bằng chứng `docs/48` mục 8. `Test-Web.ps1` đầy đủ trên Windows: 424/424 PASS, FAIL 0, SKIP 0, báo cáo `ops/reports/20261217-105138-29a4` (unit 333 mục = 332 test case, E2E 79 mục = 76 test case), `info.commit = 5ed692d`, `info.commitDirty = False`. CI PENDING (chưa xác nhận, không chặn theo cải tiến C). Báo cáo `4dd1` (chạy trên `b24dbde`, `commitDirty = True`) không hợp lệ, `3b0d` FAIL do locator trong `sku-units.spec.ts`; cả hai chỉ là lịch sử. **Baseline chốt 332 unit / 76 E2E.** Backend, migration, API contract, allowlist, proxy, dependency, CI không đổi. B12 vẫn phải xử lý trước khi đóng Phase 4.3 (ưu tiên 4.3e) |
| 4.3d | Người dùng (tạo, họ tên, vai trò, khóa/mở, đặt lại mật khẩu) | **COMPLETED (local)**, LOCAL ACCEPTANCE PASS 17/12/2026. Kế hoạch `docs/49`; bàn giao và bằng chứng `docs/50` mục 11. `Test-Web.ps1` đầy đủ trên Windows: 491/491 PASS, FAIL 0, SKIP 0, mã thoát 0, báo cáo `ops/reports/20261217-132109-73d1` (unit 385 mục = 384 test case, E2E 94 mục = 91 test case), `info.commit = 3b4838e`, `info.commitDirty = False`. CI PENDING (chưa xác nhận, không chặn theo cải tiến C). **Baseline chốt 384 unit / 91 E2E.** Backend, migration, API contract, allowlist, proxy, dependency, CI không đổi. B12 vẫn phải xử lý trước khi đóng Phase 4.3 (ưu tiên 4.3e) |
| 4.3e | Tích hợp và nghiệm thu 4.3 (sửa B12, test tích hợp, rà soát, `Test-Full`, CI xanh) | **COMPLETED 17/12/2026** (LOCAL ACCEPTANCE PASS + CI xanh). Kế hoạch `docs/51`; bàn giao và bằng chứng `docs/52` mục 10. Commit triển khai `84a3745`, working tree sạch. `Test-Web.ps1`: **561/561 PASS**, báo cáo `20261217-142222-f6ff` (445 unit test case, 100 E2E test case), `info.commit = 84a3745`, `info.commitDirty = False`, FAIL 0, SKIP 0, exit 0. `Test-Full.ps1`: `full-20261217-142527` **1420/1420 PASS** (Backend 859/859 báo cáo `20261217-142527-b36c`; Admin Web 561/561 báo cáo `20261217-143330-a77a`, commit `84a3745`, `commitDirty = False`). **Giới hạn metadata:** báo cáo Backend (`Test-All`) và `summary.json` của `Test-Full` không có trường commit/commitDirty (chỉ `Test-Web` ghi); commit Backend được xác nhận gián tiếp qua cùng lần `Test-Full` và báo cáo Admin Web cùng commit sạch. **Baseline chốt 445 unit / 100 E2E, Backend 859.** Đã xử lý: B12, W1-W5 (đọc số chính xác bằng `lib/exact-json.ts`). Lịch sử: `4ebd` FAIL (W1-W3) rồi v2, v3. **Bảo lưu cho Phase 4.4 (O4):** các số lượng và ID 64 bit khác ở 4.2 vẫn đi qua `Number`, phải xử lý trước nghiệp vụ liên quan. CI: `8403eaa`, `5ed692d` PASS cả hai; `eda02b0` CI #53 và Web CI #25 PASS; `eda02b0` CI #53 cũng PASS; **commit nghiệm thu chính thức `25b6eaa`: `CI` #54 PASS, `Web CI` #26 PASS** (ảnh Actions 17/12/2026); commit triển khai `84a3745` không có run riêng. Không còn lỗi CI tồn đọng. **Phase 4.3 COMPLETED 100%**, hồ sơ đóng và bàn giao 4.4: `docs/53` |
| 4.3 (tổng) | Danh mục và Quản trị (NCC, SKU, đơn vị quy đổi, người dùng, tích hợp) | **COMPLETED 100% 17/12/2026** (4.3a-4.3e). Commit nghiệm thu `25b6eaa`; `CI` #54 và `Web CI` #26 xanh. Baseline Admin Web **445 unit / 100 E2E**, Backend `Test-All` **859**. Hồ sơ đóng và bàn giao sang Phase 4.4: `docs/53` (đọc trước khi bắt đầu 4.4). Phase 4.4 (Ghi kho) chưa bắt đầu |
| 4.4a | Số chính xác và O4 | **COMPLETED local 17/12/2026** (chủ dự án xác nhận). Commit triển khai `161b481`, `commitDirty = False`. `Test-Web.ps1` **625/625 PASS**, FAIL 0, SKIP 0, báo cáo `20261217-152624-117a` (505 unit test case, 104 E2E test case). Baseline 505/104, Backend 859. `CI`/`Web CI`: NO RUN lúc lập hồ sơ (chưa push). Còn lại cho 4.4b: chốt ID trong `apiFetch`; Q1, Q2 chưa xử lý toàn diện (`docs/55` mục 6-7) |
| 4.4b | Nhập kho và khung phiếu chung | **COMPLETED local 18/12/2026** (chủ dự án xác nhận). Commit triển khai `88d3009`, `commitDirty = False`, working tree sạch. `Test-Web.ps1` **671/671 PASS**, FAIL 0, SKIP 0, mã thoát 0, báo cáo `20261218-161346-fdb9` (540 unit, 115 E2E, Backend thật). Lần nghiệm thu đầu `1535a18` (668/668, `20261218-154110-7147`) chỉ lưu làm lịch sử. Baseline 540/115, Backend 859. `CI`/`Web CI`: NO RUN lúc lập hồ sơ. Còn mở: Backend từ chối `unitCost` của STAFF (hạng mục riêng, chưa làm); Q1 đã chứng minh qua giao diện với Backend thật, Q2 theo `docs/57` mục 9 |
| 4.4c | Tồn đầu kỳ | **COMPLETED local 18/12/2026** (chủ dự án xác nhận). Commit triển khai `fe25bdd`, `commitDirty = False`. `Test-Web.ps1` **697/697 PASS**, FAIL 0, SKIP 0, mã thoát 0, báo cáo `20261218-192211-7f5f` (556 unit test case, 125 E2E, Backend thật). **Q6 đã chứng minh** bằng ba test E2E với Backend thật (quy đổi, số lượng lớn, hạn dùng). Baseline **556/125**, Backend 859. `CI`/`Web CI`: **NO RUN** (chưa có kết quả; không ghi PASS). Giới hạn: `stripPrices` chỉ chạy khi STAFF mở trang Nhập kho hoặc Tồn đầu, không chạy ở mọi trang (chi tiết `docs/59` mục 7). Còn mở: Backend từ chối `unitCost` của STAFF (hạng mục riêng, chưa làm); đảo phiếu tồn đầu nhầm ở 4.5. Hồ sơ `docs/59` |
| 4.4d | Xuất kho & FEFO | **COMPLETED local 18/12/2026** (chủ dự án xác nhận). Commit triển khai `1696441`, `commitDirty = False`. `Test-Web.ps1` **733/733 PASS**, FAIL 0, SKIP 0, mã thoát 0, báo cáo `20261218-200821-a242` (582 unit test case, 135 E2E, Backend thật). Spec E2E mới sửa hai lần (fix1, fix2; lỗi nằm ở test, không ở mã sản phẩm). Baseline **582/135**, Backend 859. `Test-Full` NOT RUN; `CI`/`Web CI`: **NO RUN** (chưa xác nhận; không ghi PASS). Còn mở: Backend từ chối `unitCost` của STAFF; `stripPrices` giới hạn; đảo phiếu tồn đầu ở 4.5. Hồ sơ `docs/61` |
| 4.4e | Hủy hàng | **COMPLETED local 18/12/2026** (chủ dự án xác nhận). Commit triển khai `1711598`, `commitDirty = False`. `Test-Web.ps1` **772/772 PASS**, FAIL 0, SKIP 0, mã thoát 0, báo cáo `20261218-204106-009b` (610 unit test case, 146 E2E, Backend thật; spec riêng 11/11 PASS). Baseline **610/146**, Backend 859. `Test-Full` NOT RUN; `CI`/`Web CI`: **NO RUN** (chưa xác nhận; không ghi PASS). Còn mở: Backend từ chối `unitCost` của STAFF; `stripPrices` giới hạn; đảo phiếu tồn đầu ở 4.5. Hồ sơ `docs/63` |
| 4.4f | Tích hợp, đóng 4.4 | **COMPLETED 18/12/2026** (chủ dự án xác nhận). Commit triển khai `f5a8c3f`, `commitDirty = False`. `Test-Web.ps1` **789/789 PASS** (báo cáo `20261218-214208-3573`; 620 unit, 153 E2E), `Test-Full.ps1` PASS cùng commit (`full-20261218-214709`; Backend 859/859, Admin Web 789/789). Commit nghiệm thu `f624d29`: `CI` #62 và `Web CI` #34 xanh. Baseline **620 unit / 153 E2E**, Backend 859. Hồ sơ `docs/64` mục 10, `docs/65`. Còn mở S1, S2: chặn production |
| 4.4 (tổng) | Ghi kho (Nhập, Tồn đầu, Xuất, Hủy, tích hợp) | **COMPLETED 100% 18/12/2026** (4.4a-4.4f). Commit nghiệm thu `f624d29`; `CI` #62 và `Web CI` #34 xanh. Baseline Admin Web **620 unit / 153 E2E**, Backend `Test-All` **859**. Hồ sơ đóng và bàn giao sang Phase 4.5: `docs/65` (đọc trước khi bắt đầu 4.5). Phase 4.5 chưa bắt đầu. Còn mở S1, S2: chặn production |
| 4.5a | Hủy phiếu nháp (yêu cầu đảo, đợt kiểm kê) | **COMPLETED local 18/12/2026** (chủ dự án nghiệm thu; commit mã `847e736`, `commitDirty=False`; chưa push/CI). Kế hoạch `docs/66`; hướng dẫn, checklist, bằng chứng `docs/67`. Bằng chứng: `Test-Web.ps1` đầy đủ PASS 818/818, 0 FAIL, 0 SKIP, RunId `20261218-225904-a6a2` (162 E2E thực chạy = 153 + 9 mới; 640 unit = 620 + 20 mới). Lần `-Spec` đầu (`20261218-223854-d674`, và 22:47) FAIL 1/9 "đổi quyền giữa chừng": `SessionProvider` đặt lại query khi đổi vai trò làm hộp thoại bị gỡ; đã sửa ở patch `0002` (`847e736`), `-Spec` chạy lại 9/9 PASS (`20261218-225522-45ae`). **Baseline mới 640 unit / 162 E2E**, Backend 859 không đổi. Backend, migration, API contract, allowlist, proxy, dependency, CI không đổi |
| 4.5b | Đảo phiếu (yêu cầu, duyệt, danh sách `/reversals`) | **COMPLETED local 18/12/2026** (chủ dự án nghiệm thu 23:54; commit mã `63b9f5d`, `commitDirty=False`, RunId `20261218-234537-61a0`; chưa push/CI). Kế hoạch đã duyệt `docs/68` (R1-R9; R6: danh sách liên kết tới phiếu đảo, ghi ở `docs/66` 4.1); hướng dẫn, checklist, bằng chứng `docs/69`. Bằng chứng: `Test-Web.ps1` đầy đủ PASS 870/870, 0 FAIL, 0 SKIP, exit 0 (181 E2E thực chạy = 162 + 19 mới; 673 unit = 640 + 33 mới); `-Spec zz-phase45-reversal.spec.ts` 19/19 PASS (`20261218-234249-2d33`). Lần `-Spec` đầu (`20261218-233550-b217`, commit `94708ab`) FAIL 6/19: spec đọc phiếu gốc ngay sau khi bấm gửi, trước khi `POST /api/reversals` ghi xong (lỗi race của spec, không phải Backend); sửa ở `fix1` (`63b9f5d`: `confirmedRequest` dùng `waitForResponse` khẳng định 200/201, `reversalAfterRequest` dùng `expect.poll`; không `waitForTimeout`, không nới assertion). Chủ dự án duyệt hai đổi kỳ vọng test cũ (`shell.test.tsx`, `e2e/documents.spec.ts`). **Baseline mới 673 unit / 181 E2E**, Backend 859 không đổi. Backend, migration, API contract, allowlist, proxy, dependency, CI không đổi; `CI`/`Web CI` NO RUN (chưa push) |
| 4.5c | Kiểm kê: danh sách `/stocktakes` và tạo đợt `/stocktakes/new` | **COMPLETED local 19/12/2026** (chủ dự án nghiệm thu 10:16; commit mã `24d6820`, `commitDirty=False`, RunId `20261219-100813-eab8`; chưa push/CI). Kế hoạch đã duyệt `docs/70` (C1-C13); hướng dẫn, bảng PASS/NOT RUN, checklist `docs/71`. Bằng chứng: `Test-Web.ps1` đầy đủ PASS 927/927, 0 FAIL, 0 SKIP, exit 0 (197 E2E = 181 + 16 mới; 714 unit = 673 + 41 mới). **Baseline mới 714 unit / 197 E2E**, Backend 859 không đổi. Backend, migration, API contract, allowlist, proxy, dependency, CI không đổi; chủ dự án duyệt hai đổi kỳ vọng test cũ (`shell.test.tsx`, `reversal-list.test.tsx`); `CI`/`Web CI` NO RUN (chưa push) |
| 4.5d | Kiểm kê: màn đếm `/stocktakes/{id}` (đếm mù QĐ-B1) | **COMPLETED local 19/12/2026** (chủ dự án nghiệm thu 12:48; commit mã `c4fea53`, `commitDirty=False`, RunId `20261219-123920-f7d0`; chưa push/CI). Kế hoạch đã duyệt `docs/72` (N0-N16 và 8 yêu cầu bổ sung); hướng dẫn, bảng kiểm chứng, lịch sử lỗi, checklist `docs/73`. Bằng chứng: spec riêng 12/12 PASS (RunId `20261219-123649-2313`); `Test-Web.ps1` đầy đủ PASS 1009/1009, 0 FAIL, 0 SKIP, exit 0 (209 E2E = 197 + 12 mới; 784 unit = 714 + 70 mới). **Baseline mới 784 unit / 209 E2E**, Backend 859 không đổi. E2E lần đầu FAIL 6/12 rồi 1/12 do dữ liệu và thời điểm trong spec (quy tắc ghi chú, tồn nguyên, race khẳng định mã trạng thái), đã xử lý bằng fix1 và fix2 chỉ ở `e2e/zz-phase45-stocktake-count.spec.ts`, không đổi mã sản phẩm (`docs/73` mục 9). Backend, migration, API contract, allowlist, proxy, dependency, CI không đổi; đổi kỳ vọng test cũ: `documents.test.tsx` (đếm mù). Kiểm tay trình duyệt/tablet chưa ghi nhận; `CI`/`Web CI` NO RUN (chưa push) |
| 4.5e | Kiểm kê: duyệt và kết quả (`/stocktakes/{id}/review`, kết quả đợt POSTED) | **COMPLETED local 19/12/2026** (chủ dự án nghiệm thu 13:46; commit nghiệm thu `5147bce`, `commitDirty=False`, RunId `20261219-133325-09e5`); chưa push/CI. Kế hoạch đã duyệt `docs/74` (N0-N15 và 7 yêu cầu bổ sung); hướng dẫn, bảng kiểm chứng, lịch sử lỗi, checklist `docs/75`. Bằng chứng: spec riêng 12/12 PASS (RunId `20261219-132955-2b57`); `Test-Web.ps1` đầy đủ PASS 1070/1070, 0 FAIL, 0 SKIP, exit 0 (221 E2E = 209 + 12 mới; 833 unit = 784 + 49 mới). **Baseline mới 833 unit / 221 E2E**, Backend 859 không đổi. Lần chạy đầu 11/12 PASS (RunId `20261219-131953-a599`): fix1 chỉ ở spec và helper E2E, vì Backend chỉ chụp `systemQty` lúc đếm (`docs/75` mục 9); không đổi mã sản phẩm. Backend, migration, API contract, allowlist, proxy, dependency, CI không đổi; không đổi kỳ vọng test cũ. **Còn thiếu E2E riêng, bắt buộc ở 4.5f:** `STOCKTAKE_HISTORY_NEGATIVE`, `IDEMPOTENCY_CONFLICT` qua giao diện, đợt bị hủy ở nơi khác trước khi duyệt, người từng đếm bị ghi đè vẫn không được duyệt. Kiểm tay trình duyệt/tablet chưa ghi nhận; `CI`/`Web CI` NO RUN (chưa push) |
| 4.5S | Bảo mật trước production (S1, S2) | CHƯA LÀM. Đợt riêng sau khi đóng 4.5, trước 4.6; bắt buộc xong trước khi triển khai production (`docs/66` mục 5). Refactor form Xuất/Hủy chỉ làm khi được duyệt riêng |

Baseline Backend giữ nguyên 859 test. Test Admin Web đếm riêng.

**Cải tiến C, Non-blocking CI (chủ dự án duyệt 16/12/2026, `docs/36` mục 10):** đợt nhỏ chỉ cần LOCAL ACCEPTANCE PASS; `CI` và `Web CI` chạy song song, không chặn đợt nhỏ kế tiếp; CI đỏ phải xử lý trước khi nghiệm thu đợt kế tiếp; đợt lớn (4.3e, 4.4, 4.5, 4.6, 4.7) bắt buộc `Test-Full.ps1` PASS và CI xanh.

**Cải tiến D, Documentation-only Acceptance (chủ dự án duyệt 17/12/2026, `docs/36` mục 13):** bổ sung cho B + C. Khi commit nghiệm thu chính thức đã PASS `Test-Full`, `CI`, `Web CI`, commit kế tiếp chỉ cập nhật tài liệu (ghi nhận COMPLETED, đóng giai đoạn, bàn giao) không cần nghiệm thu lại, không chạy lại `Test-Web`/`Test-Full`, không chờ CI của commit đó để chuyển Phase. Bắt buộc `git diff --name-only <commit nghiệm thu chính thức> HEAD` chỉ gồm `docs/**/*.md` và `PROJECT_PROGRESS.md` (không mã nguồn, migration, dependency, baseline, cấu hình, workflow); nếu workflow vẫn chạy thì tiếp tục theo dõi và xử lý lỗi. Không sửa workflow CI. Áp dụng cho commit đóng Phase 4.3 và các Phase sau.

**Quy trình kiểm thử** áp dụng từ 4.2: `docs/36` (chủ dự án duyệt 14/12/2026). Baseline test web đã nghiệm thu: 505 unit test, 104 E2E test (4.4a; trước đó 445 và 100 ở 4.3e; trước đó 384 và 91 ở 4.3d; trước đó 332 và 76 ở 4.3c; trước đó 314 và 68 ở 4.3b; trước đó 252 và 55; số test case, không phải số mục báo cáo; 4.3a đã nâng từ 172 và 44, chủ dự án duyệt 15/12/2026; `Test-Web.ps1` báo 315 mục unit cho 314 test case, chênh một mục so với số test case của Vitest, không gây FAIL). Lịch sử: `docs/36` mục 4.

**Lần `Test-Full` PASS gần nhất được ghi nhận:** `full-20261215-173637` (commit `b5c4928`; Backend 859/859, Admin Web 232/232, FAIL 0, SKIP 0); `CI` #44 và `Web CI` #16 xanh trên cùng commit (theo `docs/36` mục 7; chưa kiểm lại trên GitHub Actions ở lượt lập kế hoạch 4.3).

**Hai bản sửa sau nghiệm thu 4.1:** đã xác nhận 14/12/2026 (`WasteGuardsIT` PASS trong lượt `Test-Full` trên; đọc `.env.local` UTF-8 kiểm riêng theo `docs/34` mục 9, in `True`).

Giới hạn C3 (giới hạn đăng nhập theo IP của máy chủ web) phải xử lý trước khi triển khai production: checklist ở `docs/30` mục 4.

**Đã sửa và đã xác nhận 14/12/2026 (test Backend chập chờn):** `WasteGuardsIT`, ca `an actor demoted while waiting can still waste and loses cost visibility`, từng FAILED trên CI (dòng 134); chạy lại thì xanh, không đổi mã. Nguyên nhân nghi ngờ (chưa chứng minh): test tìm chuỗi `9191` trong toàn bộ JSON nên có thể trùng ngẫu nhiên với mã SKU hoặc mốc thời gian, cùng kiểu lỗi đã gặp ở 3.3.1. Chủ dự án duyệt 14/12/2026: chỉ sửa ca test này để kiểm đúng trường `unitCost`; mã chạy thật không đổi. Một số test khác vẫn tìm chuỗi số trong toàn bộ JSON theo cùng kiểu (chưa sửa).

**Đã sửa và đã xác nhận 14/12/2026 (mã hóa `.env.local`):** `Import-EnvLocal` trong `ops\Common.ps1` đọc file không chỉ định UTF-8, nên trên Windows PowerShell 5.1 giá trị có dấu bị hỏng (đã gặp: họ tên OWNER bootstrap). Chủ dự án duyệt 14/12/2026: đã thêm `-Encoding UTF8` vào `Get-Content`. Lưu `.env.local` bằng UTF-8. Giá trị đã ghi vào database trước đây không tự đổi.
