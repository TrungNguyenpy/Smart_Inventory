# Smart Inventory — 67. Đợt 4.5a: Hủy phiếu nháp (hướng dẫn, checklist nghiệm thu, bằng chứng)

Ngày lập: 18/12/2026 (cập nhật 22:50 sau lần chạy `-Spec` đầu). Trạng thái: **COMPLETED local 18/12/2026** (chủ dự án xác nhận nghiệm thu 23:08: commit `847e736`, `commitDirty=False`, RunId `20261218-225904-a6a2`, 818/818 PASS, 0 FAIL, 0 SKIP; baseline mới 640 unit / 162 E2E, Backend 859). Chưa push, CI NO RUN. Kế hoạch: `docs/66` (đã duyệt 18/12/2026). 4.5b chưa làm.

## 1. Phạm vi
Hủy phiếu nháp từ trang chi tiết chứng từ `/documents/{id}`, dùng `POST /api/documents/{id}/cancel` `{reason}`. Trên Backend chỉ có hai loại có nháp: yêu cầu đảo (REVERSAL) và đợt kiểm kê (STOCKTAKE). Không có `requestId` (hủy tự idempotent theo trạng thái; hủy lại là replay 200).

Ngoài phạm vi 4.5a: yêu cầu và duyệt đảo (4.5b), mọi màn kiểm kê (4.5c-e), menu `/reversals`, `/stocktakes` (vẫn mờ), S1/S2 (4.5S).

## 2. Hành vi
| Tình huống | Hiển thị |
|---|---|
| Yêu cầu đảo `DRAFT`, người xem là người yêu cầu (mọi vai trò có quyền) | nút **Rút yêu cầu** |
| Yêu cầu đảo `DRAFT`, người xem khác người yêu cầu, OWNER/MANAGER | nút **Từ chối** |
| Đợt kiểm kê `DRAFT`, người tạo hoặc OWNER/MANAGER | nút **Hủy đợt kiểm kê** |
| STAFF không phải người tạo; phiếu không phải `DRAFT`; loại phiếu không có nháp | không có nút |
- Bấm nút mở hộp thoại: mô tả hậu quả (tồn kho không đổi; phiếu gốc giữ nguyên; SKU được giải phóng), ô lý do bắt buộc 3-200 ký tự (web chỉ kiểm độ dài, không lưu nháp lý do).
- Gửi: một request duy nhất (chặn bấm lặp); thành công thì đóng hộp thoại, hiện thông báo, đọc lại phiếu và các dữ liệu liên quan (trừ `me`).
- Lỗi 4xx: 422 theo trường vào ô lý do; 409 `STATE_CONFLICT`, 403 `PERMISSION_DENIED`, 404 hiện trong hộp thoại, **hộp thoại không biến mất** dù phiếu đã đổi trạng thái; 403 làm mới vai trò (nút đổi theo vai trò mới).
- Mất phản hồi/5xx: khóa ô, hiện "Chưa biết thao tác đã được thực hiện hay chưa". **Kiểm tra** đọc lại phiếu: đã `CANCELLED` thì kết thúc; còn `DRAFT` thì mới cho **Gửi lại** đúng lý do đã gửi; đã sang trạng thái khác thì không cho gửi lại. Không tự thử lại.
- Quyền và trạng thái do Backend quyết định; ẩn/hiện nút chỉ để tiện dùng.

## 3. Tệp thay đổi
| Loại | Tệp |
|---|---|
| Mới | `admin-web/src/lib/document-cancel.ts` (kiểm lý do, chọn nhãn/hành động theo vai trò và người tạo) |
| Mới | `admin-web/src/components/documents/cancel-dialog.tsx` |
| Mới | `admin-web/tests/unit/document-cancel.test.tsx` (20 test) |
| Mới | `admin-web/e2e/zz-phase45-cancel.spec.ts` (9 test, Backend thật) |
| Sửa | `admin-web/src/components/documents/document-detail.tsx` (thêm `DocumentActions`, tách `DocumentBody`, `DocumentView` giữ hộp thoại; không đổi phần hiển thị cũ) |
| Sửa | `admin-web/e2e/support/backend.ts` (chỉ **thêm** helper ở cuối file) |
| Tài liệu | `docs/66`, `docs/67`, `PROJECT_PROGRESS.md` |
Không đổi: Backend, migration V1-V4, `docs/28`, allowlist (đã có `POST /api/documents/{id}/cancel`), proxy, dependency, CI, `ops/web-test-baseline.json`, `nav.ts`, `shell.test.tsx`, mọi test cũ.

## 4. Đã kiểm trong lượt này, và chưa kiểm
Môi trường lập trình: sandbox Linux, Node **22.23.5** (repo yêu cầu 24.24.0), không có Docker/Gradle/PostgreSQL.

| Hạng mục | Kết quả | Ghi chú |
|---|---|---|
| `npm run lint` (`--max-warnings=0`) | **PASS** | |
| `npm run typecheck` | **PASS** | |
| `vitest run` toàn bộ | **639/640 PASS**, 1 FAIL | FAIL duy nhất là `toolchain.test.ts` (đòi Node 24.24.0, sandbox là 22.23.5); ca này cũng FAIL ở baseline trước khi sửa (619/620). 20 test mới PASS; 620 test cũ không đổi |
| `zz-phase45-cancel.spec.ts` (9 E2E) | **Lần 1 (chủ dự án, 18/12 22:38, `ops/reports/20261218-223854-d674`, PARTIAL): 8 PASS, 1 FAIL**; sau bản sửa (mục 4.1): **NOT RUN lại** | cần chạy lại trên Windows |
| `Test-Web.ps1` đầy đủ | **NOT RUN** | chủ dự án chạy trên Windows |
| `Test-Full.ps1` | **NOT RUN** | không bắt buộc cho đợt nhỏ (`docs/36` mục 3): không đổi Backend, ops, workflow, API contract |
| `CI`, `Web CI` | **NO RUN** | chưa push |
Kỳ vọng sau `Test-Web.ps1` sạch: **640 unit / 162 E2E** (620 + 20; 153 + 9). Đây là kỳ vọng, không phải kết quả; baseline chính thức chỉ nâng sau nghiệm thu.

### 4.1 Lỗi tìm thấy bằng E2E thật và bản sửa (patch `0002`)
Test FAIL: "đổi quyền giữa chừng" (MANAGER bị hạ xuống STAFF khi đang mở hộp thoại). Nguyên nhân (đã tái hiện bằng unit test trên mã cũ): khi vai trò đổi, `SessionProvider` gọi `discardRoleScopedData` (đặt lại mọi query trừ `me`), phần đọc phiếu quay về "Đang tải" và hộp thoại, nằm trong phần đó, bị gỡ cùng thông báo 403. Sửa: trạng thái hộp thoại chuyển lên `DocumentView` (ngoài phần đọc phiếu); `SessionProvider` và mọi mã dùng chung không đổi. Thêm 2 unit test hồi quy mô phỏng mạng chậm lúc đọc lại phiếu; cả hai FAIL trên mã cũ và PASS trên mã mới. 8 E2E còn lại đã PASS ở lần chạy đầu và không bị bản sửa này đụng tới, nhưng vẫn phải chạy lại đủ 9.

Lỗi tìm ra khi tự kiểm trước đó (đã sửa trước khi bàn giao): hộp thoại bị gỡ khỏi màn hình ngay khi phiếu được đọc lại ở trạng thái không còn `DRAFT` (ví dụ đã được duyệt), làm mất thông báo lỗi 409; nay `DocumentActions` giữ hành động đã chốt lúc mở hộp thoại.

## 5. Lệnh chạy trên máy (PowerShell, Windows 10)
```powershell
cd D:\University\Project\Smart_Inventory
git status                      # phải sạch trước khi áp dụng
git am <đường dẫn>\0001-feat-web-4.5a-cancel-draft-documents.patch <đường dẫn>\0002-fix-web-4.5a-keep-cancel-dialog-when-role-changes-mi.patch
# Nếu đã chép tệp từ ZIP lần trước vào cây làm việc: chép đè bằng thư mục files\ của ZIP mới, rồi commit mã một lần (bỏ qua git am)
cd admin-web
npm ci
npm run lint
npm run typecheck
npx vitest run tests/unit/document-cancel.test.tsx
cd ..
# Chạy riêng spec mới với Backend thật (kết quả luôn PARTIAL, không dùng nghiệm thu):
powershell -ExecutionPolicy Bypass -File .\ops\Test-Web.ps1 -Spec zz-phase45-cancel.spec.ts
# Nghiệm thu (cây làm việc sạch, đã commit mã):
git rev-parse --short HEAD
powershell -ExecutionPolicy Bypass -File .\ops\Test-Web.ps1
```
Sau nghiệm thu: commit tài liệu và baseline riêng (`docs/**`, `PROJECT_PROGRESS.md`, `ops/web-test-baseline.json`), kiểm `git diff --name-only <commit mã> HEAD` chỉ gồm các tệp đó, rồi push một lần (cải tiến B + C + D).

## 6. Checklist nghiệm thu 4.5a
- [x] `git status` sạch trước khi áp dụng; sau khi commit mã, `commitDirty = False` trong báo cáo.
- [x] `npm run lint`, `npm run typecheck` PASS trên Node 24.24.0.
- [x] `document-cancel.test.tsx` 20/20 PASS; toàn bộ unit ≥ 640, không test cũ nào bị xóa, skip hay sửa.
- [x] `Test-Web.ps1 -Spec zz-phase45-cancel.spec.ts`: 9/9 PASS (PARTIAL là bình thường).
- [x] `Test-Web.ps1` đầy đủ PASS: 0 FAIL, 0 SKIP, mã thoát 0, kỳ vọng 640 unit / 162 E2E, Backend 859 không đổi (không chạy lại Backend).
- [ ] Kiểm tay trên giao diện (OWNER, MANAGER, STAFF):
  - [ ] MANAGER tạo yêu cầu đảo (qua API hoặc phiếu mẫu) thì thấy **Rút yêu cầu**, không thấy **Từ chối**; OWNER xem cùng phiếu thấy **Từ chối**, không thấy **Rút yêu cầu**.
  - [ ] Lý do 2 ký tự: báo lỗi, không gửi; 3 ký tự: gửi được.
  - [ ] Sau khi hủy: phiếu "Đã hủy", dòng "Hủy bởi ... : lý do", phiếu gốc vẫn "Đã ghi sổ", tồn kho không đổi, có thể yêu cầu đảo lại.
  - [ ] Hủy đợt kiểm kê: SKU tạo được đợt mới; lịch sử đếm còn nguyên.
  - [ ] STAFF không phải người tạo: không có nút.
  - [ ] Tắt mạng (DevTools → Offline) lúc bấm hủy: hiện "Chưa biết…", Kiểm tra hoạt động đúng, không có "Gửi lại" trước khi Kiểm tra.
- [ ] Nhật ký (OWNER): mỗi phiếu hủy có đúng một bản ghi `CANCEL` với lý do.
- [x] Không file nào ngoài danh sách mục 3 bị đổi (`git diff --stat`).
- [x] Chủ dự án xác nhận. Chỉ khi đó mới ghi COMPLETED và nâng baseline.

### 6.1 Kết quả nghiệm thu (18/12/2026)
| Hạng mục | Kết quả |
|---|---|
| `Test-Web.ps1 -Spec zz-phase45-cancel.spec.ts` lần 1 và lần 2 (trước bản sửa) | FAIL 1/9 (`20261218-223854-d674`, `20261218-224731-759f`) |
| Cùng lệnh sau patch `0002` | 9/9 PASS (`20261218-225522-45ae`, commit `847e736`) |
| `Test-Web.ps1` đầy đủ | **818/818 PASS**, 0 FAIL, 0 SKIP, mã thoát 0 (`20261218-225904-a6a2`); E2E thực chạy 162; commit `847e736`, `commitDirty=False` |
| Baseline | `ops/web-test-baseline.json`: 620/153 nâng lên **640/162**. Backend 859 không chạy lại, không đổi |
| CI / Web CI | NO RUN (chưa push) |
| Các mục kiểm tay giao diện và nhật ký trong checklist | Để mở (`[ ]`): chưa có bằng chứng được ghi lại; chủ dự án nghiệm thu dựa trên kết quả kiểm thử tự động |

## 7. Điểm cần chú ý
- Không có bản chạy trình duyệt thật cho màn mới trong lượt này; bố cục hộp thoại và nút chưa được nhìn bằng mắt.
- Nút hủy hiện ở vùng đầu trang chi tiết; vị trí/kiểu (nút `danger`) có thể chỉnh nếu bạn muốn khác.
- Hủy không có `requestId`: hai lần hủy đồng thời đều trả 200 và chỉ ghi một audit (Backend bảo đảm; test E2E kiểm).
- Bảo lưu cho các đợt sau: "đếm mù" đã chốt là quy ước giao diện, không phải bảo mật Backend (`docs/66` mục 4.1, QĐ-B1), áp dụng từ 4.5d; S1, S2 ở 4.5S.
