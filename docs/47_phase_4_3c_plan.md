# Phase 4.3c: Đơn vị và quy đổi (kế hoạch chi tiết)

Trạng thái: **ĐÃ DUYỆT 17/12/2026 (C1-C8 mặc định) và đã triển khai; xem `docs/48`.**
Bổ sung đã duyệt: (1) kết quả chưa rõ mà đọc lại thấy đúng mã và đúng hệ số thì chỉ xác nhận đơn vị mong muốn đã tồn tại, không khẳng định do request của mình tạo ra; (2) giữ giới hạn 15 chữ số của UI, không làm tròn hay đổi hệ số lớn đã tồn tại; (3) hộp xác nhận nêu mã SKU, đơn vị gốc, mã chuẩn hóa, hệ số, cảnh báo không sửa/xóa được; (4) không tự gửi lại, chặn bấm đúp, kiểm đủ ba nhánh kết quả chưa rõ; (5) bảo toàn B5; (6) duyệt chỉnh sửa thành phần đã nghiệm thu đúng phạm vi mục 5; (7) giữ B12; (8) áp dụng cải tiến B và C.
Căn cứ: `docs/42` (4.3c), `docs/43` (quy ước form), `docs/45`-`docs/46` (4.3b đã COMPLETED local), mã Backend `SkuService.addUnit`. Đợt nhỏ: theo cải tiến C (`docs/36` mục 10), nghiệm thu bằng `Test-Web.ps1` đầy đủ.

## 1. Đã đối chiếu Backend (không đổi)

| Điều | Sự thật trong mã |
|---|---|
| API | `POST /api/skus/{id}/units`, body `{code, factor}`, 201 trả `Sku` đầy đủ. Đã có trong allowlist (`POST /api/skus/{id}/units`); không cần sửa allowlist, proxy hay Backend |
| Mã đơn vị | Backend `trim` rồi chữ thường; mẫu `^[\p{L}\p{N}][\p{L}\p{N}._ -]{0,19}$` (1-20 ký tự, bắt đầu bằng chữ hoặc số, cho phép `.` `_` `-` và khoảng trắng) |
| Hệ số | `Long`, **>= 2** (hệ số 1 dành cho đơn vị gốc). Không có giới hạn trên ở Backend |
| Trùng | 409 `UNIT_CODE_TAKEN` khi SKU đã có mã đó, **kể cả mã đơn vị gốc** (`g`, `ml`, `piece`) |
| Bất biến | Không sửa, không xóa đơn vị. Quy cách mới là đơn vị mới. Trigger `trg_unit_immutable` |
| SKU đang khóa | Backend **không kiểm** trạng thái: thêm đơn vị cho SKU đã ngừng dùng vẫn được |
| Quyền | OWNER, MANAGER ghi; STAFF chỉ đọc (như 4.3b) |
| Đồng thời | Không có version hay ETag. Hai người thêm cùng mã: người sau nhận 409 |

## 2. Phạm vi

Làm: nút "Thêm đơn vị" ở khối "Đơn vị tính" của `/skus/{id}` (chỉ OWNER, MANAGER); hộp thoại nhập mã và hệ số, có xem trước; xác nhận vì bất biến; làm mới khối đơn vị.
Không làm: sửa hoặc xóa đơn vị (Backend không cho); dùng đơn vị trong phiếu nhập/xuất (4.4); import CSV; Backend, migration, API contract, allowlist, proxy, dependency, CI.

## 3. Giao diện và luồng

1. Khối "Đơn vị tính" giữ nguyên cách hiển thị "1 thùng = 12.000 ml"; thêm nút **Thêm đơn vị** (ẩn với STAFF).
2. Hộp thoại "Thêm đơn vị" gồm: **Mã đơn vị** (ví dụ thùng, hộp), **Hệ số** (số nguyên >= 2, theo đơn vị gốc của SKU). Dòng xem trước luôn hiện: `1 thùng = 12.000 ml`, dùng mã **đã chuẩn hóa** (trim, chữ thường) và hệ số định dạng vi-VN. Nếu mã vừa nhập khác mã chuẩn hóa thì ghi rõ "Sẽ lưu là: thùng".
3. Bấm **Tiếp tục** → hộp xác nhận: "Thêm đơn vị `1 thùng = 12.000 ml` cho `{mã SKU}`. Đơn vị không sửa và không xóa được. Nhập sai thì phải thêm đơn vị mới, đơn vị sai vẫn còn." Nút "Thêm đơn vị" / "Quay lại".
4. Thành công: đóng hộp, banner `role="status"` "Đã thêm đơn vị.", khối đơn vị tải lại.
5. SKU đang ngừng dùng: vẫn thêm được, hộp thoại ghi một dòng "SKU này đang ngừng dùng."
6. Cập nhật dòng nhắc ở trang chi tiết sau khi tạo SKU ("...sẽ có ở đợt tiếp theo") thành nhắc dùng nút "Thêm đơn vị".

## 4. Quy tắc dữ liệu và an toàn

| Chủ đề | Quy tắc |
|---|---|
| Kiểm tra ở trình duyệt | Mã: bắt buộc, 1-20 ký tự theo mẫu Backend. Hệ số: số nguyên, >= 2, tối đa 15 chữ số (giới hạn UI như `INT64_UI_MAX`), dùng `parseRequiredInteger` của 4.3b. Lỗi hiện đúng ô; không gửi khi còn lỗi |
| Trùng mã | Nếu mã chuẩn hóa đã có trong danh sách đơn vị đang hiện (kể cả đơn vị gốc) thì báo ở ô mã, không gửi. Đơn vị không xóa được nên đã có thì chắc chắn trùng; Backend vẫn là bên quyết định cuối (409 `UNIT_CODE_TAKEN` vào ô mã) |
| Độ chính xác số | Không đưa phản hồi POST (do `apiFetch` phân tích, có thể làm tròn số lớn của SKU) vào cache. Sau khi ghi chỉ làm mất hiệu lực khóa SKU và tải lại bằng `fetchSkuExact` (B5 của 4.3b) |
| Không tự gửi lại | Không retry ghi. Kết quả chưa rõ: khóa hộp thoại, nút "Kiểm tra" đọc lại SKU: thấy đúng mã **và** đúng hệ số thì coi là đã ghi; thấy cùng mã nhưng khác hệ số thì báo người khác đã thêm, không kết luận là của mình, không cho gửi lại; không thấy thì cho "Gửi lại" (có xác nhận lại) |
| 409 `UNIT_CODE_TAKEN` | Lỗi ở ô mã, nội dung giữ nguyên, câu chữ nói rõ chưa thể kết luận là bản ghi của mình (như 4.3a) |
| 422 | Theo trường (`code`, `factor`); không khớp trường thì hiện lỗi chung |
| 403 | Hiện lỗi và `refreshRoleOnForbidden` (làm mới `me`) |
| 401, `SESSION_CHANGED` | Xử lý như 4.3a, im lặng chuyển về đăng nhập |
| Nháp | Không có (chỉ hai ô). Đóng hộp thoại là bỏ nội dung; Esc đóng được |
| Bấm đúp | Chỉ một request |

## 5. Tệp dự kiến

Mới: `src/components/skus/add-unit-dialog.tsx`; `tests/unit/sku-units.test.tsx`; `e2e/sku-units.spec.ts`.
Sửa mã mới của 4.3b (cần duyệt, Q4): `src/components/skus/sku-detail.tsx` (nút, banner, dòng nhắc), `src/lib/skus.ts` (kiểu và hàm chuẩn hóa mã đơn vị, chỉ thêm), `e2e/support/backend.ts` (thêm `addSkuUnit`, chỉ thêm), `tests/unit/skus.test.tsx` (chỉ thêm khi cần; không đổi test cũ).
Tài liệu: `docs/48` (bàn giao), `docs/36` (dòng baseline khi nghiệm thu), `PROJECT_PROGRESS.md`.

## 6. Kiểm thử

Ước lượng (không phải cam kết): **+12 unit / +5 E2E**, baseline đề xuất 326 / 73, báo số thực sau khi làm.

Unit: kiểm tra mã (rỗng, 21 ký tự, ký tự lạ, bắt đầu bằng `-`), hệ số (rỗng, 1, 0, thập phân, quá 15 chữ số); xem trước và "Sẽ lưu là"; trùng mã kể cả đơn vị gốc (`ML`); hộp xác nhận nêu đúng nội dung; body POST đúng `{code, factor}` kèm `X-SI-User`; bấm đúp; 409, 422 vào đúng ô; 403 làm mới vai trò; kết quả chưa rõ ba nhánh, không tự gửi lại; STAFF không có nút; SKU đang ngừng dùng vẫn thêm được; sau khi ghi tải lại qua `fetchSkuExact` (số lớn không bị làm tròn).
E2E (Backend thật, OWNER, MANAGER, STAFF): OWNER thêm `thùng` 12000 và thấy "1 thùng = 12.000 ml"; nhập `THÙNG` lưu thành `thùng`; mã trùng đơn vị gốc bị từ chối; hệ số 1 bị từ chối, không có SKU nào đổi; MANAGER thêm được; STAFF không có nút và gọi ghi qua BFF bị chặn; SKU ngừng dùng vẫn thêm được; mất phản hồi sau khi Backend đã ghi thì phải kiểm tra, không tự gửi lại. E2E có dùng bộ lọc phải chờ URL cập nhật trước thao tác kế tiếp (B12 vẫn chưa sửa).

Quy tắc giữ nguyên: không xóa, skip hay làm yếu test cũ; test mới dùng database dùng một lần; nghiệm thu bằng `Test-Web.ps1` đầy đủ, commit trước, cây sạch, báo cáo ghi đúng commit và `commitDirty = False`; theo cải tiến C, CI chạy song song và không chặn đợt kế tiếp, CI đỏ phải xử lý trước khi nghiệm thu đợt sau.

## 7. Quyết định cần bạn chốt (mặc định in đậm)

| # | Câu hỏi | Mặc định đề xuất | Lý do |
|---|---|---|---|
| C1 | Dùng hộp thoại hay biểu mẫu nhúng trong trang? | **Hộp thoại** (đúng `docs/42`) | Hai ô, gọn, tách khỏi trang chi tiết chỉ đọc |
| C2 | Một hay hai bước xác nhận? | **Hai bước**: nhập và xem trước, rồi hộp xác nhận bất biến | Đơn vị không sửa, không xóa được; sai thì còn mãi |
| C3 | Có chặn trùng mã ở trình duyệt không? | **Có**, chỉ với danh sách đang hiện; Backend vẫn là bên quyết định | Đơn vị không xóa nên đã có thì chắc chắn trùng |
| C4 | Duyệt sửa `sku-detail.tsx` và `skus.ts` của 4.3b (chỉ thêm) | **Duyệt** | Khối "Đơn vị tính" nằm trong trang chi tiết |
| C5 | Có đặt trần hệ số thấp hơn 15 chữ số không? | **Không**, dùng 15 chữ số như các số khác | Backend không có trần; tránh tự đặt nghiệp vụ |
| C6 | Cho thêm đơn vị khi SKU đang ngừng dùng? | **Cho**, kèm một dòng ghi chú | Backend cho phép; `docs/42` đã chốt |
| C7 | Số tài liệu | **`docs/47` kế hoạch, `docs/48` bàn giao 4.3c**; 4.3d dùng 49-50, 4.3e dùng 51 | `docs/46` đã dùng cho bàn giao 4.3b |
| C8 | Cảnh báo mềm khi hệ số rất lớn (ví dụ trên 1.000.000)? | **Không** | Xem trước và hộp xác nhận đã nêu rõ giá trị |

## 8. Rủi ro đã biết

- Backend đếm ký tự mã theo Java, trình duyệt theo Unicode; ký tự ngoài BMP có thể lệch. Trình duyệt chỉ là gợi ý, lỗi của Backend vẫn hiện đúng ô.
- Chuẩn hóa chữ thường ở trình duyệt có thể khác Backend với vài chữ đặc biệt; hộp xem trước nói "Sẽ lưu là", còn kết quả cuối lấy từ Backend sau khi tải lại.
- Không có version: hai người cùng thêm một mã, người sau nhận 409 (xử lý như mục 4).
- B12 (`useListParams`) vẫn là hạng mục bảo trì phải xử lý trước khi đóng 4.3, ưu tiên ở 4.3e.
