# Smart Inventory — 04. Quyết định kỹ thuật Backend (Giai đoạn 03)

Ngày chốt: 06/12/2026. Người duyệt: chủ dự án.
Phạm vi tài liệu: các quyết định kỹ thuật và yêu cầu bổ sung đã được duyệt. Tài liệu này không thay đổi nghiệp vụ, phạm vi V1/V2 hay migration đã khóa.

## Trạng thái duyệt

| Nội dung | Trạng thái |
|---|---|
| 10 quyết định kỹ thuật và roadmap (mục 1-11) | ĐÃ DUYỆT 06/12/2026 |
| Kế hoạch đợt 3.1 (kiến trúc, công nghệ, 2 tài khoản DB, RFC 9457, Testcontainers, script PowerShell, Gradle wrapper, tiêu chí nghiệm thu) | ĐÃ DUYỆT 06/12/2026 |
| Nội dung SQL `V3` (kiến trúc phân quyền và bảng GRANT) | ĐÃ DUYỆT 06/12/2026 kèm điều kiện hoàn thiện nhỏ (đã thực hiện). File: `backend/src/main/resources/db/migration/V3__app_role_and_grants.sql` |
| Source code đợt 3.1 | COMPLETED: chủ dự án nghiệm thu 07/12/2026 trên Windows (BUILD SUCCESSFUL, 53 test, commit `03b3b2c`) |
| Kế hoạch đợt 3.2 và quyết định D1-D5 (mục 13) | ĐÃ DUYỆT 07/12/2026 |
| Source code đợt 3.2.1 | COMPLETED: chủ dự án nghiệm thu 07/12/2026 trên Windows (BUILD SUCCESSFUL, 115 test, API thật PASS) |
| Source code đợt 3.2.2 | COMPLETED: chủ dự án nghiệm thu 08/12/2026 trên Windows (BUILD SUCCESSFUL, 131 test, API thật PASS) |
| Source code đợt 3.2.3 | COMPLETED: chủ dự án nghiệm thu 08/12/2026 trên Windows (BUILD SUCCESSFUL, 150 test, API thật PASS) |

Không sửa `V1__init.sql`, `V2__fix_approval_rules.sql`. Mọi thay đổi schema mới dùng `V4__...` trở đi và cần chủ dự án duyệt (V3 đã dùng cho role và GRANT).

## 1. Xác thực
- JWT HS256, hạn 8 giờ, không refresh token. Mật khẩu băm bằng BCrypt.
- Mỗi request đọc `is_active` và `role` từ DB; không tin role trong token. Token chỉ chứa user id, `iss`, `iat`, `exp`.
- Secret ngẫu nhiên tối thiểu 256 bit, lấy từ biến môi trường; ứng dụng không khởi động nếu thiếu hoặc quá ngắn. **Bắt buộc chỉ từ đợt 3.2**; đợt 3.1 chưa có JWT nên không yêu cầu biến này và không sinh secret mặc định.
- Kiểm tra chữ ký, thuật toán (chỉ HS256), issuer và thời hạn.
- Giới hạn số lần đăng nhập thất bại (thông số và cách lưu chốt ở kế hoạch 3.2; không thêm bảng nếu chưa được duyệt migration).
- HTTP 401: chưa xác thực hoặc token không hợp lệ/hết hạn. HTTP 403: đã xác thực nhưng không đủ quyền.
- Không ghi mật khẩu, JWT, secret vào log.
- **Giới hạn đã biết:**
  - Không thu hồi được một token riêng lẻ trước khi hết hạn. Khóa tài khoản và đổi vai trò có hiệu lực ngay vì đọc từ DB mỗi request.
  - Đổi hoặc đặt lại mật khẩu không vô hiệu các token đã cấp; token cũ còn dùng được tối đa 8 giờ nếu tài khoản còn hoạt động. Khi nghi ngờ lộ token: khóa tài khoản.
  - Không có đăng xuất phía server; client xóa token.

## 2. Truy cập dữ liệu
- JPA chỉ cho `app_users`, `suppliers`, `skus`, `sku_units`. Mọi phần còn lại dùng JdbcClient.
- `ddl-auto=validate`, `open-in-view=false`.
- Một nghiệp vụ dùng cả JPA và JdbcClient phải chạy trong cùng một transaction (cùng DataSource, cùng transaction manager). Có test chứng minh: lỗi sau khi ghi bằng JPA thì ghi bằng JdbcClient cũng rollback.

## 3. Công nghệ
- JDK 21 LTS, Kotlin, Gradle Kotlin DSL, Spring Boot 4.x GA.
- Không chọn phiên bản chỉ vì mới nhất. Phiên bản cụ thể được khóa sau khi kiểm tra tương thích Spring Boot, Kotlin, Gradle, Flyway, PostgreSQL JDBC và Testcontainers từ nguồn chính thức và kiểm chứng bằng build thật (đợt 3.1).
- Đã xác minh (tài liệu Spring Boot 4.2): 4.2.0 là bản ổn định; yêu cầu Java 17 trở lên, hỗ trợ đến Java 27; Gradle 8.14 trở lên và 9.x; Spring Framework 7.1.0 trở lên. JDK 21 nằm trong phạm vi hỗ trợ.
- Bộ phiên bản ứng viên (chủ dự án kiểm nguồn chính thức ngày 06/12/2026; chưa khóa cho tới khi build thật xanh):

| Thành phần | Phiên bản | Ghi chú |
|---|---|---|
| JDK | Eclipse Temurin 21.0.12 LTS | Đã xác nhận trên máy; Gradle toolchain Java 21 |
| Spring Boot | 4.2.0 GA | `gradle.properties`; không SNAPSHOT/milestone/RC |
| Gradle | 9.7.0 (`gradle-9.7.0-bin.zip`) | SHA-256 bản phân phối `84fbba45c7f4c64abc77460e1c00f541e9f960e3c7ed2538f1ede19eacd873ae` (nguồn: services.gradle.org/versions/9, đối chiếu danh sách release gradle-distributions trên GitHub). SHA-256 `gradle-wrapper.jar` `7a9ce74cff467ca1bf60a4fcd9f05185acceda4d0f382434d393e17864262c5d`: ĐÃ XÁC MINH khớp gradle.org/release-checksums (chủ dự án, 07/12/2026). Gradle 9.9.3 trước đây nằm NGOÀI dải KGP đã công bố nên bị thay |
| Kotlin plugin | 2.4.21 (ứng viên) | Bảng tương thích KGP (kotlinlang.org): 2.4.20-2.4.21 hỗ trợ Gradle 7.6.3-9.7.0 nên Gradle 9.7.0 nằm trong dải. Spring Boot 4.2.0 hỗ trợ Java 17-27, Gradle 8.14+/9.x, nền tảng Kotlin 2.2 (blog Spring dự kiến dùng Kotlin 2.4). Tổ hợp Boot 4.2.0 + Kotlin 2.4.21 + Gradle 9.7.0 ĐÃ build và chạy 53 test thành công trên máy chủ dự án (07/12/2026). Gradle 9.9.x có bản vá bảo mật nhưng nằm ngoài mọi dải KGP đã công bố; Kotlin 2.5.0 (Gradle tới 9.8.1) chưa xác nhận với Boot 4.2 |
| Flyway, PostgreSQL JDBC, Hibernate, Testcontainers 2.x, Security, Jackson | Theo BOM Spring Boot 4.2.0 | Khóa số cụ thể bằng `.\gradlew.bat dependencies` sau build đầu tiên |
| PostgreSQL | 16 (`postgres:16`) | V3 yêu cầu từ 16 |

## 4. Role Database
- Flyway chạy bằng role sở hữu schema; ứng dụng chạy bằng `smartinv_app` (không sở hữu schema, không quyền quản trị).
- Provisioning development (script PowerShell): admin tạo sẵn `smartinv_owner` (KHÔNG CREATEROLE) và `smartinv_app` NOLOGIN, database thuộc `smartinv_owner`; không duy trì CREATEROLE thường trực. `V3` chỉ kiểm tra và cấp quyền.
- Nhánh dự phòng của `V3`: nếu `smartinv_app` chưa tồn tại và role migration có CREATEROLE/superuser thì tự tạo NOLOGIN; nếu thiếu quyền thì báo lỗi rõ. Nhánh này dành cho Testcontainers (container dùng một lần), không dùng cho development.
- `V3` kiểm tra nghiêm ngặt (PostgreSQL 16, `pg_auth_members`): `smartinv_app` không là thành viên trực tiếp/gián tiếp của bất kỳ role nào (kể cả INHERIT FALSE hoặc chỉ SET, kể cả role đặc quyền `pg_*`); không role nào khác là thành viên (ngoại lệ: role migration do CREATEROLE tự cấp ADMIN OPTION); không sở hữu database/schema/đối tượng; chưa có quyền cấp sẵn (trừ USAGE schema public, CONNECT database); không có default privileges hoặc `ALTER ROLE ... SET` liên quan.
- Cuối `V3` có khối kiểm chứng: PUBLIC không còn quyền trên bảng/function của schema public, không CREATE trên schema, không CONNECT/TEMPORARY trên database; `smartinv_app` có CONNECT, không CREATE/TEMP, không DELETE/TRUNCATE, không UPDATE các bảng bất biến. Thiếu một điều kiện thì rollback toàn bộ.
- Membership ngoại lệ từ role migration tới `smartinv_app` chỉ được chấp nhận khi `INHERIT FALSE` và `SET FALSE` (ADMIN OPTION tùy ý; CREATEROLE mặc định tự cấp admin=true, inherit=false, set=false). Nếu `createrole_self_grant` cấp inherit hoặc set thì V3 từ chối.
- Ngoại lệ USAGE trên schema `public` và CONNECT trên database không được có WITH GRANT OPTION; bước kiểm chứng cuối của V3 từ chối mọi quyền WITH GRANT OPTION của `smartinv_app` và mọi quyền trên `flyway_schema_history`.
- Thu CONNECT/TEMPORARY của PUBLIC chỉ trên database Smart Inventory; không thay đổi quyền database khác trong cluster. Chỉ cấp CONNECT cho role cần thiết.
- Giới hạn đã biết (giữ nguyên): function SECURITY INVOKER nên `smartinv_app` cần quyền DML trên bảng; các cờ bảo vệ (`smartinv.posting`, `smartinv.counting`) chỉ chống nhầm lẫn, không chống SQL cố ý của role có quyền ghi. Không chuyển sang SECURITY DEFINER.
- Hibernate/JPA: các cột không được cấp UPDATE phải đặt `updatable = false` hoặc dùng `JdbcClient` cho câu UPDATE cụ thể (Hibernate cập nhật mọi cột khi dirty-checking).
- **`document_lines` (đã chốt):** chỉ SELECT, INSERT. Không UPDATE/DELETE. Phiếu DRAFT đã lưu sai thì hủy và tạo lại. Nghiệp vụ ghi sổ ngay tạo DRAFT, dòng phiếu và ghi sổ trong cùng một transaction. Đếm lại kiểm kê qua `record_stocktake_count()`.
- **`expected_orders` (đã chốt):** quyền `UPDATE(received_qty, status, expected_date)`. OWNER/MANAGER được đổi `expected_date` của đơn đang `OPEN`; ghi audit ngày cũ, ngày mới và người thực hiện; không đổi `ordered_qty` hay `received_qty` khi chỉ dời ngày; không mở rộng sang Purchase Order của V2. DB chỉ giới hạn theo cột; điều kiện vai trò, trạng thái OPEN và audit do Backend đảm bảo (đợt 3.5) và có test.
- Provisioning dev: `ops/Initialize-DevDatabase.ps1` xử lý role NOLOGIN/LOGIN (chỉ bật LOGIN và đặt mật khẩu khi role chưa LOGIN và chưa có mật khẩu; không đổi mật khẩu role có sẵn).
- `LOGIN` và mật khẩu cấu hình ngoài migration. Không lưu mật khẩu trong migration hoặc GitHub.
- Chỉ cấp quyền tối thiểu; kiểm tra quyền PUBLIC, sequence, identity và EXECUTE function.
- Tách thông tin kết nối Flyway (`spring.flyway.*`) và ứng dụng (`spring.datasource.*`).
- Bản nháp V3 và bảng GRANT chờ duyệt (xem trạng thái ở đầu tài liệu).

## 5. Bootstrap OWNER
- Tạo OWNER từ biến môi trường khi `app_users` trống. Không có mật khẩu mặc định.
- Không ghi mật khẩu vào log. Ghi `audit_log` khi tạo thành công.
- An toàn khi nhiều instance khởi động đồng thời: kiểm tra và tạo trong một transaction có khóa tư vấn; ràng buộc UNIQUE `username` là chốt chặn cuối.
- Hướng dẫn xóa biến môi trường bootstrap sau khi dùng.
- Không cho khóa hoặc hạ quyền OWNER hoạt động cuối cùng (kiểm tra trong transaction, có khóa dòng).

## 6. Hủy phiếu DRAFT
- Người tạo phiếu hoặc MANAGER trở lên. Mọi lần hủy ghi `audit_log`.
- Kiểm tra quyền và trạng thái trong transaction: `UPDATE ... WHERE id = ? AND status = 'DRAFT'`, kiểm tra số dòng bị ảnh hưởng, để không tranh chấp với ghi sổ.
- Đã cập nhật vào `docs/01_business_analysis.md` (mục 2 và mục 5).

## 7. Tham số H
- H = `skus.shelf_life_days`: số ngày sử dụng điển hình còn lại tại thời điểm nhận nguyên liệu, dùng cho cảnh báo `Q_max`.
- Hạn dùng thực tế của lô vẫn lấy từ `lots.expiry_date`.
- Thiếu H thì bỏ qua `Q_max` và giải thích rõ trên màn hình diễn giải.
- Không thêm migration chỉ để tạo cột H riêng.

## 8. Kiểm thử tích hợp
- Testcontainers PostgreSQL 16, chạy Flyway thật trên database trống.
- Kiểm thử nghiệp vụ bằng role `smartinv_app`; kiểm tra SQLSTATE SI001 qua `smartinv_app`; kiểm tra `smartinv_app` không `SET ROLE` sang role quản trị.
- Role PostgreSQL tồn tại ở cấp cluster: các test thay đổi role (tạo role, role đã tồn tại, thiếu CREATEROLE) chạy mỗi kịch bản trong một container riêng. Test không phụ thuộc thứ tự chạy; `gradlew clean build` phải chạy toàn bộ integration test.
- Kiểm thử Flyway trên database trống, khởi động lại (không migrate lại), thứ tự khởi tạo Flyway → DataSource → Hibernate, cấu trúc lỗi RFC 9457 và health endpoint.
- **Tranh chấp OWNER cuối cùng (đợt 3.2):** test hai request đồng thời cùng khóa/hạ quyền hai OWNER còn lại (mỗi request nhìn thấy OWNER kia còn hoạt động) và đồng thời khóa/hạ quyền một OWNER duy nhất; sau cùng luôn còn ít nhất một OWNER hoạt động.
- Test tự động độc lập với database development. Development dùng `smartinv_dev` trong container `smart-inv-pg`.
- Không dùng H2 thay PostgreSQL.

## 9. Lý do duyệt
- Backend ghi `audit_log` (action `APPROVE`) chứa lý do duyệt, cùng transaction với `post_document`.
- Lý do không được để trống.
- Lý do duyệt thuộc `payload_hash` chuẩn hóa.
- Ghi audit thất bại thì rollback toàn bộ nghiệp vụ.
- Request gửi lại không tạo thêm audit duyệt (chống trùng theo `request_id` trong `detail`; có test idempotency của audit).
- Không sửa `post_document` trong V1/V2.

## 10. Cửa sổ tiêu thụ W
- W = 28 ngày trong `application.yml`, đọc bằng `@ConfigurationProperties`.
- Không sửa W từ giao diện, không thêm cột database.

## 11. Roadmap và yêu cầu bổ sung
Đợt: 3.1 Project Setup, Configuration & Flyway; 3.2 Authentication, Authorization & Master Data; 3.3 Inventory Transactions & Idempotency; 3.4 Stocktake & Reversal; 3.5 Alerts, Replenishment, Expected Orders, Audit & CSV Import. Chi tiết mục tiêu, phạm vi, test và nghiệm thu từng đợt nằm trong kế hoạch của đợt đó.

Yêu cầu áp dụng cho toàn giai đoạn:
- **Định dạng lỗi API thống nhất.** Một cấu trúc lỗi duy nhất cho mọi endpoint; không lộ chi tiết SQL hay stack trace.
- **Health check an toàn.** Chỉ trạng thái tổng quát, không lộ thông tin nhạy cảm (phiên bản, URL DB, chi tiết thành phần).
- **Khóa SKU trước khi đọc tồn và phân bổ FEFO.** Trong cùng transaction, khóa theo thứ tự `skus.id` tăng dần (cùng chế độ khóa với `post_document`), rồi mới đọc tồn và phân bổ FEFO.
- **Retry deadlock.** Chỉ với SQLSTATE `40P01`, số lần thử có giới hạn, retry toàn bộ transaction, không retry từng câu lệnh.
- **Test idempotency của audit** (xem mục 9).
- **BigDecimal.** Quy định precision và rounding nằm ở mục dưới.

### Quy định BigDecimal (áp dụng cho đợt 3.3 và 3.5)
- Số lượng tồn và lượng đặt: `Long` theo đơn vị gốc, không dùng số thực dấu phẩy động.
- Số lượng nhập theo đơn vị người dùng: `BigDecimal`, tối đa 6 chữ số thập phân; nhiều hơn thì từ chối, không làm tròn. Quy đổi `entered_qty × factor` phải ra số nguyên đơn vị gốc, nếu không thì từ chối.
- Phép tính gợi ý nhập (`d`, `SS`, `ROP`, `IP`, `Q_thô`, `Q_max`): `MathContext.DECIMAL128`, không làm tròn giữa các bước.
- Làm tròn chỉ ở các điểm sau: `Q` làm tròn lên (CEILING) theo quy cách đặt rồi áp MOQ; hiển thị `d` và các giá trị diễn giải làm tròn HALF_UP đến 3 chữ số thập phân; ngày còn lại hiển thị 1 chữ số thập phân.
- Các quy định này được xác nhận bằng test ở đợt 3.5 (ví dụ mục 4.5 của `01_business_analysis.md`).

## 12. Cấu hình và môi trường đợt 3.1 (đã duyệt kế hoạch 06/12/2026)
- Flyway chạy bằng `smartinv_owner`, DataSource chạy bằng `smartinv_app` (`spring.flyway.user/password` tách khỏi `spring.datasource.*`). Không tắt transaction của Flyway, không `baseline-on-migrate`, không tự repair checksum, `clean-disabled=true` (và `spring.flyway.clean-disabled` không được ghi đè ở profile development).
- Không sinh mật khẩu Spring Security mặc định (cấu hình SecurityConfig tối thiểu, chỉ `/actuator/health` công khai).
- Gradle Wrapper: cài Gradle một lần để sinh wrapper; commit `gradlew`, `gradlew.bat`, `gradle/wrapper/gradle-wrapper.jar`, `gradle-wrapper.properties` (có `distributionSha256Sum` lấy từ gradle.org/release-checksums). `.gitignore` không được loại `gradle-wrapper.jar`.
- Script PowerShell (Windows PowerShell 5.1) trong `ops/`: chạy lại an toàn, không xóa database development, không đụng `smartinv`, `smartinv_test`, `smartinv_upgrade`, không đặt lại mật khẩu role đã tồn tại, dừng khi lệnh Docker/Git/Gradle lỗi, không đưa mật khẩu vào tham số dòng lệnh hay log. `.env.local.example` không chứa bí mật.
- `.gitattributes` giữ LF cho `*.sql`. Trước và sau khi áp dụng phải kiểm tra lại hash V1 (`a86ffa03609b45e5a71440424e30c97ee38fc534`) và V2 (`10150924f917100f107022daafa7743c64ca266e`) bằng `git hash-object`.
- **Idempotency của audit (đợt 3.2 trở đi):** các ghi `audit_log` có khóa nghiệp vụ lặp lại (bootstrap OWNER, hủy phiếu, đổi vai trò...) phải an toàn khi hai request đồng thời cùng khóa: khóa tư vấn hoặc khóa dòng của đối tượng trước khi kiểm tra "đã ghi chưa", cùng transaction với thay đổi nghiệp vụ; có test đồng thời kiểm tra mỗi sự kiện chỉ có đúng một dòng audit.

## Việc kế tiếp
Đợt 3.2.1 đã COMPLETED. Đợt 3.2.2 đã COMPLETED. Đợt 3.2.3 đã COMPLETED. Chưa triển khai 3.2.4 (Integration Testing & Acceptance) cho tới khi chủ dự án xác nhận đã commit, push và đồng bộ GitHub Context của 3.2.3.


## Bổ sung patch 03 (đợt 3.1): sửa V3 khi cluster có nhiều database

Build thật đầu tiên trên Windows (07/12/2026) cho thấy V3 từ chối migrate database thứ hai của cùng cluster, vì `smartinv_app` là role cấp cluster và đã có `CONNECT` trên database thứ nhất (do chính V3 cấp). Phương án A đã được chủ dự án duyệt: mục kiểm tra 1e chấp nhận `CONNECT` không có grant option trên MỌI database; `CREATE`, `TEMPORARY`, grant option trên database khác vẫn bị từ chối. Mọi kiểm tra khác của V3 và kiến trúc role không đổi. V3 chưa được áp dụng trên database nào nên không phát sinh lỗi checksum. Lỗ hổng này không bị phát hiện ở sandbox vì các kịch bản psql chỉ dùng một database.

## Bổ sung patch 01 (đợt 3.1)

- **requestId (RFC 9457)**: `RequestIdFilter` (thứ tự cao nhất, chạy trước Spring Security) nhận `X-Request-Id` nếu khớp `^[A-Za-z0-9._-]{8,64}$`, ngược lại sinh UUID; đặt vào header phản hồi `X-Request-Id`, thuộc tính request và MDC. Thuộc tính `requestId` có trong mọi body lỗi (ProblemDetail từ `ApiExceptionHandler` và JSON 401/403 từ tầng Security), cùng giá trị với header. `logging.pattern.level` in `[requestId]` trên mọi dòng log trong request, gồm log lỗi 500 phía server. Bảng ánh xạ SQLSTATE (`SqlErrorMapper`) không đổi; requestId không chứa SQL, mật khẩu hay dữ liệu nhạy cảm.
- **`.gitignore`**: thêm `.kotlin/`.
- **`ops/preflight.ps1`**: kiểm tra chỉ đọc trước khi build.

## 13. Đợt 3.2: quyết định đã duyệt (07/12/2026)

Kế hoạch 3.2 (API, ma trận phân quyền, package, 4 phần 3.2.1-3.2.4) được duyệt cùng các quyết định sau. Không cần migration V4; V1/V2/V3 không đổi.

- **D1 (đơn vị gốc):** khi tạo SKU, Backend tự tạo trong cùng transaction một dòng `sku_units` với `code` = `base_unit` và `factor` = 1 (mỗi dòng phiếu cần `unit_id`). Hệ quả đã chấp nhận: `guard_sku` (V1) khóa `base_unit` và `track_expiry` ngay sau khi SKU được tạo; nhập sai thì vô hiệu SKU và tạo SKU mã mới. Giao diện (giai đoạn 04) và tài liệu API phải ghi rõ điều này. Đơn vị do người dùng thêm có `factor` >= 2. Triển khai ở 3.2.3.
- **D2 (bootstrap):** biến môi trường `SI_BOOTSTRAP_OWNER_USERNAME`, `SI_BOOTSTRAP_OWNER_PASSWORD`, `SI_BOOTSTRAP_OWNER_FULL_NAME`. Bảng `app_users` trống mà thiếu hoặc sai cấu hình thì ứng dụng dừng khởi động (thông báo nêu tên biến, không in giá trị). Bảng đã có người dùng (kể cả bị khóa) thì bỏ qua, không đổi mật khẩu nào. Không hồi phục được trường hợp DB có người dùng nhưng không còn OWNER hoạt động: cần quản trị DB xử lý bằng SQL.
- **D3 (giới hạn đăng nhập):** 5 lần thất bại trong 15 phút theo (username, IP) thì chặn 15 phút (HTTP 429 `LOGIN_THROTTLED`, header `Retry-After`); trần 30 lần trong 15 phút theo IP. Lưu trong bộ nhớ, không migration. Giới hạn: mất khi khởi động lại, mỗi instance đếm riêng, dùng `remoteAddr` (không tin `X-Forwarded-For`), số khóa bị chặn trên 10.000 nên một cuộc tấn công khối lượng lớn có thể làm bộ đếm cũ bị bỏ bớt.
- **D4 (mật khẩu):** OWNER đặt lại mật khẩu cho người khác (3.2.2). Người dùng tự đổi qua `POST /api/auth/change-password` (triển khai ở 3.2.1), bắt buộc mật khẩu hiện tại, dùng chung bộ đếm thất bại với đăng nhập, ghi audit `USER/CHANGE_PASSWORD` (không có nội dung mật khẩu). Chính sách mật khẩu: 12-72 byte UTF-8 (BCrypt chỉ dùng 72 byte đầu), khác username, khác mật khẩu hiện tại khi đổi. Đổi hoặc đặt lại mật khẩu không vô hiệu token đã cấp (tối đa 8 giờ).
- **D5 (quyền đọc danh mục):** STAFF được đọc NCC, SKU, đơn vị, địa điểm; không được tạo, sửa, vô hiệu.
- **Mặc định nhỏ:** tài khoản bị khóa dùng token cũ nhận 401 (không phải 403); username chuẩn hóa (cắt khoảng trắng, chữ thường, `[a-z0-9][a-z0-9._-]{2,49}`); SKU code chuẩn hóa chữ hoa và bất biến; phân trang `PageResponse`; lỗi validation trả 422 `VALIDATION_FAILED` kèm `errors`; NCC không hoạt động không được gán cho SKU.
- **Khóa tư vấn quản trị người dùng:** mọi thao tác ghi quản trị người dùng và bootstrap lấy cùng một `pg_advisory_xact_lock` (`UserAdminLock`). Thứ tự bắt buộc ở 3.2.2: lấy khóa, đọc lại actor bằng `acquireAndRequireOwner` (actor có thể đã bị khóa hoặc hạ quyền trong lúc chờ: 401 hoặc 403), đọc đối tượng, kiểm tra quy tắc (OWNER cuối cùng), ghi, ghi audit. Audit lặp lại (khóa tài khoản đã khóa) là no-op không tạo dòng audit thứ hai.
- **JWT (3.2.1):** thư viện Nimbus JOSE, lấy qua `spring-security-oauth2-jose` (BOM Spring Security quản lý; `com.nimbusds:nimbus-jose-jwt` đứng riêng không có phiên bản trong BOM, build lỗi lần đầu), HS256 cố định, chỉ claim `sub`, `iss`, `iat`, `exp`. `SI_JWT_SECRET` là Base64 của >= 32 byte; ttl cấu hình được trong khoảng 1 phút đến 8 giờ (mặc định 8 giờ).
- **Audit:** `AuditService.record` bắt buộc chạy trong transaction (`MANDATORY`). Hành động hiện có: `USER/BOOTSTRAP`, `USER/CHANGE_PASSWORD`. Đăng nhập thất bại không ghi audit (cột `actor_id` NOT NULL, chưa có actor).

## 14. Đợt 3.2.2: quản lý người dùng và phân quyền (07/12/2026)

Bảng REST chi tiết của kế hoạch 3.2 đã duyệt không nằm trong repo, nên bảng dưới đây được dựng lại từ `docs/01` mục 2 (quản lý người dùng và vai trò: chỉ OWNER), D4, quy tắc khóa tư vấn (mục 13) và test OWNER cuối cùng (mục 12). Chủ dự án đã duyệt bảng này và bốn quyết định ở cuối mục (08/12/2026).

| Phương thức, đường dẫn | Quyền | Kết quả |
|---|---|---|
| `GET /api/users?q&role&active&page&size` | OWNER | 200 `PageResponse` (trang từ 0, `size` 1-100, mặc định 20; sắp theo username; `q` tìm chuỗi con trong username và họ tên, không phân biệt hoa thường) |
| `GET /api/users/{id}` | OWNER | 200 hoặc 404 `NOT_FOUND` |
| `POST /api/users` `{username, fullName, role, password}` | OWNER | 201; 409 `USERNAME_TAKEN`; 422 `VALIDATION_FAILED` |
| `PATCH /api/users/{id}` `{fullName}` | OWNER | 200; cùng tên là no-op |
| `PUT /api/users/{id}/role` `{role}` | OWNER | 200; cùng vai trò là no-op; 409 `LAST_OWNER` |
| `POST /api/users/{id}/deactivate` | OWNER | 200; đã khóa là no-op; 409 `LAST_OWNER` |
| `POST /api/users/{id}/activate` | OWNER | 200; đang hoạt động là no-op |
| `POST /api/users/{id}/reset-password` `{newPassword}` | OWNER | 204; 422 nếu vi phạm chính sách; 422 `SELF_RESET_NOT_ALLOWED` khi đặt lại cho chính mình |

- STAFF và MANAGER nhận 403, không đăng nhập nhận 401 trên mọi đường trên. Chặn ở `SecurityConfig` (role đọc từ database mỗi request) và đọc lại actor sau khi lấy khóa (`acquireAndRequireOwner`).
- **OWNER cuối cùng:** hạ quyền hoặc khóa một OWNER đang hoạt động mà không còn OWNER hoạt động nào khác bị từ chối (409 `LAST_OWNER`). Tự hạ quyền hoặc tự khóa được phép khi còn OWNER khác.
- **Idempotency của audit:** thao tác lặp lại (khóa tài khoản đã khóa, mở lại tài khoản đang hoạt động, cùng vai trò, cùng tên) trả trạng thái hiện tại và không ghi dòng audit thứ hai.
- **Audit (`entity_type = USER`):** `CREATE` (username, role), `UPDATE` (fullName từ/đến), `CHANGE_ROLE` (từ/đến), `DEACTIVATE`, `ACTIVATE`, `RESET_PASSWORD`. Không có mật khẩu hay hash trong audit, log hay response.
- Không có xóa người dùng (không có `DELETE` cho `smartinv_app`); khóa tài khoản là cách vô hiệu. Không có V4.
- Bốn quyết định đã duyệt: chỉ đổi họ tên qua `PATCH` (username bất biến, vai trò đổi qua endpoint riêng để audit rõ); đặt lại mật khẩu cho chính mình bị từ chối vì phải dùng `change-password`; đặt lại mật khẩu của tài khoản đang bị khóa được phép.

## 15. Đợt 3.2.3: dữ liệu danh mục (08/12/2026)

Như mục 14, bảng REST chi tiết của kế hoạch 3.2 đã duyệt không nằm trong repo; bảng dưới đây dựng lại từ `docs/01` mục 2 (tạo/sửa SKU, đơn vị, NCC: OWNER, MANAGER), D1, D5, các mặc định nhỏ ở mục 13, quyền của V3 (`locations` chỉ SELECT; `sku_units` chỉ SELECT, INSERT) và trigger của V1 (`guard_sku`, `trg_unit_immutable`). Chủ dự án đã duyệt bảng này và các mặc định ở cuối mục (08/12/2026).

| Phương thức, đường dẫn | Quyền | Kết quả |
|---|---|---|
| `GET /api/locations`, `GET /api/locations/{id}` | mọi vai trò | 200 hoặc 404. Địa điểm CHỈ ĐỌC (không có API ghi) |
| `GET /api/suppliers?q&active&page&size`, `GET /api/suppliers/{id}` | mọi vai trò | 200 `PageResponse` hoặc 404 |
| `POST /api/suppliers` `{name, leadTimeDays?}` | OWNER, MANAGER | 201; 409 `SUPPLIER_NAME_TAKEN`; 422 |
| `PUT /api/suppliers/{id}` `{name, leadTimeDays}` | OWNER, MANAGER | 200; thay toàn bộ trường sửa được (`leadTimeDays` null là xóa); cùng giá trị là no-op |
| `POST /api/suppliers/{id}/deactivate`, `/activate` | OWNER, MANAGER | 200; lặp lại là no-op |
| `GET /api/skus?q&category&active&supplierId&page&size` | mọi vai trò | 200 `PageResponse` (trường tóm tắt) |
| `GET /api/skus/{id}`, `GET /api/skus/{id}/units` | mọi vai trò | 200 (chi tiết kèm đơn vị) hoặc 404 |
| `POST /api/skus` | OWNER, MANAGER | 201; 409 `SKU_CODE_TAKEN`; 422 |
| `PUT /api/skus/{id}` | OWNER, MANAGER | 200; không đổi `code`, `baseUnit`, `trackExpiry` (bị bỏ qua nếu gửi) |
| `POST /api/skus/{id}/deactivate`, `/activate` | OWNER, MANAGER | 200; lặp lại là no-op |
| `POST /api/skus/{id}/units` `{code, factor}` | OWNER, MANAGER | 201 (trả chi tiết SKU); 409 `UNIT_CODE_TAKEN`; 422 |

- **D1 (đã duyệt, triển khai ở đây):** tạo SKU sinh cùng transaction một dòng `sku_units` (`code` = `baseUnit`, `factor` = 1). `guard_sku` khóa `baseUnit` và `trackExpiry` ngay sau đó; nhập sai thì vô hiệu SKU và tạo mã mới.
- **D5 (đã duyệt):** STAFF đọc được NCC, SKU, đơn vị, địa điểm; không tạo, sửa, vô hiệu.
- **Đơn vị:** `factor` >= 2, mã không trùng trong SKU (kể cả đơn vị gốc), chuẩn hóa chữ thường, 1-20 ký tự chữ (có dấu được), số, `.`, `_`, `-`, khoảng trắng. Đơn vị bất biến: không sửa, không xóa.
- **SKU:** mã chuẩn hóa chữ hoa, `[A-Z0-9][A-Z0-9._-]{1,39}`, bất biến. `baseUnit` thuộc `g`, `ml`, `piece`. Mặc định khi tạo: `minStock` 0, `reviewDays` 7, `safetyDays` 2, `expiryWarnDays` 7. Ràng buộc theo CHECK của V1 (`reviewDays` >= 1, `shelfLifeDays` > 0, `orderPackQty` > 0, `moqQty` > 0, các trường còn lại >= 0), kiểm ở Backend để trả 422 theo từng trường. `manualDailyUsage`: tối đa 3 chữ số thập phân.
- **NCC không hoạt động** không được gán mới cho SKU (422); SKU đang giữ NCC đã khóa vẫn giữ được.
- **Audit:** `SUPPLIER` và `SKU` có `CREATE`, `UPDATE` (chi tiết `changes` từ/đến), `DEACTIVATE`, `ACTIVATE`; `SKU` có thêm `ADD_UNIT`. Thao tác không đổi gì thì không ghi audit.
- **Đua tạo cùng mã:** kiểm tra trước và ràng buộc UNIQUE của database; yêu cầu thua nhận 409. Không dùng khóa tư vấn (không có luật liên đối tượng như OWNER cuối cùng).
- Mặc định đã chọn khi dựng lại bảng (chủ dự án đã duyệt 08/12/2026): `PUT` thay toàn bộ trường sửa được thay vì `PATCH` từng phần; tên NCC so khớp chính xác sau khi cắt khoảng trắng; thêm đơn vị cho SKU đang bị khóa được phép; không có API ghi `locations`; audit cho dữ liệu danh mục; không có V4.


## 16. Đợt 3.2.4: tự động hóa kiểm thử (08/12/2026, COMPLETED)
- Đã duyệt: container PostgreSQL 16 dùng một lần mỗi lần chạy; báo cáo JSON + JUnit XML; CI chạy Gradle và E2E trong một job trên ubuntu-latest; phạm vi gồm tự động hóa và nghiệm thu tổng thể 3.2.
- Thiết kế: runId riêng, cleanup chỉ động vào container/tiến trình của chính lần chạy; Backend E2E cổng ngẫu nhiên, ngưỡng IP-throttle nâng lên 10000 chỉ cho Backend này (test 429 dùng tài khoản riêng, 5 lần sai); mật khẩu/secret chỉ qua biến môi trường hoặc env-file tạm; `-SkipBuild` kiểm bằng dấu build theo hash nội dung (nguồn, jar, JUnit); 150 test là mức tối thiểu (`-MinUnitTests`).
- Không đổi nghiệp vụ, không V4.

## 17. Đợt 3.3.1: Inventory Foundation & Inbound (09/12/2026, COMPLETED, Test-All 337/337 PASS)
Phạm vi: nhập kho (RECEIPT), tồn đầu kỳ (OPENING), preview nhập, xem phiếu. Không V4, V1/V2/V3 không đổi, chưa có xuất/hủy (3.3.2), danh sách/lọc (3.3.3), đảo phiếu/kiểm kê (3.4).

### Quyết định đã duyệt và cách thực hiện
- D1 một transaction: tạo phiếu DRAFT, lô, dòng và gọi `post_document` trong cùng transaction; không có phiếu DRAFT RECEIPT/OPENING nào được lưu.
- D2 `requestId` là trường body (UUID bắt buộc), khác header trace `X-Request-Id`. Lần đầu 201 + `Location`; gửi lại hợp lệ 200 + `Idempotent-Replayed: true`.
- D3 `payload_hash` = `v1:` + SHA-256 của JSON chuẩn hóa: loại phiếu, `occurredAt` (chỉ khi client gửi, quy UTC micro; không gửi là `null`), ghi chú và TOÀN BỘ dòng theo ĐÚNG thứ tự (không sắp xếp, không gộp, không bỏ dòng trùng). Số chuẩn hóa (`1.50` = `1.5`). Không gồm `requestId` và `confirmLargeQuantity`. Actor so riêng: cùng requestId khác actor, loại phiếu, occurredAt hoặc nội dung -> 409 `IDEMPOTENCY_CONFLICT`. Đổi so với đề xuất ban đầu: giữ thứ tự dòng (thay vì sắp xếp) vì mã lô tự sinh và thứ tự response phụ thuộc thứ tự dòng.
- D4 khóa theo thứ tự: khóa tư vấn `si-inv-req:<requestId>` -> đọc lại actor -> tra idempotency -> khóa SKU `FOR NO KEY UPDATE` theo id tăng dần -> INSERT -> `post_document`.
- D5 lô (bất biến, không bao giờ tự cập nhật hạn hoặc giá): dòng không có `lotCode` luôn tạo lô mới, mã `R<docId>-<n>` (OPENING: `O<docId>-<n>`). Lô đã có: hạn phải bằng nhau; không gửi `unitCost` thì dùng lại bình thường; gửi `unitCost` thì phải bằng giá lô, lô chưa có giá mà dòng gửi giá thì xung đột (409 `LOT_CONFLICT`). Nhiều dòng cùng (SKU, mã lô) trong một phiếu phải mô tả giống nhau. STAFF gửi `unitCost` ở BẤT KỲ dòng nào (lô mới hay lô đã có) -> 422 `UNIT_COST_NOT_ALLOWED` bất kể giá trị (chặn dò giá; từ 4.5S Backend là chốt chặn chính, kiểm sau idempotency, bằng vai trò đọc lại trong transaction). 4.5S S3: tổng tồn một SKU không vượt Long.MAX; mọi đường tăng tồn kiểm dưới khóa SKU trước khi ghi, vượt -> 422 `STOCK_TOTAL_OVERFLOW` (`SkuTotalGuard`).
- D7 OPENING: chỉ áp luật của DB (MANAGER trở lên, SecurityConfig + DB). BA không nói về số lần OPENING cho một SKU hoặc kho, nên 3.3.1 KHÔNG thêm giới hạn nào (xem mục cần duyệt).
- D10 dòng tách lô theo đơn vị gốc thuộc 3.3.2 (xuất); 3.3.1 không có dòng tách.
- Số lượng nhập lớn (chỉ RECEIPT): tổng đơn vị gốc của SKU trong phiếu > 3 lần trung vị các phiếu RECEIPT POSTED trước đó của SKU (>= 3 lần, loại phiếu đã bị đảo và OPENING) -> 409 `CONFIRMATION_REQUIRED` kèm `items`; gửi lại với `confirmLargeQuantity = true`.
- Cận hạn là cảnh báo tính từ dữ liệu đã lưu (không lưu riêng), nên phát lại cho cùng kết quả. Lô hết hạn -> 422 `LOT_EXPIRED`; SKU bị khóa -> 422 `SKU_INACTIVE`.
- `unitCost`: chỉ OWNER/MANAGER thấy (null với STAFF) ở response ghi, `GET /api/documents/{id}`, phát lại; preview không nhận và không trả; biến động không có giá; thông báo lỗi không chứa giá/hạn của lô có sẵn. Vai trò dùng để che là vai trò đọc lại sau khi chờ khóa.
- Deadlock: `DeadlockRetry` chỉ với SQLSTATE 40P01, tối đa 3 lần, mỗi lần chạy lại TOÀN BỘ khối trong transaction MỚI; hết lượt -> 503 `RETRY_LATER` + `Retry-After`. SI409 chỉ còn là đường dự phòng (chạy lại một lần để đọc kết quả đã lưu).
- Đọc lại quyền sau khi chờ khóa (ghi): actor bị khóa -> 401, bị hạ vai trò -> 403 (OPENING) hoặc ẩn giá nhập, và không ghi gì.
- `occurredAt` tùy chọn, ISO-8601 có múi giờ; vắng thì dùng `clock_timestamp()` của DB (không lệch đồng hồ JVM/DB). Giới hạn lùi ngày do `post_document` (5 phút / 48 giờ).

### Mã lỗi mới
`CONFIRMATION_REQUIRED` 409, `IDEMPOTENCY_CONFLICT` 409, `LOT_CONFLICT` 409, `UNIT_COST_NOT_ALLOWED` 422, `LOT_EXPIRED` 422, `SKU_INACTIVE` 422, `VALUE_OUT_OF_RANGE` 422 (SQLSTATE 22003), `RETRY_LATER` 503. `ApiException` có thêm `extras` (thuộc tính bổ sung của body lỗi).

### Ba quyết định đã được chủ dự án duyệt 09/12/2026 (nội dung dưới đây giữ nguyên)
1. D7: BA không quy định ai được nhập tồn đầu kỳ ngoài DB (MANAGER+) và có cho nhiều bản ghi OPENING cho một SKU/kho hay không. 3.3.1 chỉ áp luật DB.
2. Từ chối `unitCost` của STAFF trên lô có sẵn (mã `UNIT_COST_NOT_ALLOWED`): quy tắc bảo mật thêm vào D5, cần xác nhận.
3. 3.3.2 (FEFO xuất lùi ngày): đề xuất loại lô có biến động đầu tiên sau `occurred_at` của phiếu xuất; xét hạn theo ngày `occurred_at` ở Asia/Ho_Chi_Minh; phân bổ từ tồn hiện tại. Chưa triển khai.

Điều kiện trước 3.3.2 (chủ dự án yêu cầu): làm rõ nguy cơ xuất vượt lượng tồn tại thời điểm nghiệp vụ khi phân bổ theo tồn hiện tại, vì lô được dùng lại có thể nhận thêm hàng sau `occurredAt`.

Đã giải quyết ở mục 18 (đợt 3.3.2): phương án A, tồn lịch sử theo lô.

## 18. Đợt 3.3.2: Outbound & FEFO (10/12/2026, COMPLETED, Test-All 425/425 PASS)
Phạm vi: xuất kho (ISSUE), phân bổ FEFO, ghi đè FEFO, preview xuất, thành phần giảm tồn dùng chung. Không V4; V1/V2/V3 không đổi; không đổi hành vi nhập kho; chưa có WASTE (3.3.3), danh sách/lọc (3.3.3), đảo phiếu/kiểm kê (3.4).

### API
- `POST /api/issues/preview` (mọi vai trò, chỉ đọc, không khóa): trả `feasible`, phân bổ đề xuất, lô ứng viên (`availableAtTime`, `currentQty`, `fefoRank`, `daysLeft`), danh sách thiếu. Chỉ để tham khảo: khi ghi sổ hệ thống tính lại sau khi giữ khóa.
- `POST /api/issues` (mọi vai trò): tạo phiếu và ghi sổ trong MỘT transaction. 201 + `Location`; gửi lại hợp lệ 200 + `Idempotent-Replayed: true`.
- `GET /api/documents/{id}` không đổi (`fefoOverrideReason` đã có sẵn ở `LineView` từ 3.3.1).
- Dòng tự động: `skuId`, `unitId`, `enteredQty`. Dòng chỉ định lô: thêm `lotId` và `fefoOverrideReason` (3-200 ký tự); luôn là FEFO override, yêu cầu MANAGER trở lên, STAFF -> 403 `PERMISSION_DENIED`. Phiếu xuất chỉ có ghi chú tùy chọn (`note`, tối đa 500 ký tự; lưu ở `documents.reason`).

### Quyết định đã duyệt (10/12/2026)
1. Tồn lịch sử, phương án A: lượng được xuất khỏi một lô = `max(0, min(tồn tại t, tồn chạy sau từng biến động có occurred_at > t, tồn hiện tại))`, t = `occurredAt`. Thứ tự biến động là (`occurred_at`, `id`); biến động có `occurred_at <= t` tính là đã xảy ra (phiếu mới luôn nằm sau chúng). Lô chưa tồn tại tại t cho 0.
2. Kiểm tra nằm ở Backend, trong transaction, SAU khi khóa SKU; không V4.
3. SKU bị vô hiệu vẫn được xuất phần tồn còn lại.
4. Chỉ định lô luôn tính là FEFO override (MANAGER trở lên, bắt buộc lý do), kể cả khi lô đó vốn là lô FEFO đầu tiên.
5. Thứ tự FEFO: `expiry_date ASC NULLS LAST, created_at ASC, id ASC` (trong cùng một SKU); SKU không theo dõi hạn dùng chỉ còn `created_at, id`.
6. Lô hết hạn theo ngày `occurredAt` (Asia/Ho_Chi_Minh) không được xuất: tự động thì bỏ qua, chỉ định thì 422 `LOT_EXPIRED`.

### Thành phần
- `HistoricalStock` (thuần): toán tồn lịch sử một lô; KHÔNG biết hạn dùng.
- `LotAvailability`: một câu SQL window (`CAPS_SQL`) trả `cap` và `cur` theo lô; KHÔNG lọc hạn dùng. Điều kiện hạn nằm ở `OutboundSupport` để WASTE (3.3.3, được xuất lô hết hạn) dùng lại phần tồn lịch sử.
- `ReductionAllocator` (thuần): giữ `atTime`/`now` còn lại theo LÔ xuyên suốt phiếu (nhiều dòng cùng SKU không lấy trùng); xử lý dòng chỉ định lô TRƯỚC (theo thứ tự dòng) rồi dòng tự động; dòng chỉ định bị chặn bởi giới hạn lịch sử còn lại của đúng lô đó; thiếu ở bất kỳ dòng nào thì từ chối cả phiếu.
- `SplitLines` (thuần): dòng không tách giữ nguyên số lượng và đơn vị; dòng tách dùng đơn vị đã nhập nếu `baseQty/factor` chính xác trong 6 chữ số thập phân, ngược lại dùng đơn vị gốc; luôn `enteredQty x factor = baseQty`.
- `OutboundService`: khóa tư vấn `requestId` -> đọc lại actor (quyền ghi đè kiểm tra SAU khi chờ khóa) -> tra idempotency -> khóa SKU tăng dần -> tính lại tồn lịch sử và phân bổ -> INSERT phiếu, dòng -> `post_document` -> audit `FEFO_OVERRIDE` -> đọc lại phiếu. Bao ngoài `DeadlockRetry`.

### Idempotency và audit
- `payload_hash` (`v1:` + SHA-256): loại phiếu `ISSUE`, `occurredAt` (nếu gửi), ghi chú, toàn bộ dòng theo thứ tự gồm `lotId` và lý do ghi đè. Cùng requestId khác actor, lô, lý do, số lượng, thời gian hoặc ghi chú -> 409 `IDEMPOTENCY_CONFLICT`.
- Audit `FEFO_OVERRIDE` (entity `document`, một dòng cho mỗi dòng chỉ định lô; detail: `lineIndex`, `skuId`, `lotId`, `baseQty`, `reason`, `fefoFirstLotId` = lô FEFO sẽ chọn đầu tiên lúc đó) được ghi trong CÙNG transaction với `post_document`; lỗi ghi audit làm rollback cả phiếu. Gửi lại trả kết quả cũ ở bước tra idempotency nên không ghi audit lần hai.

### Mã lỗi
- 409 `INSUFFICIENT_STOCK`: tồn hiện tại không đủ. 409 `INSUFFICIENT_STOCK_AT_TIME`: tồn hiện tại đủ nhưng tồn tại thời điểm nghiệp vụ không đủ. Cả hai kèm `items[]`: `code`, `skuId`, `skuCode`, `lotId`/`lotCode` (dòng chỉ định lô), `requested`, `availableAtTime`, `availableNow`, `baseUnit`. Nếu có mục `INSUFFICIENT_STOCK` thì mã chung là `INSUFFICIENT_STOCK`. Không ghi gì. Không chứa giá nhập.
- 422 `LOT_EXPIRED` (lô chỉ định đã hết hạn), 422 `VALIDATION_FAILED` (thiếu lý do, lý do không đi cùng lô, lô không thuộc SKU, quy đổi lẻ...), 403 `PERMISSION_DENIED`. Xuất lùi quá 48 giờ hoặc STAFF quá 5 phút: lỗi của `post_document` (SI003, SI002).

### Giới hạn đã biết
- Kiểm tra tồn tại thời điểm nghiệp vụ chỉ nằm ở Backend (an toàn khi đồng thời vì chạy sau khóa SKU). DB chỉ ràng buộc tồn HIỆN TẠI không âm (`ck_balance_non_negative`). Người có quyền SQL trực tiếp vẫn có thể ghi phiếu xuất lùi làm tồn âm tại thời điểm nghiệp vụ mà DB không chặn.
- Preview chỉ để tham khảo: kết quả có thể khác lúc ghi sổ.
- Khi nhiều lô có cùng SKU được dùng lại sau `occurredAt` (nhập thêm vào lô cũ) thì lô đó chỉ xuất lùi được phần tồn đã có tại t; phần nhập sau không dùng cho phiếu lùi ngày.
- Báo cáo số liệu thiếu hàng theo SKU cộng cả dòng chỉ định lô và dòng tự động của SKU đó; mục thiếu của dòng chỉ định lô mang số liệu của đúng lô.

### Kết quả nghiệm thu (10/12/2026, Windows)
`Test-All.ps1` 425/425 PASS, 0 FAIL, 0 SKIP, mã thoát 0; Gradle 301 test; Unit 307/307; `Issues` E2E 11/11; 337 test cũ vẫn PASS; Migration/Cleanup PASS. Giới hạn kiểm tra tồn lịch sử chỉ ở Backend (mục "Giới hạn đã biết") được giữ nguyên.

## 19. Đợt 3.3.3a: WASTE - hủy hàng (11/12/2026, COMPLETED, Test-All 489/489 PASS)
Phạm vi: hủy hàng (WASTE) và preview hủy. Không V4; V1/V2/V3 không đổi; không đổi hành vi RECEIPT, OPENING, ISSUE đã nghiệm thu. Chưa có danh sách/lọc phiếu (3.3.3b), nhóm `/api/inventory/*` (3.3.3c), đảo phiếu/kiểm kê/hủy DRAFT (3.4).

### Thay đổi phạm vi (chủ dự án duyệt 11/12/2026)
- Endpoint hủy phiếu DRAFT chuyển từ 3.3.3 sang 3.4. Lý do: 3.3.x chưa có nghiệp vụ lưu nháp. Mọi phiếu RECEIPT/OPENING/ISSUE/WASTE được tạo và ghi sổ trong MỘT transaction nên không có phiếu DRAFT nào được lưu. Chỉ khi có nháp thật (đợt kiểm kê, yêu cầu đảo ở 3.4) mới cần hủy DRAFT / trạng thái `CANCELLED`. Vòng đời quan sát được ở 3.3.3b vì vậy chỉ gồm `POSTED` (và `REVERSED` từ 3.4).
- Nhóm đọc `/api/inventory/*` được duyệt thêm (3.3.3c); bảng API chính thức bên dưới là MỘT contract duy nhất cho cả nhóm kho, các đợt sau chỉ đổi cột trạng thái, không định nghĩa lại.

### Quyết định đã duyệt (11/12/2026)
1. Lý do hủy là văn bản tự do 3-200 ký tự, bắt buộc, lưu ở `documents.reason` (DB có CHECK không rỗng). Không có mã lý do (schema không có cột, không V4), không có `note` riêng.
2. Hủy lô chưa hết hạn được phép. Mọi dòng PHẢI chỉ định đích danh lô (BA 3.3); không có phân bổ FEFO tự động.
3. STAFF được chỉ định lô: không áp dụng quyền hay lý do FEFO override của ISSUE. Dòng hủy có `fefoOverrideReason` bị từ chối 422 (`lines[i].fefoOverrideReason`). Không ghi audit `FEFO_OVERRIDE`; audit chỉ có dòng `POST` do `post_document` ghi.
4. Lô hết hạn hủy được (`post_document` chỉ chặn hạn với loại khác WASTE). SKU bị vô hiệu vẫn hủy được phần tồn còn lại.
5. Hủy KHÔNG tính vào tiêu thụ `d`: view `v_daily_consumption` chỉ lấy `doc_type = 'ISSUE'`; test khóa điều này.
6. Quyền: mọi vai trò (OWNER, MANAGER, STAFF) hủy và xem preview được; ghi lùi theo luật chung của `post_document` (STAFF tối đa 5 phút, MANAGER/OWNER tối đa 48 giờ).

### API
- `POST /api/wastes/preview` (mọi vai trò, chỉ đọc, không khóa): `occurredAt?`, `lines[]`. Trả `feasible`, `lines` (như phiếu sẽ ghi), `shortages`, `lots` (CHỈ các lô được nêu: `currentQty`, `availableAtTime`, `expired`, `daysLeft`; không giá nhập), `note`. Chỉ để tham khảo: ghi sổ tính lại sau khi giữ khóa.
- `POST /api/wastes` (mọi vai trò): `requestId` (UUID), `occurredAt?`, `reason`, `lines[]` với `skuId`, `unitId`, `enteredQty`, `lotId`. Tạo phiếu và ghi sổ trong MỘT transaction. 201 + `Location`; gửi lại hợp lệ 200 + `Idempotent-Replayed: true`. Response là `DocumentView` (cùng `GET /api/documents/{id}`; STAFF không thấy `unitCost`).
- Lỗi: 422 `VALIDATION_FAILED` (thiếu/ngắn/dài `reason`, thiếu `lotId`, lô không tồn tại hoặc không thuộc SKU, quy đổi lẻ, `fefoOverrideReason`), 409 `INSUFFICIENT_STOCK` (tồn hiện tại của lô không đủ) và 409 `INSUFFICIENT_STOCK_AT_TIME` (hiện tại đủ, tại thời điểm nghiệp vụ không đủ), cả hai kèm `items[]` có `lotId`, `lotCode`, `requested`, `availableAtTime`, `availableNow`; 403 ghi lùi quá quyền (SI002); 409 `IDEMPOTENCY_CONFLICT`.

### Thực hiện (tái dùng, không sao chép nghiệp vụ)
- `WasteService` theo đúng khuôn `OutboundService`: khóa tư vấn `si-inv-req:<requestId>` -> đọc lại actor (đã chờ khóa) -> tra idempotency (actor + `doc_type` `WASTE` + hash) -> khóa SKU tăng dần -> TÍNH LẠI tồn lịch sử sau khi giữ khóa -> INSERT phiếu và dòng -> `post_document` -> đọc lại phiếu. Bao ngoài `DeadlockRetry`.
- Tồn lịch sử: `OutboundSupport.plan` -> `LotAvailability.CAPS_SQL` -> `ReductionAllocator` (mọi dòng là dòng chỉ định lô). Trạng thái còn lại theo LÔ xuyên suốt phiếu nên nhiều dòng cùng lô dùng chung tồn; thiếu ở bất kỳ dòng nào thì từ chối cả phiếu. Hủy lô hết hạn cũng bị chặn bởi tồn lịch sử của lô đó.
- Thay đổi duy nhất ở mã đã nghiệm thu, đều không đổi hành vi: `OutboundSupport.plan` thêm tham số `allowExpiredLots` (mặc định `false`, nên ISSUE giữ nguyên: lô hết hạn vẫn bị bỏ qua khi tự động và 422 `LOT_EXPIRED` khi chỉ định; WASTE truyền `true`); `IssueRequestParser.parseRequestId/parseOccurredAt` đổi từ `private` sang `internal` để dùng chung.
- `payload_hash` (`v1:` + SHA-256): loại `WASTE`, `occurredAt` (nếu gửi), `reason`, toàn bộ dòng theo thứ tự gồm `lotId`. Cùng `requestId` khác actor, lý do, lô, số lượng, thời gian, thứ tự dòng hoặc loại phiếu (ISSUE/WASTE) -> 409 `IDEMPOTENCY_CONFLICT`.

### Bảng API chính thức của nhóm kho (một contract duy nhất)
| Method và đường dẫn | Vai trò | Đợt | Trạng thái |
|---|---|---|---|
| `POST /api/receipts/preview`, `POST /api/receipts` | mọi vai trò | 3.3.1 | COMPLETED |
| `POST /api/openings` | OWNER, MANAGER | 3.3.1 | COMPLETED |
| `GET /api/documents/{id}` | mọi vai trò (giá nhập: OWNER, MANAGER) | 3.3.1 | COMPLETED |
| `POST /api/issues/preview`, `POST /api/issues` | mọi vai trò (chỉ định lô: OWNER, MANAGER + lý do) | 3.3.2 | COMPLETED |
| `POST /api/wastes/preview`, `POST /api/wastes` | mọi vai trò | 3.3.3a | COMPLETED |
| `GET /api/documents` (danh sách, lọc, phân trang) | mọi vai trò (danh sách không chứa giá nhập) | 3.3.3b | COMPLETED |
| `GET /api/inventory/stock` (tồn theo SKU), `GET /api/inventory/lots` (lô và số dư), `GET /api/inventory/movements` (sổ cái) | mọi vai trò (giá nhập của lô: OWNER, MANAGER) | 3.3.3c | COMPLETED |
| Hủy phiếu DRAFT, đảo phiếu, kiểm kê | theo BA | 3.4 | chưa làm |

### Quy ước hạn dùng đã đối chiếu với BA và DB (áp dụng ở 3.3.3c; đã triển khai, xem mục 21)
- Ngày hiện hành là ngày Asia/Ho_Chi_Minh. Lô hết hạn khi `expiry_date < ngày hiện hành`; ngày ghi trên lô vẫn dùng được đến hết ngày đó. Khớp BA 3.6 và `post_document` (DB chặn khi `expiry_date <` ngày của `occurred_at`) và `ExpiryRules.isExpired`.
- `daysLeft` giữ đúng nghĩa đã nghiệm thu ở 3.3.1 và 3.3.2 (`ExpiryRules.daysLeft`): số ngày còn lại tính đến hết ngày hạn, `0` đúng ngày hạn, âm khi đã hết hạn. Đại lượng `k = hạn - hôm nay + 1` của BA 4.3 (dùng cho gợi ý nhập, 3.5) bằng `daysLeft + 1`, được tính riêng ở đó và không đổi tên `daysLeft`.
- Trạng thái hạn dùng: `EXPIRED` khi `daysLeft < 0`; `NEAR` khi chưa hết hạn và `daysLeft <= expiry_warn_days` của SKU; `OK` còn lại; `NO_EXPIRY` khi lô không có `expiry_date` (SKU không theo dõi hạn dùng). Lô `NO_EXPIRY`: `expiryDate` và `daysLeft` là `null`, không tính vào cận hạn hay hết hạn, xếp sau cùng theo FEFO (`NULLS LAST`).
- SKU vô hiệu còn tồn VẪN xuất hiện trong kết quả tra cứu kho (có cờ `isActive`; lọc theo trạng thái là tùy chọn, mặc định không loại).
- Các điểm trên được xác nhận lại trong kế hoạch 3.3.3c trước khi viết mã.

### Giới hạn đã biết
- Kiểm tra tồn tại thời điểm nghiệp vụ chỉ nằm ở Backend (an toàn khi đồng thời vì chạy sau khóa SKU); DB chỉ chặn tồn HIỆN TẠI âm. Người có quyền SQL trực tiếp vẫn có thể ghi phiếu hủy lùi làm tồn âm tại thời điểm nghiệp vụ. Giữ nguyên ghi chú ở mục 18.
- Preview chỉ để tham khảo; kết quả ghi sổ có thể khác.
- Không có mã lý do hủy có cấu trúc (không V4): báo cáo hủy theo nhóm lý do phải đọc văn bản tự do.

### Kết quả nghiệm thu (11/12/2026, Windows)
`Test-All.ps1` 489/489 PASS, 0 FAIL, 0 SKIP, mã thoát 0; Gradle 354 test; Unit 360/360; `Wastes` E2E 11/11; 425 test cũ vẫn PASS; Migration/Cleanup PASS. Giới hạn kiểm tra tồn lịch sử chỉ ở Backend (mục "Giới hạn đã biết" ở trên và mục 18) được giữ nguyên.

## 20. Đợt 3.3.3b: danh sách phiếu `GET /api/documents` (11/12/2026, COMPLETED, Test-All 512/512 PASS)
Phạm vi: chỉ endpoint danh sách (chỉ đọc). Không V4; V1/V2/V3 không đổi; không đổi hành vi RECEIPT, OPENING, ISSUE, WASTE; `GET /api/documents/{id}` giữ nguyên. Chưa có `/api/inventory/*` (3.3.3c).

### Quyết định đã duyệt (11/12/2026)
- Response mỗi phiếu có `lineCount`; KHÔNG có `totalBaseQty` (cộng số lượng khác đơn vị/SKU vô nghĩa; chi tiết xem ở `GET /api/documents/{id}`).
- `type` và `status` nhận nhiều giá trị phân tách bằng dấu phẩy.
- Mọi vai trò xem được. Danh sách không chứa giá nhập hay dòng hàng nên không có trường nào ẩn theo vai trò.
- Mở rộng sau: bộ lọc `type` hiện chỉ nhận `OPENING`, `RECEIPT`, `ISSUE`, `WASTE`. Khi triển khai 3.4 phải thêm `STOCKTAKE` và `REVERSAL` vào `DocumentListParser.TYPES` (một dòng), thêm test tương ứng và cập nhật mục này; trước đó hai giá trị này bị từ chối bằng 422 để contract không hứa hẹn thứ chưa có. `status` đã nhận đủ `DRAFT`, `POSTED`, `REVERSED`, `CANCELLED` (hiện chỉ có `POSTED` được tạo ra).

### API
`GET /api/documents` với tham số tùy chọn:
| Tham số | Quy tắc |
|---|---|
| `type`, `status` | một hoặc nhiều giá trị phân tách bằng dấu phẩy; không phân biệt hoa thường; trùng lặp được gộp; giá trị rỗng hoặc không biết -> 422 |
| `from`, `to` | ngày `yyyy-MM-dd` theo Asia/Ho_Chi_Minh, lọc `occurred_at`: `from` từ 00:00, `to` hết ngày (cận trên mở ở 00:00 ngày sau); `from > to` -> 422 |
| `skuId`, `lotId` | số nguyên dương. Có ít nhất một dòng phiếu thỏa. Gửi cả hai thì phải khớp trên CÙNG MỘT dòng (một `EXISTS` duy nhất), không khớp chéo giữa các dòng |
| `createdBy` | id người tạo, số nguyên dương |
| `page`, `size` | trang từ 0 (mặc định 0); `size` 1-100 (mặc định 20) |
Sắp xếp cố định `occurred_at DESC, id DESC` (không có tham số sắp xếp). Response `PageResponse` (`items`, `page`, `size`, `totalItems`, `totalPages`); mỗi item: `id`, `type`, `status`, `locationCode`, `occurredAt`, `createdAt`, `createdBy {id, fullName}`, `postedAt`, `reason`, `lineCount`. Không token -> 401.

### Thực hiện
- `DocumentListParser` (thuần): nhận mọi tham số dạng chuỗi và gom toàn bộ vi phạm trong một lần 422 `VALIDATION_FAILED` theo từng trường (id/số/ngày sai định dạng cũng là 422, không phải lỗi ép kiểu của Spring).
- `DocumentListService`: đúng 2 truy vấn mỗi lần gọi (COUNT và trang), không N+1: `lineCount` là truy vấn con tương quan trong cùng câu SELECT, người tạo và kho lấy bằng JOIN. COUNT và trang dùng chung hàm `where()` (cùng đoạn WHERE, cùng bộ tham số) nên không thể lệch nhau. `@Transactional(readOnly = true)`.
- SKU vô hiệu còn tồn không bị loại (không lọc theo `skus.is_active`).
- Controller mới `DocumentListController`; `DocumentController` (`/{id}`) không đổi hành vi (chỉ sửa comment). Không đổi `SecurityConfig` (`anyRequest().authenticated()`).

### Giới hạn đã biết
- `documents` chưa có index trên `occurred_at`, `created_by`, `doc_type` (không tạo V4); với quy mô một kho F&B thì chấp nhận được, nếu chậm sẽ xét migration ở giai đoạn riêng. `document_lines` có `ix_lines_document`; lọc theo `skuId`/`lotId` đi qua `EXISTS` trên bảng này.
- Phân trang theo OFFSET: dữ liệu ghi mới trong lúc người dùng lật trang có thể làm lệch trang; chấp nhận cho màn hình quản trị.
- Không có kiểm thử đếm số truy vấn tự động; "không N+1" được bảo đảm bằng cấu trúc (2 câu lệnh cố định, không truy vấn trong vòng lặp) và khi đọc mã.

### Kết quả nghiệm thu (11/12/2026, Windows)
`.\ops\Test-All.ps1` 512/512 PASS, 0 FAIL, 0 SKIP, mã thoát 0 (runId 20261211-191557-94e3). Gradle 371 test; suite Unit 377/377; `Documents` E2E 6/6; 489 test cũ vẫn PASS; Migration và Cleanup PASS. Hai lỗi test ở các lần chạy trước (kỳ vọng `page` sai trong test mới; mã SKU trùng chập chờn ở `InboundKit`) và một lỗi script E2E đã sửa; không ảnh hưởng mã `GET /api/documents`. Giới hạn (không có index cho `occurred_at`/`created_by`, phân trang OFFSET) giữ nguyên.

## 21. Đợt 3.3.3c: tra cứu kho `/api/inventory/*` (11/12/2026, COMPLETED, Test-All 539/539 PASS)
Phạm vi: ba endpoint chỉ đọc. Không V4 (không index mới); V1/V2/V3 không đổi; không đổi hành vi RECEIPT, OPENING, ISSUE, WASTE, `GET /api/documents`. Mọi vai trò đã đăng nhập xem được; `unitCost` của lô chỉ OWNER, MANAGER thấy (STAFF nhận `null`). Chưa làm 3.3.4, 3.4.

### Quyết định đã duyệt (11/12/2026)
- `hasStock` mặc định `true` (chỉ SKU/lô có `quantity > 0`); `hasStock=false` KHÔNG lọc: trả cả đối tượng còn tồn lẫn hết tồn.
- `stock` có `expiredQty`, `nearExpiryQty`, `availableQty = quantity - expiredQty`.
- `expiredQty`, `nearExpiryQty` là TỔNG SỐ LƯỢNG theo đơn vị gốc (không phải số lô), hai tập rời nhau (hết hạn `expiry < today`; cận hạn `today <= expiry <= today + expiry_warn_days`) nên không tính trùng; lô cận hạn vẫn nằm trong `availableQty`.
- `movements` bắt buộc có ít nhất một điều kiện `skuId`, `lotId`, `documentId` hoặc `from`/`to`; chỉ `type` là chưa đủ -> 422 trường `filter`.
- `lots` là endpoint riêng.
- SKU vô hiệu còn tồn vẫn xuất hiện mặc định; cờ trả về tên `active` (đúng quy ước các DTO catalog; mục 19 gọi nhầm là `isActive`), lọc bằng `active=true|false`.

### Đối chiếu BA cho `belowMin` (không đổi quy tắc nghiệp vụ)
BA không định nghĩa chữ "belowMin". Các điều khoản liên quan: 3.6 "Hết hạn: ... không tính vào tồn khả dụng"; 4.1 M = tồn tối thiểu đặt tay (mặc định 0); 4.6 "chỉ cảnh báo khi U <= M" với U là tồn khả dụng (4.3: chỉ lô còn tồn và chưa hết hạn). Vì vậy `belowMin = minStock > 0 AND availableQty <= minStock`, tức tính theo tồn khả dụng (không theo tồn tổng) và so sánh `<=`. `minStock = 0` (chưa đặt) không báo. Đây là phép đo đơn giản theo lô còn hạn; tồn khả dụng theo FEFO có ước tính tiêu thụ `U` (4.3) và cảnh báo "cần đặt" (IP, ROP) thuộc 3.5 và không thay thế được ở đây. Chủ dự án đã xác nhận quy tắc này khi nghiệm thu (11/12/2026).

### API
- `GET /api/inventory/stock`: tham số `q` (mã hoặc tên, không phân biệt hoa thường, `%` và `_` là ký tự thường, 1-100 ký tự), `category`, `active`, `belowMin`, `hasStock`, `supplierId`, `page`, `size` (1-100, mặc định 20). Sắp xếp `code, id`. Item: `skuId`, `code`, `name`, `category`, `baseUnit`, `active`, `trackExpiry`, `minStock`, `quantity`, `expiredQty`, `nearExpiryQty`, `availableQty`, `lotCount` (lô còn tồn), `belowMin`, `nearestExpiryDate`, `nearestDaysLeft` (lô có tồn gần hạn nhất, kể cả đã hết hạn: ngày âm).
- `GET /api/inventory/lots`: `skuId`, `status` (nhiều giá trị: `OK`, `NEAR`, `EXPIRED`, `NO_EXPIRY`), `hasStock`, `from`/`to` (khoảng ngày hạn, gồm hai đầu; lô không hạn bị loại khi dùng), `page`, `size`. Sắp xếp FEFO `expiry_date NULLS LAST, created_at, id`. Item: `lotId`, `lotCode`, `skuId`, `skuCode`, `skuName`, `active`, `baseUnit`, `expiryDate`, `daysLeft`, `expiryStatus`, `quantity`, `unitCost`.
- `GET /api/inventory/movements`: `skuId`, `lotId`, `documentId`, `type` (nhiều giá trị; cùng tập loại phiếu với `GET /api/documents`), `from`/`to` (ngày Asia/Ho_Chi_Minh, `to` hết ngày), `page`, `size`. Sắp xếp `occurred_at DESC, id DESC`. Item: `id`, `documentId`, `docType`, `skuId`, `lotId`, `lotCode`, `qtyDelta`, `occurredAt`, `createdAt`, `createdBy`. Không có giá nhập.
- Mọi tham số nhận dạng chuỗi; lỗi định dạng gom thành một 422 `VALIDATION_FAILED` theo từng trường.
- Mở rộng 3.4: thêm `STOCKTAKE`, `REVERSAL` vào `DocumentListParser.TYPES` (dùng chung cho `movements`).

### Hạn dùng (dùng chung `ExpiryRules`)
Một mốc `today` (Asia/Ho_Chi_Minh) tính MỘT lần mỗi lần gọi, dùng cho COUNT, trang và `daysLeft`/trạng thái ở phía Kotlin. `ExpiryStatus.of` gọi `ExpiryRules.isExpired/isNearExpiry/daysLeft`: `daysLeft = 0` đúng ngày hạn vẫn CHƯA hết hạn (trạng thái `NEAR`); âm là đã hết hạn; lô không hạn có `expiryDate` và `daysLeft` null, trạng thái `NO_EXPIRY`, xếp sau cùng. Điều kiện SQL của bộ lọc `status` và các tập `expiredQty`/`nearExpiryQty` phản chiếu cùng quy tắc với cùng `:today`, và có test ranh giới (hôm qua, hôm nay, hôm nay + số ngày cảnh báo, + 1).

### Thực hiện
- `InventoryQueryParser` (thuần), `InventoryQueryService`, `InventoryQueryController`; không đổi `SecurityConfig`.
- Mỗi endpoint đúng 2 truy vấn (COUNT và trang), không N+1. `stock`: một CTE gộp `stock_balances` theo SKU rồi LEFT JOIN `skus` (SKU chưa từng có tồn vẫn có dòng khi `hasStock=false`). COUNT và trang dùng chung hàm `where` và cùng bộ tham số. Chỉ đọc (`readOnly`).
- Một kho (`MAIN`) nên không có tham số kho.

### Giới hạn đã biết
- Chỉ tồn HIỆN TẠI; không có tồn tại thời điểm quá khứ.
- `belowMin` chưa dùng dự báo tiêu thụ (3.5).
- `stock_movements` không có index chỉ theo `occurred_at` nên `movements` bắt buộc có điều kiện lọc; phân trang OFFSET.
- Không có test tự động đếm số truy vấn; "không N+1" được bảo đảm bằng cấu trúc (hai câu lệnh cố định).

### Kết quả nghiệm thu (11/12/2026, Windows)
`.\ops\Test-All.ps1` 539/539 PASS, 0 FAIL, 0 SKIP, mã thoát 0 (runId 20261211-214629-2f70). Gradle 392 test; suite Unit 398/398; `Inventory` E2E 6/6; 512 test cũ vẫn PASS; Migration và Cleanup PASS. Chạy một lần là xanh. Chủ dự án xác nhận quy tắc `belowMin = minStock > 0 AND availableQty <= minStock`. Giới hạn (chỉ tồn hiện tại; `belowMin` chưa dùng dự báo tiêu thụ ở 3.5; `movements` cần điều kiện lọc, phân trang OFFSET) giữ nguyên.

## 22. Đợt 3.3.4: Integration & Acceptance (11/12/2026, COMPLETED, Test-All 565/565 PASS)
Phạm vi (chủ dự án duyệt 11/12/2026): chỉ test và tài liệu; không endpoint, không đổi nghiệp vụ, không V4, V1/V2/V3 không đổi; mã sản xuất không đổi. Chi tiết, danh mục test, hợp đồng lỗi và giới hạn cho 3.4: `docs/15_phase_3_3_acceptance.md`.

### Quyết định đã duyệt
1. Phát hiện lỗi thì báo cáo kèm đề xuất sửa, không tự sửa.
2. Smoke hiệu năng: ngưỡng 3 giây mỗi lần gọi, warm-up trước khi đo, ghi số đo và môi trường vào báo cáo; không thêm index.
3. Bất biến toàn cục là suite riêng (`Invariants`, Order 89), chạy sau mọi suite ghi kho (kể cả dữ liệu smoke) và trước `LastOwner` (Order 90, suite phá hủy).
4. Đóng 3.3 bằng `docs/15`; 3.3 COMPLETED khi chủ dự án xác nhận (đã xác nhận 11/12/2026).

### Thiết kế test
- Bất biến (`LedgerInvariants` Kotlin và `Invariants.Tests.ps1`): tồn = sổ cái, không âm hiện tại, không âm lịch sử theo lô (`occurred_at`, `id`), biến động khớp dòng phiếu, đúng một audit `POST` mỗi phiếu ghi sổ (`FEFO_OVERRIDE` là bổ sung, replay không thêm), tiêu thụ chỉ tính ISSUE, tổng `/stock` qua API = tổng `stock_balances`.
- 503: `Phase33RetryIT` thay `DeadlockRetry` bằng bean `@Primary` bọc `TxRunner`, ném SQLSTATE 40P01 sau khi khối đã ghi (trong transaction) cho số lần cấu hình; không dùng Mockito; chỉ áp dụng trong context test riêng.
- Tranh chấp hỗn hợp: nhập, xuất, hủy nhiều SKU thứ tự khác nhau và `requestId` trùng; cho phép deadlock nếu retry thành công; kiểm tra không 5xx, đúng số phiếu, số dư khớp tính toán độc lập, bất biến đúng.
- Idempotency chéo: 4 loại phiếu x 3 loại khác (12 cặp) cùng `requestId` đều 409 `IDEMPOTENCY_CONFLICT`; replay từng loại là 200 + `Idempotent-Replayed: true`, không thêm phiếu, biến động hay audit; khác actor cùng loại cũng 409.
- Smoke: dữ liệu nạp qua API (tôn trọng trigger, `post_document`, idempotency); không tắt constraint.

### Kết quả nghiệm thu
`.\ops\Test-All.ps1` 565/565 PASS, 0 FAIL, 0 SKIP, mã thoát 0 (runId 20261211-223912-0a08; chủ dự án chạy trên Windows 10, 11/12/2026). Gradle 401 (392 + 9); Unit 407/407; `Integration` 5/5, `Performance` 3/3, `Invariants` 9/9; 539 test cũ vẫn PASS. Lần chạy đầu 1 test đỏ do lỗi của test (ISSUE chỉ định lô thiếu lý do FEFO), đã sửa, mã sản xuất không đổi. Smoke hiệu năng: mọi endpoint đọc tối đa 16 ms (ngưỡng 3000 ms), chi tiết `docs/15` mục 6. Giai đoạn 3.3 COMPLETED; baseline 565. Sau push, CI đỏ vì test chập chờn `InboundGuardsIT` (so khớp chuỗi `555` trong body, trùng ngẫu nhiên với UUID/timestamp); đã sửa bằng regex `"unitCost":555`, chỉ đổi test. Giới hạn chuyển sang 3.4 và 3.5: `docs/15` mục 7.

## 23. Đợt 3.4.1: Reversal & Document Lifecycle (11/12/2026, COMPLETED, Test-All 601/601 PASS)
Phạm vi: đảo phiếu (REVERSAL) theo quy trình yêu cầu → duyệt, hủy/từ chối phiếu DRAFT dùng chung, mở rộng bộ lọc loại phiếu. Không V4; V1/V2/V3 không đổi; hành vi 3.3 đã nghiệm thu không đổi. Kiểm kê (3.4.2, 3.4.3) chưa làm.

### Quyết định áp dụng (D6, D7, D8 đã duyệt)
- Đảo được OPENING, RECEIPT, ISSUE, WASTE ở trạng thái POSTED. Không đảo phiếu đảo, không đảo STOCKTAKE (sửa bằng đợt kiểm kê mới), mỗi phiếu đảo tối đa một lần; mỗi phiếu gốc chỉ một yêu cầu mở (DRAFT) — DB bảo đảm bằng `uq_documents_one_reversal`, backend kiểm trước để trả lỗi rõ.
- Yêu cầu và duyệt: MANAGER trở lên. Người yêu cầu không tự duyệt (backend 403 + `post_document` SI002). Người tạo/ghi sổ phiếu gốc được duyệt (BA mục 2 chỉ cấm người yêu cầu).
- Phiếu đảo ghi sổ tại thời điểm duyệt (`occurred_at = posted_at = now` do `post_document`); `occurred_at` của DRAFT chỉ là giá trị giữ chỗ (thời điểm yêu cầu), được thay khi ghi sổ.
- Đảo ISSUE/WASTE trả về đúng các lô gốc, kể cả lô đã hết hạn. Đảo RECEIPT/OPENING kiểm tồn hiện tại đủ theo từng lô (vì biến động đảo xảy ra sau mọi biến động khác, kiểm lịch sử rút về kiểm hiện tại), kiểm cả lúc yêu cầu và lúc duyệt (sau khi khóa SKU); thiếu → 409 `INSUFFICIENT_STOCK` + `items`.
- Mốc kiểm kê: có STOCKTAKE POSTED với `counted_at >= posted_at` của phiếu gốc trên SKU của phiếu gốc → 409 `STOCKTAKE_CONFLICT` + `stocktakeIds` (cùng điều kiện SI005 của `post_document`), kiểm ở cả hai bước.
- Lý do bắt buộc (3–200 ký tự) cho yêu cầu, duyệt, hủy. Lý do yêu cầu lưu ở `documents.reason`; lý do duyệt/hủy lưu trong `audit_log.detail.reason` cùng transaction (role ứng dụng không có quyền UPDATE `reason`).
- Hủy DRAFT dùng chung `POST /api/documents/{id}/cancel`: người tạo (kể cả khi vai trò hiện tại là STAFF) hoặc OWNER/MANAGER; từ chối yêu cầu đảo = hủy DRAFT bởi người có quyền. Không hủy phiếu đã ghi sổ (409 `STATE_CONFLICT`, hướng dẫn dùng đảo phiếu). Hủy lại phiếu đã CANCELLED: 200 + `Idempotent-Replayed: true`, không ghi audit lần hai.
- Idempotency: yêu cầu và duyệt dùng `idempotency_keys` chung (backend INSERT khóa cho DRAFT, trỏ tới phiếu REVERSAL; `post_document` INSERT khóa của bước duyệt). Hash payload có trường `op` (`REVERSAL_REQUEST`/`REVERSAL_APPROVE`) nên hai bước không bao giờ trùng nhau; khác actor/nội dung/loại phiếu → 409 `IDEMPOTENCY_CONFLICT`. Hủy không cần `requestId` (thao tác tự idempotent theo trạng thái).

### Khóa và transaction
- Thứ tự khóa: khóa tư vấn `si-inv-req:<requestId>` → phiếu (REVERSAL nếu duyệt) `FOR UPDATE` → phiếu gốc `FOR UPDATE` → SKU của phiếu gốc tăng dần `FOR NO KEY UPDATE` → đọc lại actor (vai trò, `is_active`) → idempotency → kiểm nghiệp vụ → ghi. Cùng thứ tự với `post_document`; hủy chỉ khóa phiếu.
- Toàn bộ trong một transaction; 40P01 thử lại cả transaction mới (`DeadlockRetry`, hết lượt → 503 `RETRY_LATER`); SI409 do tranh chấp `requestId` chạy lại một lần để trả replay. Audit hoặc ghi sổ lỗi → rollback toàn bộ (không DRAFT, không khóa, không biến động).
- Audit: `REQUEST_REVERSAL` {reversesDocumentId, reversesType, reason, request_id}; `APPROVE` {type, reversesDocumentId, reason, request_id} (ngoài `POST` do `post_document` ghi); `CANCEL` {type, reason, byCreator, reversesDocumentId?}.

### API (chính thức)
| Phương thức | Đường dẫn | Quyền | Thành công |
|---|---|---|---|
| POST | `/api/reversals` `{requestId, documentId, reason}` | OWNER, MANAGER | 201 + `Location: /api/documents/{id}` (REVERSAL DRAFT); replay 200 + `Idempotent-Replayed` |
| POST | `/api/reversals/{id}/approve` `{requestId, reason}` | OWNER, MANAGER, khác người yêu cầu | 200 (REVERSAL POSTED, phiếu gốc REVERSED); replay 200 + header |
| POST | `/api/documents/{id}/cancel` `{reason}` | người tạo hoặc OWNER, MANAGER | 200 (CANCELLED); hủy lại 200 + header |
| GET | `/api/documents?type=...`, `/api/inventory/movements?type=...` | như cũ | thêm `STOCKTAKE`, `REVERSAL` |

`DocumentView` thêm (không đổi trường cũ): `reversal` {id, status} — phiếu đảo DRAFT/POSTED của phiếu gốc (null nếu không có); `decision` {action APPROVE|CANCEL, by, at, reason} — quyết định gần nhất từ audit (null nếu chưa có). `unitCost` vẫn ẩn với STAFF.

### Mã lỗi
| HTTP | code | Khi nào |
|---|---|---|
| 401 | UNAUTHENTICATED | không token; tài khoản bị khóa (kể cả khi đang chờ khóa) |
| 403 | FORBIDDEN | STAFF gọi `/api/reversals/**` (tầng bảo mật) |
| 403 | PERMISSION_DENIED | tự duyệt; mất quyền MANAGER khi chờ khóa; hủy phiếu không phải của mình khi là STAFF |
| 404 | NOT_FOUND | duyệt id không phải REVERSAL hoặc không tồn tại; hủy id không tồn tại |
| 409 | REVERSAL_NOT_ALLOWED | phiếu gốc không phải POSTED hoặc là REVERSAL/STOCKTAKE (`documentId`, `documentType`, `documentStatus`) |
| 409 | REVERSAL_PENDING | đã có yêu cầu đảo DRAFT (`pendingReversalId`) |
| 409 | STOCKTAKE_CONFLICT | có kiểm kê được duyệt sau phiếu gốc (`stocktakeIds`) |
| 409 | INSUFFICIENT_STOCK | đảo nhập/tồn đầu khi lô không còn đủ (`items`) |
| 409 | STATE_CONFLICT | duyệt phiếu đã POSTED/CANCELLED; hủy phiếu không phải DRAFT |
| 409 | IDEMPOTENCY_CONFLICT | `requestId` đã dùng với nội dung/actor/thao tác khác |
| 422 | VALIDATION_FAILED | thiếu/sai `requestId`, `documentId` (kể cả phiếu không tồn tại), `reason` |
| 503 | RETRY_LATER | deadlock lặp lại hết lượt thử |

### Bất biến bổ sung (`LedgerInvariants`, suite `Invariants`)
Chỉ phiếu POSTED/REVERSED có biến động; phiếu đảo POSTED = âm phiếu gốc theo từng lô; REVERSED ⇔ có phiếu đảo POSTED; mỗi phiếu đảo POSTED đúng một audit `APPROVE`; mỗi phiếu CANCELLED đúng một audit `CANCEL`. Tiêu thụ ngày (`v_daily_consumption`) chỉ tính ISSUE POSTED nên phiếu xuất đã đảo và phiếu đảo tự động bị loại, đúng BA.

### Kết quả nghiệm thu
Nghiệm thu (Windows 10, 12/12/2026): `.\ops\Test-All.ps1` **601/601 PASS**, 0 FAIL, 0 SKIP, mã thoát 0 (runId 20261212-164943-5025). Gradle 428; Unit 434/434; `Reversals` 8/8; `Invariants` 10/10; 565 test cũ vẫn PASS. CI #10 (commit `1486fc3`) xanh. Trong nghiệm thu có 2 lỗi của test, đã sửa, mã sản xuất không đổi: (1) `ReversalApiIT` nhập kho thiếu lô và hạn dùng (422), đổi sang `k.receive`; (2) ca E2E `movements?type=REVERSAL` thiếu điều kiện lọc bắt buộc (422), thêm `from`. Chủ dự án xác nhận COMPLETED 12/12/2026.

### Giới hạn
- Bộ lọc `skuId` của `GET /api/documents` dựa trên dòng phiếu nên không trả phiếu REVERSAL (không có dòng); tra theo `documentId` ở `movements` hoặc mở phiếu gốc (`reversal`).
- `decision` đọc từ audit (không có cột trên `documents`); không lịch sử nhiều quyết định vì phiếu chỉ có một quyết định cuối.
- Hủy DRAFT của OPENING/RECEIPT/ISSUE/WASTE: các API 3.3 ghi sổ ngay nên thực tế chỉ có DRAFT của REVERSAL và STOCKTAKE (3.4.2).

## 24. Đợt 3.4.2: Stocktake Foundation & Counting (12/12/2026, COMPLETED, Test-All 642/642 PASS)
Phạm vi: tạo đợt kiểm kê (STOCKTAKE DRAFT), ghi và ghi lại số đếm, lịch sử đếm, tra cứu. KHÔNG duyệt, KHÔNG ghi sổ kiểm kê, KHÔNG điều chỉnh tồn (thuộc 3.4.3). Không V4; V1/V2/V3 không đổi; hành vi 3.3 và 3.4.1 không đổi (trừ mở rộng `IdempotencyService.find()` ở dưới, đã được chủ dự án duyệt). Tạo, đếm, đếm lại, hủy đợt kiểm kê KHÔNG đổi `stock_movements` và `stock_balances`.

Nghiệm thu: Test-All 642/642 PASS (runId 20261212-181714-77fb), Gradle 459, Unit 465, `Stocktakes` 9/9, `Invariants` 11/11. Chủ dự án xác nhận COMPLETED 12/12/2026.

### Quyết định (Q1-Q8 đã duyệt 12/12/2026; D1-D8 giữ nguyên từ kế hoạch 3.4)
- Q1 Tạo đợt: OWNER, MANAGER. Đếm và xem: mọi vai trò đăng nhập (STAFF đếm được). Duyệt (3.4.3): MANAGER trở lên, không phải người đã đếm.
- Q2 Phạm vi: `skuIds` (1-200 SKU, không trùng). Dòng = mọi lô có tồn > 0 của các SKU đó (kể cả lô hết hạn), tối đa 2000 dòng. Có SKU không có lô nào còn tồn → 422 `EMPTY_SCOPE` cho cả yêu cầu; SKU không tồn tại → 422 `VALIDATION_FAILED` (`skuIds[i]`). Không cắt bớt, không bỏ qua im lặng. SKU ngừng hoạt động vẫn kiểm kê được.
- Q3 Lô sinh sau khi tạo đợt: lô của SKU trong phạm vi đếm được (backend thêm dòng); lô của SKU ngoài phạm vi → 422 `LOT_NOT_IN_SCOPE`. `unlistedLots` trong view liệt kê lô còn tồn chưa có dòng (tối đa `unlistedLimit` = 100, kèm `unlistedTotal` thật). Cách xử lý `unlistedLots` khi duyệt do 3.4.3 quyết định.
- Q4 Ghi chú bắt buộc (3-200 ký tự) khi |đếm − hệ thống| > 10% hệ thống (đúng 10% không cần), hoặc đếm 0 khi hệ thống > 0, hoặc đếm > 0 khi hệ thống = 0. Tính theo tồn hệ thống đọc SAU khi khóa. Thiếu → 422 `NOTE_REQUIRED` (+ `systemQty`, `countedQty`, `variance`).
- Q5 Mọi vai trò được đếm lại (ghi đè số hiện tại); mỗi lần đếm là một dòng `stocktake_count_history`. Không có API xóa số đếm. Chưa đếm (`counted_qty` NULL) khác đếm 0.
- Q6 Số đếm nhập theo `unitId` + `enteredQty`, đổi chính xác sang đơn vị gốc (không làm tròn; không nguyên → 422 `enteredQty`). Đếm 0 hợp lệ.
- Q7 STAFF thấy tồn hệ thống và chênh lệch.
- Q8 Mã lỗi mới: `STOCKTAKE_SKU_BUSY`, `LOT_NOT_IN_SCOPE`, `NOTE_REQUIRED`, `EMPTY_SCOPE`.
- Một SKU chỉ nằm trong một đợt DRAFT (trigger SI005 + backend kiểm trước → 409 `STOCKTAKE_SKU_BUSY` + `skuIds`, `stocktakeIds`). Hủy đợt (3.4.1) giải phóng SKU.

### API (chính thức)
| Phương thức | Đường dẫn | Quyền | Thành công |
|---|---|---|---|
| POST | `/api/stocktakes` `{requestId, reason, skuIds[]}` | OWNER, MANAGER | 201 + `Location: /api/stocktakes/{id}` + `StocktakeView`; replay 200 + `Idempotent-Replayed: true` |
| GET | `/api/stocktakes/{id}?counted&skuId&hasVariance&page&size` | đăng nhập | 200 `StocktakeView` (`size` mặc định 50) |
| POST | `/api/stocktakes/{id}/counts` `{requestId, lotId, unitId, enteredQty, note?}` | đăng nhập | 201 `StocktakeCountView`; replay 200 + header |
| GET | `/api/stocktakes/{id}/counts?lotId&page&size` | đăng nhập | 200 `PageResponse<StocktakeCountView>`, mới nhất trước |
| POST | `/api/documents/{id}/cancel` (3.4.1) | người tạo hoặc OWNER, MANAGER | 200; hủy đợt đã đếm giữ nguyên dữ liệu |
| GET | `/api/documents?type=STOCKTAKE` (3.4.1) | như cũ | danh sách đợt |

### DTO
- `StocktakeView`: `id, status, reason, locationCode, createdAt, createdBy, summary{lines, counted, uncounted, withVariance}, lines: PageResponse<StocktakeLineView>, unlistedLots[UnlistedLotView{sku, lot, currentQty}], unlistedTotal, unlistedLimit` (`unlistedLots` chỉ tính khi DRAFT).
- `StocktakeLineView`: `id, sku{id, code, name, baseUnit}, lot{id, code, expiryDate}, systemQty, countedQty, variance, variancePercent, countedAt, countedBy, note, countCount, currentQty`. `note` là ghi chú của lần đếm HIỆN TẠI (null nếu lần đếm gần nhất không gửi ghi chú). `systemQty` là bản chụp lúc đếm; `currentQty` là tồn hiện tại.
- `StocktakeCountView`: `id` (id lịch sử), `lineId, stocktakeId, sku, lot, countedQty, systemQty, variance, variancePercent, countedAt, countedBy, note, source, superseded` (true nếu đã có lần đếm mới hơn cho dòng đó).
- `variance = counted − system`; `variancePercent` làm tròn HALF_UP 2 chữ số, null nếu hệ thống = 0.

### Hợp đồng quan trọng
- Replay: cùng `requestId` + cùng (đợt, lô, actor, số lượng đơn vị gốc) → 200 + `Idempotent-Replayed: true` + bản chụp CỦA LẦN ĐẾM GỐC (`superseded` có thể true); không ghi gì, không đổi số đếm hiện tại, kể cả sau lần đếm mới hơn hoặc sau khi đợt bị hủy. Khác đợt/lô/actor/số lượng → 409 `IDEMPOTENCY_CONFLICT`. Ghi chú không thuộc nội dung idempotency (giữ ghi chú gốc). Replay được xét trước kiểm tra trạng thái nên vẫn 200 khi đợt đã hủy; đếm MỚI trên đợt không DRAFT → 409 `STATE_CONFLICT`.
- Ghi chú: lưu theo từng lần đếm trong `audit_log` (`STOCKTAKE_COUNT`, cùng transaction; bảng lịch sử không có cột ghi chú, không V4). Hàm DB `record_stocktake_count` giữ ghi chú cũ ở cột `stocktake_lines.note` khi lần đếm mới không gửi; API KHÔNG gán ghi chú cũ cho lần đếm mới (lần đếm lại không ghi chú → `note` = null). Ghi chú bắt buộc phải gửi lại khi đếm lại.
- Idempotency hai chiều: `requestId` đã nằm ở `idempotency_keys` (nhập, xuất, hủy hàng, tồn đầu, tạo đợt, yêu cầu/duyệt đảo) → đếm bị 409; `requestId` đã nằm ở `stocktake_count_history` → mọi thao tác dùng `IdempotencyService.find()` bị 409 (thay đổi dùng chung `find()` trong `InboundGuards.kt`, đã duyệt; hành vi cũ không đổi khi `requestId` chưa dùng cho đếm). Cả hai được tuần tự hóa bằng khóa tư vấn `si-inv-req:<requestId>`.
- Quyền được kiểm lại sau khi chờ khóa (đọc lại actor: vai trò, `is_active`) trước khi ghi.

### Khóa và transaction
- Đếm: khóa tư vấn `si-inv-req:<rid>` → phiếu `FOR SHARE` → SKU `FOR NO KEY UPDATE` → đọc lại actor → replay → trạng thái/phạm vi/ghi chú → `record_stocktake_count` → audit. Tạo: khóa tư vấn → SKU tăng dần `FOR NO KEY UPDATE` → đọc lại actor → idempotency → kiểm tra → INSERT phiếu, dòng, khóa idempotency → audit. Cùng thứ tự với `post_document` (phiếu → SKU), hủy (phiếu), nhập/xuất (SKU). 40P01 thử lại cả transaction (hết lượt → 503 `RETRY_LATER`). Audit lỗi → rollback toàn bộ.
- Audit (entity_type `document`): `STOCKTAKE_CREATE` {reason, skuIds, lineCount, request_id}; `STOCKTAKE_COUNT` {lotId, skuId, countedQty, systemQty, previousQty, note, request_id}.

### Mã lỗi
| HTTP | code | Khi nào |
|---|---|---|
| 401 | UNAUTHENTICATED | không token; tài khoản bị khóa (kể cả khi chờ khóa) |
| 403 | FORBIDDEN / PERMISSION_DENIED | STAFF tạo đợt (tầng bảo mật) / mất quyền khi chờ khóa |
| 404 | NOT_FOUND | id không phải phiếu STOCKTAKE hoặc không tồn tại |
| 409 | STOCKTAKE_SKU_BUSY | SKU đã nằm trong đợt DRAFT khác (`skuIds`, `stocktakeIds`) |
| 409 | STATE_CONFLICT | đếm mới trên đợt không DRAFT |
| 409 | IDEMPOTENCY_CONFLICT | `requestId` dùng với nội dung/actor/thao tác khác (kể cả chéo hai bảng) |
| 422 | VALIDATION_FAILED | `requestId`, `reason`, `skuIds` (rỗng, >200, trùng, null, không tồn tại, >2000 dòng), `lotId`, `unitId`, `enteredQty`, `note`, tham số lọc/phân trang |
| 422 | EMPTY_SCOPE | SKU không có lô còn tồn (`skuIds`) |
| 422 | LOT_NOT_IN_SCOPE | lô thuộc SKU ngoài phạm vi đợt (`lotId`, `skuId`) |
| 422 | NOTE_REQUIRED | lệch > 10%, đếm cả lô về 0, hoặc từ 0 lên > 0 mà thiếu ghi chú |
| 503 | RETRY_LATER | deadlock lặp lại hết lượt thử |

### Bất biến bổ sung
Mỗi audit `STOCKTAKE_COUNT` có dòng `stocktake_count_history` tương ứng (document + request_id). Phiếu STOCKTAKE DRAFT/CANCELLED không có biến động đã được `only_posted_documents_have_movements` bảo đảm.

### Giới hạn (ghi nhận cho 3.4.3/3.4.4)
- `audit_log` không có index: tra ghi chú quét audit một lần mỗi truy vấn trang; chấp nhận ở quy mô hiện tại, nếu chậm thì thêm index bằng migration mới (cần duyệt).
- Không có API xóa dòng hay xóa số đếm; đợt DRAFT giữ các SKU của nó cho tới khi bị hủy (OWNER, MANAGER hủy được).
- Bảng lịch sử không có cột ghi chú; ghi chú chỉ nằm trong audit.
- `systemQty` là bản chụp lúc đếm, tồn có thể đổi sau đó (`currentQty` để so); 3.4.3 phải quyết định cách xử lý khi duyệt.
- Bảng cũ `stocktake_unverifiable` (đợt DRAFT trước V2) không được API 3.4.2 xử lý.
- Duyệt, ghi sổ, `unlistedLots` khi duyệt: 3.4.3.

## 25. Đợt 3.4.3: Stocktake Approval & Posting (12/12/2026, COMPLETED)
Phạm vi: duyệt và ghi sổ chênh lệch của đợt kiểm kê qua `post_document`. Không V4; V1/V2/V3 không đổi; hành vi 3.3, 3.4.1, 3.4.2 không đổi. Không có 3.4.4. Nghiệm thu 12/12/2026: Test-All 676/676.

### Quyết định (A1-A7 đã duyệt 12/12/2026)
- A1 Duyệt chỉ khi MỌI dòng đã đếm (`counted_qty` NULL không phải 0) và KHÔNG còn lô có tồn > 0 của SKU trong phạm vi mà chưa có dòng; kiểm dưới khóa SKU. Thiếu → 409 `STOCKTAKE_INCOMPLETE`. Muốn bỏ dòng thì hủy và tạo đợt mới (chưa có "loại dòng").
- A2 Đợt không có chênh lệch vẫn duyệt được: POSTED, không biến động, vẫn đặt mốc kiểm kê và ghi audit.
- A3 Người từng đếm (mọi dòng của `stocktake_count_history`, kể cả số đếm đã bị ghi đè) → 403 `PERMISSION_DENIED`. Người tạo duyệt được nếu đủ quyền và chưa từng đếm.
- A4 Lý do duyệt bắt buộc (3-200 ký tự), lưu ở audit `APPROVE` cùng transaction.
- A5 Không giới hạn tuổi số đếm. Bảo vệ bằng kiểm tra hồi tố và tồn lịch sử. `driftQty` cho người duyệt thấy phần tồn đã đổi giữa lúc đếm và lúc ghi sổ.
- A6 Mã lỗi mới: `STOCKTAKE_INCOMPLETE`, `STOCKTAKE_RETROACTIVE`, `STOCKTAKE_HISTORY_NEGATIVE` (409). Lỗi SI005 còn lại từ DB giữ `STOCKTAKE_CONFLICT`.
- A7 Điều chỉnh ghi theo V2: `qty_delta = counted_qty - system_qty`, `occurred_at = counted_at` của từng dòng, `posted_at` = lúc duyệt.

### API (chính thức)
| Phương thức | Đường dẫn | Quyền | Thành công |
|---|---|---|---|
| POST | `/api/stocktakes/{id}/approve` `{requestId, reason}` | OWNER, MANAGER (không phải người từng đếm) | 200 `StocktakeApprovalView`; gửi lại 200 + `Idempotent-Replayed: true` |
| GET | `/api/stocktakes/{id}` | đăng nhập | khi POSTED có thêm `approval` |

`StocktakeApprovalView`: `id`, `status` (POSTED), `approval`, `adjustments[]`.
- `approval`: `postedAt`, `postedBy`, `reason` (lý do duyệt), `summary{lines, adjusted, unchanged, increasedLines, decreasedLines}`, `bySku[{sku, adjustedLines, increasedLines, decreasedLines, increaseBaseQty, decreaseBaseQty}]`. KHÔNG cộng số lượng của các SKU khác đơn vị: số lượng chỉ cộng trong từng SKU (đơn vị gốc của chính SKU), toàn đợt chỉ đếm số dòng.
- `adjustments[]`: `sku`, `lot`, `systemQty`, `countedQty`, `delta`, `occurredAt` (= `counted_at`), `preQty`, `driftQty`.
- `preQty` là tồn của lô NGAY TRƯỚC khi ghi sổ (đọc dưới khóa SKU); `driftQty = preQty - systemQty`. Cả hai được lưu trong audit `APPROVE.detail.adjustments[{lotId, preQty}]` cùng transaction và replay ĐỌC LẠI từ đó (cùng dòng kiểm kê và audit), không tính lại theo tồn hiện tại, nên phản hồi replay giống hệt lần đầu. Phiếu POSTED dựng ngoài API (fixture SQL) không có audit này thì `preQty`/`driftQty` = null.

### Điều kiện duyệt (theo thứ tự, mọi thứ đọc SAU khi giữ khóa)
1. Phiếu là STOCKTAKE (404) và đang DRAFT (409 `STATE_CONFLICT` nếu POSTED/CANCELLED; replay được xét trước bước này).
2. Actor còn hoạt động (401) và có vai trò OWNER/MANAGER (403), đọc lại sau khi chờ khóa.
3. Chưa từng đếm trong đợt (403).
4. Không thuộc `stocktake_unverifiable` (409 `STOCKTAKE_CONFLICT`).
5. Đủ dòng, không còn lô chưa có dòng (409 `STOCKTAKE_INCOMPLETE`; `extras`: `uncountedTotal`, `uncountedLines[]`, `unlistedTotal`, `unlistedLots[]`, tối đa 50 phần tử, `limit`).
6. Hồi tố: cùng điều kiện SI005 của `post_document` (có biến động tạo sau `counted_at` mà `occurred_at <= counted_at`, hoặc đảo phiếu có `posted_at <= counted_at`, trên SKU của dòng) → 409 `STOCKTAKE_RETROACTIVE` (`total`, `lines[]`): đếm lại các dòng đó. DB vẫn là chốt chặn cuối.
7. Tồn lịch sử: với mỗi lô có điều chỉnh, lấy mọi biến động của lô theo (`occurred_at`, `id`), chèn điều chỉnh tại `counted_at` với id lớn nhất (đúng thứ tự khi `post_document` INSERT vì id mới lớn hơn tất cả; cùng `occurred_at` thì điều chỉnh nằm sau), chạy tổng cộng dồn. Điểm nào < 0 (kể cả điểm cuối = tồn hiện tại sau điều chỉnh) → 409 `STOCKTAKE_HISTORY_NEGATIVE` (`total`, `items[{skuId, lotId, at, running}]` với điểm thấp nhất mỗi lô). DB không bắt lỗi này (chỉ chặn tồn hiện tại âm), nên đây là kiểm tra bắt buộc ở backend. Đếm lại dời `counted_at` về hiện tại nên hết lỗi.
8. `post_document` rồi audit `APPROVE`.

### Khóa, transaction, idempotency
- Thứ tự khóa: khóa tư vấn `si-inv-req:<rid>` → phiếu `FOR UPDATE` → SKU của đợt tăng dần `FOR NO KEY UPDATE` → đọc lại actor → idempotency → điều kiện 1-7 → `post_document` → audit. Cùng thứ tự `post_document`; đếm (phiếu `FOR SHARE` → SKU) và duyệt tuần tự hóa nhau; sau duyệt, đếm mới nhận 409.
- Hash payload: `v1:` + SHA-256 của `{"v":1,"op":"STOCKTAKE_APPROVE","stocktakeId":<id>,"reason":"..."}`. Khóa nằm ở `idempotency_keys` qua `post_document`; actor được so riêng (`IdempotencyService.verify`) như mọi nghiệp vụ khác. Idempotency chéo hai chiều với số đếm và các thao tác khác giữ nguyên (3.4.2).
- Một transaction duy nhất; 40P01 thử lại; audit hoặc ghi sổ lỗi → rollback toàn bộ (không biến động, không khóa idempotency, phiếu vẫn DRAFT).
- Audit `APPROVE` (entity `document`): `{type: STOCKTAKE, reason, request_id, adjustedLines, adjustments[{lotId, preQty}]}`; `POST` do `post_document` ghi. Mỗi đợt duyệt qua API có đúng một `APPROVE`; replay không ghi thêm.

### Mã lỗi
| HTTP | code | Khi nào |
|---|---|---|
| 401 | UNAUTHENTICATED | không token; tài khoản bị khóa (kể cả khi chờ khóa) |
| 403 | FORBIDDEN / PERMISSION_DENIED | STAFF (tầng bảo mật) / người từng đếm; mất quyền khi chờ khóa |
| 404 | NOT_FOUND | id không phải phiếu kiểm kê |
| 409 | STATE_CONFLICT | không còn DRAFT |
| 409 | STOCKTAKE_INCOMPLETE | còn dòng chưa đếm hoặc lô chưa có dòng |
| 409 | STOCKTAKE_RETROACTIVE | biến động hồi tố sau lúc đếm |
| 409 | STOCKTAKE_HISTORY_NEGATIVE | điều chỉnh làm tồn lịch sử âm |
| 409 | STOCKTAKE_CONFLICT | đợt cũ không xác minh được người đếm; SI005 khác từ DB |
| 409 | IDEMPOTENCY_CONFLICT | `requestId` dùng cho nội dung/actor/thao tác khác |
| 422 | VALIDATION_FAILED | `requestId`, `reason` |
| 503 | RETRY_LATER | deadlock hết lượt thử |

### Bất biến bổ sung (`LedgerInvariants`, suite `Invariants`)
- `stocktake_movements_match_adjustments`: biến động của phiếu STOCKTAKE POSTED = `counted - system` đúng từng lô với `occurred_at = counted_at` (áp cho cả fixture SQL vì chúng dựng bằng `post_document`).
- `stocktake_api_posted_has_one_approve_audit`: phiếu POSTED có audit `STOCKTAKE_CREATE` (đi qua API) có đúng một audit `APPROVE`. Fixture SQL (không có `STOCKTAKE_CREATE`) bị loại khỏi kiểm tra này một cách tường minh, nên kiểm tra audit của API không bị làm yếu.
- `stocktake_approve_audit_belongs_to_posted_stocktake`: mỗi audit `APPROVE` kiểu STOCKTAKE thuộc một phiếu STOCKTAKE POSTED và phiếu đó chỉ có một audit như vậy.
- Bất biến cũ `historical_stock_never_negative` bảo đảm tồn lịch sử không âm sau mọi lần duyệt.

### Giới hạn
- Phản hồi duyệt trả toàn bộ `adjustments` (tối đa 2000 dòng); chưa phân trang.
- Chưa đo hiệu năng duyệt đợt 2000 dòng; không có test quy mô đó.
- Không có API loại dòng hoặc duyệt từng phần: thiếu dòng thì hủy và tạo đợt mới.
- Truy vấn `decision`/`approval` quét `audit_log` (chưa có index) như ghi nhận ở mục 24.
- Phiếu kiểm kê POSTED không đảo được (D6/D7); sửa sai bằng đợt kiểm kê mới.

## 26. Đợt 3.4.4: Integration & Acceptance (12/12/2026, COMPLETED, Test-All 702/702 PASS)
Phạm vi: chỉ test tích hợp, bất biến, hiệu năng smoke, tài liệu (`docs/19_phase_3_4_acceptance.md`). Không đổi mã sản xuất, không V4, V1/V2/V3 không đổi, không endpoint hoặc trường response mới. Chủ dự án xác nhận COMPLETED 12/12/2026; giai đoạn 3.4 COMPLETED.

### Quyết định (B1-B7 đã duyệt)
- B1 Cả Gradle IT và E2E. B2 Ngưỡng: đọc và tạo < 3 giây, duyệt < 10 giây, áp cho đợt 360 và 2000 dòng; không hạ ngưỡng. B3 Nạp thêm khoảng 1500 phiếu ISSUE qua API để lịch sử lô sâu. B4 Thêm 6 nhóm bất biến (9 kiểm tra Gradle, 3 ca E2E), không thêm ràng buộc DB. B5 Tài liệu ở `docs/19`, mục này, `docs/03`, `PROJECT_PROGRESS.md`. B6 Nếu test phát hiện lỗi mã đã nghiệm thu: dừng, báo nguyên nhân và đề xuất sửa trước khi đổi. B7 Không endpoint hoặc trường mới.

### Đính chính phạm vi bảo vệ của DB
Kế hoạch ghi "DB không chặn hai đợt DRAFT cùng SKU" là SAI. Trigger `trg_stocktake_line_guard` (V1 dòng ~294, V2 dòng ~89) trên `stocktake_lines` INSERT/UPDATE khóa `skus` (`FOR NO KEY UPDATE`) rồi ném SI005 nếu SKU đã nằm trong đợt DRAFT khác; backend kiểm trước dưới cùng khóa và trả 409 `STOCKTAKE_SKU_BUSY`, còn SI005 là chốt chặn cuối (→ `STOCKTAKE_CONFLICT`). DB không bảo vệ: xóa dòng, chuyển trạng thái, tồn lịch sử không âm (chỉ có `ck_balance_non_negative` cho tồn hiện tại; `checkHistory` ở backend là bắt buộc), idempotency chéo. Bất biến `no_sku_in_two_open_stocktakes` là kiểm tra phát hiện. `uq_documents_one_reversal` chặn ở DB việc có hơn một phiếu đảo DRAFT/POSTED cho cùng phiếu gốc.

### Cơ chế
- Phân biệt fixture SQL và dữ liệu API: bảng `test_sql_fixture_docs(document_id, why)` do helper Kotlin đăng ký; bất biến `stocktake_fixture_registry_is_consistent` chặn việc đăng ký phiếu có audit của API. E2E không có fixture SQL.
- Đồng bộ tất định cho test đồng thời: giữ khóa DB thật và thăm dò `pg_stat_activity` tới khi request chờ khóa, rồi mới gửi request tiếp theo.
- Hiệu năng: mỗi lần đo tạo/duyệt là nghiệp vụ thật (không replay, không phiếu POSTED); `perf-smoke.json` ghi số dòng, số biến động, số dòng điều chỉnh âm, warm-up, số lần đo, môi trường.

### Kết quả nghiệm thu (12/12/2026)
`.\ops\Test-All.ps1` **702/702 PASS**, 0 FAIL, 0 SKIP, mã thoát 0 (runId 20261212-215341-b95b); hash V1/V2/V3 khớp; không V4; CI xanh. Hiệu năng thực tế (đợt 360 và 2000 dòng, duyệt 44 ms và 142 ms, tạo tối đa 786 ms) ở `docs/19` mục 9. **Baseline mới: 702.** Commit nghiệm thu: `853f1ab`.

### Số lượng test
Gradle 497 (483 + 14: `Phase34IntegrationIT` 8, `Phase34ConcurrencyIT` 4, `Phase34RetryIT` 2); suite Unit 503; E2E 199 (187 + 12: `Integration34` 5, `Performance` +4, `Invariants` +3); Test-All 702 (676 + 14 + 12). `MinUnitTests` 483 → 497.

### Giới hạn và bàn giao 3.5
Xem `docs/19` mục 10 và 11: `v_daily_consumption` (chỉ ISSUE POSTED), `audit_log` chưa có index (cần V4 được duyệt nếu thêm API nhật ký), công thức đề xuất nhập chưa chốt, phản hồi duyệt 2000 dòng không phân trang.

## 27. Giai đoạn 3.5: Inventory Intelligence; đợt 3.5.1 Inventory Alerts (12/12/2026, COMPLETED, Test-All 719/719 PASS)

### 27.1 Quyết định giai đoạn đã được chủ dự án duyệt (12/12/2026)
| Mã | Quyết định |
|---|---|
| QĐ1 | Import CSV danh mục và tồn đầu đúng BA; không làm Export CSV. |
| QĐ2 | V4 thêm `request_id`, `payload_hash` cho `expected_orders`. Chỉ làm ở 3.5.3, sau khi SQL cụ thể được trình và duyệt; kiểm migration trên DB mới và DB nâng cấp. Idempotency nhất quán HAI CHIỀU với nghiệp vụ hiện có, cùng khóa `requestId`, không chỉ dựa vào UNIQUE. |
| QĐ3 | `lines[].expectedOrderId` tùy chọn ở API nhập. Không gửi thì giữ nguyên hành vi, payload hash và replay. Kiểm preview, posting, đảo, đồng thời, rollback. |
| QĐ4 | Đóng đơn thủ công, nhận dư được, đơn quá ngày vẫn tính vào O. Đảo phiếu nhập của đơn đã CLOSED: `post_document` giảm `received_qty`, đơn vẫn CLOSED và không vào O; còn chờ hàng thì tạo đơn mới. |
| QĐ5 | `availableQty`, `belowMin` giữ nguyên contract. U (FEFO + mức tiêu thụ) là đại lượng riêng cho gợi ý nhập. Phân biệt lịch sử tồn thực tế (sổ cái) và lịch sử tiêu thụ đã hiệu chỉnh. |
| QĐ6 | Làm tròn theo quy cách và MOQ; QRaw = 0 thì Q = 0. |
| QĐ7 | Cảnh báo `OUT_OF_STOCK`, `LOW_STOCK`, `NEAR_EXPIRY`, `EXPIRED`; `EXPIRY_RISK`, `REORDER` ở 3.5.2; không báo thiếu hàng trùng. |
| QĐ8 | SKU vô hiệu còn tồn: vẫn cảnh báo hạn, không cảnh báo thiếu hàng, không gợi ý nhập. |
| QĐ9, QĐ10 | Phân quyền và công thức tỷ lệ thiếu hụt theo đề xuất trong kế hoạch 3.5. |

**Đã chốt (phương án B, 12/12/2026):** khi dựng tồn theo ngày cũng bỏ cả cặp phiếu gốc đã đảo và phiếu đảo. Chi tiết ở mục 28.1.

### 27.2 API 3.5.1: `GET /api/alerts` (mọi vai trò, chỉ đọc)
- Tham số (đều tùy chọn): `type` (một hay nhiều, cách nhau dấu phẩy, không phân biệt hoa thường), `skuId`, `category` (không phân biệt hoa thường), `page` (0), `size` (20, 1-100). `skuId` không tồn tại: trang rỗng.
- Phản hồi `PageResponse<AlertItem>`: `items`, `page`, `size`, `totalItems`, `totalPages`.
- `AlertItem`: `type`, `sku{id, code, name, baseUnit, active}`, `availableQty`, `minStock`, `lot{id, code}|null`, `qty|null`, `expiryDate|null`, `daysLeft|null`. Số lượng theo đơn vị gốc. Không có `unitCost`.
- Lỗi: 401 `UNAUTHENTICATED`; 422 `VALIDATION_FAILED` (`errors[]` theo từng trường). Không có mã lỗi mới.
- Thứ tự: `OUT_OF_STOCK`, `EXPIRED`, `LOW_STOCK`, `NEAR_EXPIRY`; rồi hạn dùng, mã SKU, id SKU, id lô.

| Loại | Điều kiện |
|---|---|
| `OUT_OF_STOCK` | SKU hoạt động, `availableQty = 0`, và (`minStock > 0` hoặc có biến động của phiếu OPENING/RECEIPT còn POSTED) |
| `LOW_STOCK` | SKU hoạt động, `belowMin`, `availableQty > 0` |
| `EXPIRED` | lô còn tồn, `expiry < hôm nay` (kể cả SKU vô hiệu) |
| `NEAR_EXPIRY` | lô còn tồn, `hôm nay <= expiry <= hôm nay + expiry_warn_days` (kể cả SKU vô hiệu) |

- "Đã từng nhập" là diễn giải của đợt này: phiếu nhập đã bị đảo không tính. SKU chỉ còn hàng hết hạn có cả `OUT_OF_STOCK` (hoặc `LOW_STOCK`) và `EXPIRED`: hai vấn đề khác nhau (cần nhập / cần hủy).
- Cảnh báo tính tại thời điểm gọi, không lưu bảng, không "đã đọc". Đúng 2 truy vấn (COUNT, trang), cùng một `today` (Asia/Ho_Chi_Minh).
- Dùng lại `InventoryQueryService.STOCK_CTE` (đổi `private` thành `internal`, SQL không đổi) để `availableQty`, `belowMin` không thể lệch với `/api/inventory/stock`.
- Không đổi `SecurityConfig` (`anyRequest().authenticated()`), không migration.

## 28. Đợt 3.5.2: Replenishment Suggestions (13/12/2026, COMPLETED, Test-All 756/756 PASS)

Chủ dự án nghiệm thu 13/12/2026 (756/756 PASS, 0 FAIL, 0 SKIP, runId 20261213-103840-35ee). **Baseline mới: 756** (Gradle 541, suite Unit 547, E2E 209).

### 28.1 Quyết định: lịch sử đã hiệu chỉnh (phương án B)
- **Giả định nghiệp vụ:** `REVERSAL` được xem là **sửa sai dữ liệu** khi tính nhu cầu tiêu thụ. Đây **không phải** cơ chế trả hàng nhà cung cấp; nếu sau này cần trả hàng thì phải là loại nghiệp vụ riêng.
- Bỏ cả phiếu gốc (trạng thái `REVERSED`) và phiếu `REVERSAL`, ở **mọi mốc thời gian**, nên cặp nằm hai phía cửa sổ W không để lại dấu trong tồn đầu kỳ.
- C và D dùng cùng một lịch sử đó.
- Chỉ áp dụng cho engine gợi ý nhập. Sổ cái, `stock_balances`, `availableQty`, Inventory Queries và cảnh báo tồn thấp không đổi.
- Tồn dựng lại của một lô bị âm: coi là 0 tại thời điểm đánh giá; tổng chạy giữ nguyên. Trả `negativeHistoryDays` và cảnh báo `NEGATIVE_HISTORY`.

### Xác nhận khi nghiệm thu (13/12/2026)
1. STAFF không thấy cảnh báo `REORDER`.
2. Không cần đặt thì Q = 0.
3. Thiếu mức tiêu thụ (d = null) hoặc lead time thì không đề xuất số lượng (`suggestedQty = null`).

**Phân biệt d = 0 và d = null** (không đổi công thức BA):

| | d = null (chưa có dữ liệu) | d = 0 (có dữ liệu, không tiêu thụ) |
|---|---|---|
| Khi nào | D < 7 và không có `manual_daily_usage` | D >= 7 mà C = 0, hoặc D < 7 và `manual_daily_usage = 0` |
| SS, ROP | null | SS = M; ROP = M (null nếu thiếu L) |
| Q | null | theo công thức: chỉ bù về M (0 nếu không cần đặt; null nếu thiếu L) |
| Cảnh báo | `NO_USAGE_DATA`; `BELOW_MIN` khi M > 0 và U <= M | `NO_CONSUMPTION` |

### 28.2 Công thức
| Đại lượng | Công thức |
|---|---|
| Cửa sổ | W = `smartinventory.replenishment.window-days` (28) ngày trọn vẹn trước hôm nay, Asia/Ho_Chi_Minh |
| Ngày được tính (D) | Từ ngày OPENING/RECEIPT đầu tiên; có tồn khả dụng ít nhất một thời điểm. Ngày cạn (cuối ngày hết tồn) chỉ giữ khi lượng xuất >= trung bình các ngày không cạn (d_tạm); không có d_tạm thì loại |
| C | Tổng `v_daily_consumption` (ISSUE POSTED) của các ngày được tính |
| d | D >= 7: C / D (`HISTORY`; D < 14: `LOW`). D < 7: `manual_daily_usage` (`MANUAL`), không có thì null |
| U | Lô chưa hết hạn theo FEFO: k = daysLeft + 1; used = min(q, max(0, d x k - U trước đó)); lô không hạn dùng hết. d null hoặc 0: U = tổng tồn chưa hết hạn |
| SS, ROP, IP | SS = max(M, d x S); ROP = d x L + SS; IP = U + O (O = tổng phần chưa nhận của đơn `OPEN`) |
| Cần đặt | IP <= ROP và ROP > 0. Thiếu d hoặc L: chỉ cảnh báo khi M > 0 và U <= M |
| Q | Q_thô = max(0, d x (L + R) + SS - IP); cần đặt và Q_thô > 0: ceil(max(Q_thô, MOQ) / pack) x pack; ngược lại 0; thiếu d hoặc L: null |
| Q_max | max(0, d x (L + H) - IP); Q > Q_max chỉ cảnh báo. Thiếu H: null |
| Ngày còn lại | U / d (d > 0) |
| Tỷ lệ thiếu hụt | thiếu / (thiếu + tổng ISSUE trong W); thiếu = tổng điều chỉnh âm của kiểm kê; mẫu số 0: null |

L = `lead_time_days` của SKU, không có thì của nhà cung cấp. Tính bằng `BigDecimal` DECIMAL128; chỉ làm tròn ở Q và khi hiển thị (3 chữ số; giá trị so sánh và làm tròn lên được khử sai số ở chữ số thập phân thứ 6).

### 28.3 API (OWNER, MANAGER; chỉ đọc)
- `GET /api/replenishment/suggestions?needsOrder&supplierId&category&q&page&size`: chỉ SKU hoạt động; thứ tự cần đặt trước, rồi ngày còn lại tăng dần (null cuối), mã, id. `PageResponse<Suggestion>`.
- `GET /api/replenishment/suggestions/{skuId}`: `SuggestionDetail{suggestion, lots[], days[]}`.
- `Suggestion`: `sku{id,code,name,category,baseUnit,active,supplierId}`, `asOf`, `windowDays`, `validDays`, `excludedDays{beforeFirstReceipt,noStock,depleted}`, `consumedQty`, `dailyUsage`, `usageSource` (`HISTORY|MANUAL|NONE`), `confidence` (`NORMAL|LOW|NONE`), `leadTimeDays`, `reviewDays`, `safetyDays`, `minStock`, `shelfLifeDays`, `orderPackQty`, `moqQty`, `availableQty`, `usableQty`, `onOrderQty`, `safetyStock`, `reorderPoint`, `inventoryPosition`, `needsOrder`, `rawOrderQty`, `suggestedQty`, `maxOrderQty`, `daysOfCover`, `negativeHistoryDays`, `shortageQty`, `shortageRatio`, `warnings[]`.
- `lots[]`: `lot{id,code}`, `expiryDate`, `qty`, `daysToUse`, `usedQty`, `wasteRiskQty`, `usableAfter`. `days[]`: `date`, `consumedQty`, `status` (`BEFORE_FIRST_RECEIPT|NO_STOCK|DEPLETED_EXCLUDED|DEPLETED_COUNTED|COUNTED`).
- `warnings`: `NEGATIVE_HISTORY`, `NO_USAGE_DATA`, `MANUAL_USAGE`, `LOW_CONFIDENCE`, `NO_CONSUMPTION`, `LEAD_TIME_MISSING`, `BELOW_MIN`, `SHELF_LIFE_MISSING`, `EXCEEDS_SHELF_LIFE_LIMIT`, `EXPIRY_RISK`, `ORDER_OVERDUE`.
- Lỗi: 401 `UNAUTHENTICATED`; 403 `FORBIDDEN` (STAFF); 404 `NOT_FOUND`; 422 `SKU_INACTIVE`; 422 `VALIDATION_FAILED`. Không có mã lỗi mới. Không có `unitCost`.

### 28.4 Mở rộng `GET /api/alerts`
- Thêm `EXPIRY_RISK` (lô dự kiến không dùng kịp, chưa thuộc `EXPIRED`/`NEAR_EXPIRY`; kể cả SKU vô hiệu) và `REORDER` (SKU hoạt động, tính được ROP, cần đặt, chưa có `OUT_OF_STOCK`/`LOW_STOCK`).
- Xếp sau 4 loại cũ; thứ tự và điều kiện 4 loại cũ không đổi.
- `AlertItem` thêm trường `wasteRiskQty` (null với loại khác).
- `REORDER` chỉ trả cho OWNER, MANAGER; STAFF lọc `type=REORDER` nhận trang rỗng.
- `type=REORDER|EXPIRY_RISK` trước đây trả 422, nay hợp lệ.

### 28.5 Thực thi và giới hạn
- 8 truy vấn cố định cho danh sách, giao dịch chỉ đọc `REPEATABLE READ`; không migration.
- Lọc `needsOrder`, sắp xếp và phân trang làm trong bộ nhớ vì là giá trị tính toán. Phù hợp quy mô một quán (vài trăm SKU).
- `GET /api/alerts` không lọc `type` nay chạy cả engine cho mọi SKU.
- Ngày tăng đột biến không bị loại (đúng BA).

## 29. Đợt 3.5.3a: Expected Orders Foundation & V4 (13/12/2026, COMPLETED, Test-All 788/788 PASS)

Chủ dự án duyệt D1-D6 và SQL V4. Chi tiết API, lỗi, kiểm thử: `docs/22_batch_3_5_3a_integration_guide.md`.

- V4 đã khóa sau nghiệm thu (git blob `e91508715ea20a53c86057c37601cb718744d527`); mọi thay đổi schema sau này dùng migration mới.
- D1: V4 chỉ thêm `request_id`, `payload_hash`, ràng buộc cặp và UNIQUE cho `expected_orders`. NULL chỉ dành cho dữ liệu cũ; đơn tạo qua API luôn có cả hai.
- D2: STAFF chỉ xem (và gắn đơn khi nhập ở 3.5.3b); không tạo, dời ngày, đóng.
- D3: `expectedDate` không trước hôm nay (Asia/Ho_Chi_Minh) khi tạo hoặc dời. Đơn OPEN quá hạn vẫn tính vào O.
- D4: đóng đơn đã CLOSED trả 200, không audit lần hai, không mở lại.
- D5: dời ngày, đóng không cần `requestId`; cùng ngày không ghi gì.
- D6: tách 3.5.3a (đơn đặt) và 3.5.3b (`expectedOrderId` trong API nhập).
- Idempotency chéo: cùng khóa `si-inv-req:{requestId}`; tạo đơn gọi `IdempotencyService.find()`, và `find()` kiểm thêm `expected_orders`. Chặn chéo ở tầng ứng dụng.
- `payload_hash` v1 của `type=EXPECTED_ORDER, skuId, unitId, enteredQty, expectedDate`; dời ngày không đổi hash.

## 30. Đợt 3.5.3b: gắn đơn đặt vào phiếu nhập (13/12/2026, COMPLETED, Test-All 808/808 PASS)

Chủ dự án duyệt E1-E4. Chi tiết: `docs/23_batch_3_5_3b_integration_guide.md`.

- E1: cho phép nhận dư. Nhận đủ hoặc dư không tự đóng đơn; đóng đơn là thao tác tay.
- E2: phiếu nhập ghi lùi ngày được gắn đơn tạo sau `occurredAt`.
- E3: preview kiểm tra đơn với cùng mã lỗi; không cảnh báo nhận dư.
- E4: phiếu tồn đầu gửi `expectedOrderId` bị 422 `VALIDATION_FAILED`.
- Thứ tự khóa: SKU trước, sau đó đơn đặt theo id (`FOR NO KEY UPDATE`). Đóng đơn chạy đồng thời hoặc xong trước (phiếu nhập nhận 409), hoặc chờ phiếu nhập ghi xong.
- `received_qty` chỉ do hàm `post_document` cộng và trừ; ứng dụng không `UPDATE` trực tiếp.
- `payload_hash` chỉ chứa `expectedOrderId` khi dòng có gắn đơn, nên request cũ giữ nguyên hash.
- Gửi lại cùng `requestId` được xử lý trước khi kiểm tra trạng thái đơn.

## 31. Đợt 3.5.4: Nhật ký và import CSV (13/12/2026)

Nguồn: kế hoạch 3.5 duyệt 12/12/2026 và F1-F7 duyệt 13/12/2026.

### 31.1 Đã chốt trong kế hoạch 3.5
- `GET /api/audit-logs?from&to&actorId&action&entityType&entityId&page&size`, chỉ OWNER, MANAGER.
- `POST /api/imports/skus[/preview]` (chỉ tạo mới, tối đa 500 dòng; gửi lại nhận `SKU_CODE_TAKEN`) và `POST /api/imports/openings[/preview]` (tối đa 200 dòng, một phiếu OPENING, idempotent theo `requestId`). Chỉ OWNER, MANAGER.
- File UTF-8, preview rồi ghi, sai một dòng thì không ghi gì. Không export CSV, không migration.

### 31.2 Quyết định F1-F7
- F1: chia 3.5.4a (nhật ký) và 3.5.4b (import CSV).
- F2: `from`, `to` là ngày Việt Nam, tính cả hai đầu; sắp `created_at DESC, id DESC`; `action`, `entityType` khớp đúng giá trị đã lưu.
- F3: upload multipart, tối đa 1 MB, UTF-8 có hoặc không BOM, tự nhận dấu `,` hoặc `;` theo dòng tiêu đề.
- F4: số thập phân dùng dấu chấm; ngày `YYYY-MM-DD` hoặc `dd/MM/yyyy`.
- F5: cột danh mục gồm trường SKU, `supplierName` (NCC phải có sẵn), tối đa hai đơn vị quy đổi (`unit1Code`, `unit1Factor`, `unit2Code`, `unit2Factor`).
- F6: ô chữ bắt đầu bằng `= + - @` là lỗi dòng.
- F7: cột tồn đầu `skuCode, unitCode, quantity, lotCode, expiryDate, unitCost`; quy tắc ghi sổ như `POST /api/openings`.

### 31.3 Đợt 3.5.4a (COMPLETED, Test-All 824/824 PASS)
- Nhật ký chỉ đọc, không có API ghi, sửa, xóa. Phản hồi trả đúng giá trị đã lưu; `detail` là đối tượng JSON.
- Không thêm index. Đo trên PostgreSQL 16 với 100.004 dòng: các truy vấn lọc 31-64 ms, trang cuối (999, size 100) 99 ms. Số đo lấy trong môi trường của trợ lý, không phải máy triển khai. Nếu chậm khi dữ liệu lớn hơn thì trình V5 để duyệt.

### 31.4 Đợt 3.5.4b (COMPLETED, Test-All 846/846 PASS): quyết định G1-G3 (13/12/2026)
- G1: import tồn đầu từ chối SKU đã có phiếu OPENING đã ghi sổ và chưa bị đảo (409 `OPENING_EXISTS`). Kiểm trong transaction ghi, sau idempotency, khi đã khóa SKU, nên gửi lại cùng `requestId` vẫn trả phiếu cũ và hai import song song không cùng lọt. `POST /api/openings` giữ D7 (không giới hạn).
- G2: `unitCode` trống là lỗi dòng.
- G3: cột lạ hoặc lặp thì từ chối cả file; cột không bắt buộc được bỏ; `trackExpiry` chỉ `true`/`false` (không phân biệt hoa thường).
- Preview trả 200 kèm lỗi theo dòng; ghi file có lỗi thì không ghi gì (422, hoặc 409 khi mọi lỗi đều là xung đột với dữ liệu đã có).
- Danh mục đi qua `SkuService.create` và `addUnit` trong một transaction, nên audit như tạo tay. Không thêm action audit riêng cho import.
- Chi tiết API và định dạng file: `docs/25_batch_3_5_4b_integration_guide.md`.
- Nghiệm thu 13/12/2026 (runId 20261213-202910-9e74), chủ dự án đồng ý giữ nguyên các quy tắc nghiệp vụ đã triển khai. Đợt 3.5.4 COMPLETED; baseline 846.
- Chuyển sang checklist 3.5.5, không chặn nghiệm thu: CSV UTF-8 lưu từ Excel thật; hiệu năng import 500 SKU qua JPA.

### 31.5 H4: nhận "Unicode Text" của Excel (14/12/2026, đợt 3.5.5a)

- Phát hiện khi kiểm thật: bản Excel trên máy chủ dự án không có kiểu "CSV UTF-8". "CSV (Comma delimited)" có thể làm mất dấu tiếng Việt.
- Chủ dự án chọn phương án A: import nhận thêm UTF-16 CÓ BOM và dấu phân cách tab. Sửa F3; chỉ đổi `CsvReader`, không thêm thư viện, không migration.
- UTF-16 không có BOM vẫn bị từ chối. File UTF-8 phân cách `,` hoặc `;` xử lý như trước; thay đổi duy nhất với UTF-8 là file phân cách tab nay cũng đọc được.
- Giới hạn 1 MB tính theo byte, nên file UTF-16 chứa được khoảng một nửa số ký tự. 500 dòng SKU thông thường vẫn dưới giới hạn.
- Còn lại: file "CSV (Comma delimited)" mà mọi chữ có dấu đã thành `?` vẫn là file hợp lệ và sẽ được ghi nếu người dùng không xem lại bản xem trước. Chưa xử lý.
\n

## 32. Đợt 3.5.5a: kiểm thử tích hợp (COMPLETED, Test-All 859/859, 14/12/2026)

- H1: chia 3.5.5a (kiểm thử) và 3.5.5b (tài liệu đóng Backend). H2: import 500 SKU xem trước dưới 3 giây, ghi dưới 30 giây. H3: `AuditFailureRollbackIT` thêm kiểm tra context, chỉ trong test. H4: mục 31.5.
- Ma trận quyền được kiểm tự động (`RoleMatrixIT`): thêm endpoint mà không khai quyền thì test đỏ. Phải cập nhật bảng khi thêm API.


## 33. Đợt 3.5.5b: tài liệu đóng Backend (14/12/2026, COMPLETED)

- H5 (duyệt 14/12/2026): file "CSV (Comma delimited)" mất dấu thành `?` không bị chặn ở Backend. Admin Web tự đọc file, hiện bảng và cảnh báo trước khi ghi, vì API xem trước không trả nội dung dòng (`docs/29` mục 7).
- Hợp đồng API chính thức gộp ở `docs/28`; bàn giao Admin Web ở `docs/29`; nghiệm thu 3.5 ở `docs/27`.
- Chủ dự án nghiệm thu 3.5.5b và đóng giai đoạn 03 Backend ngày 14/12/2026. Mọi thay đổi Backend sau này phải báo nguyên nhân, đề xuất và được duyệt trước.
