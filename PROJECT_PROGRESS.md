# Smart Inventory — PROJECT_PROGRESS

Cập nhật: 06/12/2026 (nghiệm thu giai đoạn 02)

| Giai đoạn | Trạng thái |
|---|---|
| 01 Business Analysis | COMPLETED (chủ dự án duyệt 05/12/2026) |
| 02 Database Design | COMPLETED 100% (chủ dự án nghiệm thu 06/12/2026 trên Docker local) |
| 03 Backend | CHƯA BẮT ĐẦU (đoạn chat riêng, chốt 8 câu hỏi trong `docs/03_backend_handover.md` trước) |
| 04 Admin Web | CHƯA BẮT ĐẦU |
| 05 Mobile | CHƯA CHỐT |

Phạm vi V1/V2: giữ nguyên theo `docs/01_business_analysis.md` mục 1.
Repo: https://github.com/TrungNguyenpy/Smart_Inventory (nhánh `main`).

## Migration đã khóa
| File | git blob | Ghi chú |
|---|---|---|
| `backend/src/main/resources/db/migration/V1__init.sql` | `a86ffa03609b45e5a71440424e30c97ee38fc534` | commit `fb8f905` |
| `backend/src/main/resources/db/migration/V2__fix_approval_rules.sql` | `10150924f917100f107022daafa7743c64ca266e` | khóa 06/12/2026; sha256 `997b841d4d527b9029823299a0e0fbcb951a16ffd3ece8ea0fb3b08de0420edf` |

- Không sửa, không đổi tên hai file này. Mọi thay đổi schema dùng migration mới, bắt đầu từ `V3__...`.
- Kiểm tra: `git hash-object <file>` phải ra đúng giá trị trên. V2 chỉ khóa theo hash nội dung; hash này tính từ bản ZIP cuối, chủ dự án cần so với file trong repo trước khi commit (chưa có commit id của V2).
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
- [ ] Chủ dự án commit và push; ghi commit id vào bảng migration ở trên.

## Điểm lịch sử
Kết luận nghiệm thu đầu tiên (05/12/2026) "V1 đúng, test sai" là SAI và đã bị thay thế; quy tắc duyệt chính thức nằm ở `docs/01_business_analysis.md` mục 2.

## Việc nhỏ tồn đọng
- `.gitignore` chứa nhầm hai dòng lệnh PowerShell (`@"` và `"@ | Set-Content ...`). Đề xuất xóa.

## Chưa kiểm thử và giới hạn (giữ nguyên)
Chi tiết ở `docs/02_database_design.md`, mục "Giới hạn" và "Chưa kiểm thử". Chính:
- Flyway chưa chạy (V1, V2 mới áp bằng psql). Chưa có code Kotlin/Spring Boot.
- Deadlock nhiều SKU, tải cao, hai người cùng đếm một lô; nhiều quy tắc phụ chưa có test riêng.
- Người đếm bị ghi đè trước V2 không khôi phục được.
- Người có quyền SQL trực tiếp có thể cố ý vượt cờ và trigger; role ứng dụng chưa tách.

## Bàn giao
Giai đoạn 03 mở đoạn chat riêng. Đọc theo thứ tự: file này, `docs/03_backend_handover.md`, `docs/02_database_design.md`, `docs/01_business_analysis.md`, `V1__init.sql`, `V2__fix_approval_rules.sql`. Không đánh dấu COMPLETED khi chưa được chủ dự án xác nhận kết quả kiểm thử.
