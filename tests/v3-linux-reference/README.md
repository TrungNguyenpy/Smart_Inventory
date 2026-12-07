# Test SQL tham khảo cho V3 (chỉ chạy trên Linux)

Bộ script bash dùng psql và các cluster PostgreSQL 16 tạm (initdb), chạy bằng quyền `postgres` hệ điều hành.
**Đây là test tham khảo, không phải một phần của build.** Không chạy trên Windows.

Các kiểm tra chính đã được chuyển thành test tự động bằng Kotlin/Testcontainers
(`RoleIsolationIT`, `V3ProvisioningIT`, `FlywayMigrationIT`). Ma trận lỗi 44 ca (`matrix.sh`) chưa được chuyển hết sang Kotlin;
Kotlin hiện chỉ có 6 ca provisioning/lỗi trong `V3ProvisioningIT`.

| Script | Nội dung |
|---|---|
| `mkcluster.sh` | Tạo cluster PG16 tạm (trust auth) |
| `scenario.sh` | 3 kịch bản provisioning A/B/C, áp V1, V2, V3 rồi chạy `smoke_as_app.sh` |
| `smoke_as_app.sh` | 60 ca bằng `smartinv_app`: đường đi đúng, chặn ghi trực tiếp, khớp bảng GRANT |
| `matrix.sh` | 44 ca lỗi cho V3 (membership, sở hữu, quyền cấp sẵn, database-level) |

Lưu ý: các script có đường dẫn tuyệt đối của môi trường Linux đã dùng (`/home/claude/...`); cần chỉnh biến `M` (thư mục migration) và `V3` nếu chạy nơi khác.
