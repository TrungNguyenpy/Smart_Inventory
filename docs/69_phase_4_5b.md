# Phase 4.5b: Đảo phiếu (hướng dẫn, kiểm thử, nghiệm thu)

Ngày lập: 18/12/2026. Trạng thái: **COMPLETED local 18/12/2026** (chủ dự án xác nhận nghiệm thu 23:54: commit mã `63b9f5d`, `commitDirty=False`, RunId `20261218-234537-61a0`, `Test-Web.ps1` 870/870 PASS, 0 FAIL, 0 SKIP; baseline mới **Web 673 unit / 181 E2E**, Backend 859). Chưa push, `CI`/`Web CI` NO RUN. Kế hoạch đã duyệt: `docs/68` (R1-R9), thay đổi R6 đã ghi vào `docs/66` mục 4.1. 4.5c chưa làm.

## 1. Phạm vi
Chỉ Admin Web. Không đổi Backend, API contract, `docs/28`, allowlist, proxy, dependency, CI, migration V1-V4, `ops/web-test-baseline.json`. Chức năng hủy phiếu 4.5a (Rút yêu cầu / Từ chối / Hủy đợt kiểm kê) giữ nguyên và không bị sửa; `cancel-dialog.tsx` và `document-cancel.ts` không đổi.

## 2. Hành vi
| Tình huống | Kết quả |
|---|---|
| Phiếu OPENING/RECEIPT/ISSUE/WASTE `POSTED`, chưa có yêu cầu đảo, OWNER/MANAGER | Nút **Yêu cầu đảo** (R1). STAFF, phiếu đã `REVERSED`, đã có yêu cầu hoặc phiếu đảo, kiểm kê, phiếu đảo: không có nút |
| Gửi yêu cầu | `POST /api/reversals` thân `{requestId, documentId, reason}`. Tên trường `documentId` đã đối chiếu với `ReversalRequest` của Backend (không phải `originalDocumentId`). Thành công thì mở phiếu đảo vừa tạo (R2) |
| Phiếu đảo `DRAFT`, OWNER/MANAGER khác người yêu cầu | Nút **Duyệt đảo** (hộp thoại lý do, `POST /api/reversals/{id}/approve` thân `{requestId, reason}`) và **Từ chối** (4.5a) |
| Người yêu cầu xem phiếu đảo của mình | **Duyệt đảo** bị vô hiệu kèm "Người yêu cầu không tự duyệt được"; vẫn có **Rút yêu cầu**. Backend vẫn là chốt chặn (403) |
| 409 `INSUFFICIENT_STOCK` (ở cả bước yêu cầu lẫn duyệt) | Bảng "Thiếu hàng" nguyên văn Backend; số lượng 64 bit giữ nguyên chữ số (qua `sendBody`). Web không tự tính tồn |
| 409 `REVERSAL_PENDING` / `STOCKTAKE_CONFLICT` | Liên kết tới yêu cầu đang chờ / các đợt kiểm kê liên quan |
| 403 | Làm mới vai trò (`me`); lỗi hiện trong hộp thoại |
| Mất phản hồi | Bảng "Chưa biết thao tác đã được thực hiện hay chưa"; không có Gửi lại trước khi **Kiểm tra**; lý do bị khóa. Kiểm tra đọc lại phiếu và **không khẳng định do chính người dùng thực hiện** ("chưa có bằng chứng đó là kết quả của lần gửi này"). Gửi lại dựng đúng thân cũ: cùng `requestId`, cùng payload |
| Đổi lý do sau khi bị từ chối rõ ràng | `requestId` mới; đổi lý do khi chưa rõ kết quả bị chặn |
| `/reversals` | OWNER/MANAGER; STAFF thấy "Không có quyền truy cập" và không gửi request. Lọc trạng thái (mặc định Chờ duyệt, "Tất cả trạng thái" ghi `status=ALL`), từ ngày/đến ngày. Mỗi dòng liên kết tới phiếu đảo; không đọc thêm từng phiếu (R6) |
| Menu | "Đảo phiếu" thành link cho OWNER/MANAGER; "Kiểm kê" vẫn mờ (đợt 4.5) |

## 3. Tệp thay đổi
| Loại | Tệp |
|---|---|
| Mới (mã) | `src/lib/document-reversal.ts`; `src/components/documents/reversal-dialogs.tsx`; `src/components/reversals/reversal-list.tsx`; `src/app/(app)/reversals/page.tsx` |
| Sửa (mã) | `src/components/documents/document-detail.tsx` (thêm nút, ba hộp thoại giữ ở `DocumentView`); `src/components/shell/nav.ts` (bỏ `batch` của "Đảo phiếu") |
| Mới (test) | `tests/unit/document-reversal.test.tsx` (27 test); `tests/unit/reversal-list.test.tsx` (6 test); `e2e/zz-phase45-reversal.spec.ts` (19 E2E); thêm cuối `e2e/support/backend.ts` |
| Test cũ đổi kỳ vọng (cần xem khi nghiệm thu) | `tests/unit/shell.test.tsx`: một dòng, thêm "Đảo phiếu" vào danh sách link của OWNER (Q12). `e2e/documents.spec.ts`: một chỗ, "không có nút" thành "đúng một nút, là Duyệt đảo" (docs/68 F9). Không xóa, không skip, không đổi kiểm tra nào khác |
| Tài liệu | `docs/66`, `docs/68`, `docs/69`, `docs/43` (mục bổ sung 4.5b), `PROJECT_PROGRESS.md` |

## 4. Đã kiểm trong lượt này, và chưa kiểm
| Kiểm tra | Kết quả | Ghi chú |
|---|---|---|
| `tsc --noEmit`, `eslint --max-warnings=0` | **PASS** | Sandbox Node 22 |
| `vitest run` toàn bộ | **672/673 PASS**, 1 FAIL | FAIL duy nhất là `toolchain.test.ts` (đòi Node 24.24.0; sandbox 22.23.5), cũng FAIL ở baseline trước khi sửa. 33 test mới PASS; 640 test cũ không bị xóa/skip, một test cũ đổi một kỳ vọng (mục 3) |
| 19 E2E mới và `documents.spec.ts` | **NOT RUN** | Cần Backend + PostgreSQL thật; mới chỉ qua lint và typecheck. Có thể phải sửa lặp như 4.5a |
| `Test-Web.ps1` đầy đủ, `Test-Full.ps1` | **NOT RUN** | |
| `CI` / `Web CI` | **NO RUN** | Chưa push |

Số kỳ vọng sau nghiệm thu: **673 unit / 181 E2E** (640 + 33; 162 + 19). Backend 859 không đổi và không chạy lại.

### 4.1 Kết quả chạy thật trên Windows (chủ dự án, 18/12/2026)
| Lần chạy | Commit | Kết quả |
|---|---|---|
| `-Spec zz-phase45-reversal.spec.ts`, RunId `20261218-233550-b217` | `94708ab` | PARTIAL **FAIL**: 13 PASS, 6 FAIL. Bốn test đảo đủ bốn loại (RECEIPT, OPENING, ISSUE, WASTE) lỗi `Cannot read properties of null (reading 'status')`; "từ chối rồi yêu cầu lại" và "mất phản hồi khi yêu cầu (máy chủ chưa nhận)" lỗi `... (reading 'id')` |
| `-Spec zz-phase45-reversal.spec.ts`, RunId `20261218-234249-2d33` | `63b9f5d` | PARTIAL PASS: 19/19 PASS, 0 FAIL, 0 SKIP (không dùng để nghiệm thu) |
| `Test-Web.ps1` đầy đủ, RunId `20261218-234537-61a0` | `63b9f5d`, `commitDirty=False` | **PASS 870/870**, 0 FAIL, 0 SKIP, exit 0: Web-Unit 674 mục, Web-E2E 184 mục (181 E2E thực chạy, tối thiểu 162), Web-Baseline 2, Web-Static 4, Web-Env 4, Cleanup 2 |

**Lỗi đã sửa (fix1, `63b9f5d`).** Nguyên nhân là lỗi race trong spec: `reversalOf()` được gọi ngay sau khi bấm Gửi yêu cầu hoặc Gửi lại, có thể đọc phiếu gốc trước khi `POST /api/reversals` được ghi, nên trả `null`. Không có dữ liệu cho thấy POST trả mã lỗi. Sửa chỉ ở `e2e/zz-phase45-reversal.spec.ts`: `confirmedRequest` chờ response bằng `waitForResponse` và khẳng định 200/201 (nếu khác thì lỗi nêu mã và thân thật của Backend); `reversalAfterRequest` chờ phiếu đảo xuất hiện bằng `expect.poll`. Không dùng `waitForTimeout`, không nới assertion, kiểm tra tồn kho, trạng thái chứng từ và audit giữ nguyên, Backend không đổi.

## 5. Lệnh chạy trên máy (PowerShell, Windows 10)
```powershell
# 1. Cây sạch trên main đã có 4.5a (7bb142e). Giải nén ZIP RA NGOÀI repo, rồi:
Expand-Archive -Path .\Smart_Inventory_4.5b.zip -DestinationPath ..\si45b -Force
git status --short            # phải trống
git am ..\si45b\patches\0001-feat-web-4.5b-reversal-request-approve-list.patch

# 2. Nhanh (PARTIAL, không dùng nghiệm thu)
powershell -ExecutionPolicy Bypass -File .\ops\Test-Web.ps1 -Spec zz-phase45-reversal.spec.ts
powershell -ExecutionPolicy Bypass -File .\ops\Test-Web.ps1 -Spec documents.spec.ts

# 3. Nghiệm thu: cây sạch, đã commit
powershell -ExecutionPolicy Bypass -File .\ops\Test-Web.ps1
```
Patch `0002` chỉ gồm tài liệu (`docs/43`, `66`, `68`, `69`, `PROJECT_PROGRESS.md`). Commit nghiệm thu (COMPLETED + `ops/web-test-baseline.json` 673/181, cải tiến D) đã lập sau khi chủ dự án xác nhận (mục 4.1). CI: đẩy lên rồi xem; theo B + C + D, CI chưa xanh không chặn bắt đầu 4.5c, nhưng nếu đỏ phải xử lý trước khi nghiệm thu đợt sau.

## 6. Checklist nghiệm thu 4.5b
- [x] `git status` sạch trước khi áp dụng; sau khi commit mã, `commitDirty = False`.
- [x] `Test-Web.ps1 -Spec zz-phase45-reversal.spec.ts`: 19/19 PASS (PARTIAL là bình thường).
- [x] `documents.spec.ts` PASS trong lần chạy đầy đủ (181 E2E, 0 FAIL; đã đổi một kỳ vọng). Chưa có lần `-Spec documents.spec.ts` riêng.
- [x] `Test-Web.ps1` đầy đủ PASS: 0 FAIL, 0 SKIP, kỳ vọng 673 unit / 181 E2E, Backend 859 không đổi.
- [x] Hủy phiếu 4.5a còn nguyên: `zz-phase45-cancel.spec.ts` 9/9 và `document-cancel.test.tsx` 20/20 nằm trong lần chạy đầy đủ.
- [x] Chủ dự án xem hai thay đổi kỳ vọng test cũ ở mục 3 và đồng ý.
- [ ] Kiểm tay (OWNER, MANAGER, STAFF) — **không được nêu trong xác nhận nghiệm thu, chưa ghi nhận là đã làm**; E2E Backend thật đã bao phủ nút theo vai trò, tự duyệt, thiếu hàng, mất phản hồi và `/reversals`, nhưng chưa ai nhìn bằng mắt:
  - [ ] Cả bốn loại phiếu (Nhập, Xuất, Hủy hàng, Tồn đầu) có nút Yêu cầu đảo với MANAGER, không có với STAFF.
  - [ ] Người yêu cầu thấy Duyệt đảo bị vô hiệu kèm giải thích; OWNER khác duyệt được; tồn kho đổi đúng một lần.
  - [ ] Thiếu hàng: hiện bảng nguyên văn, không ghi gì.
  - [ ] Tắt mạng (DevTools → Offline) lúc yêu cầu và lúc duyệt: Kiểm tra không khẳng định "do bạn"; Gửi lại chỉ sau Kiểm tra.
  - [ ] `/reversals` lọc, liên kết sang phiếu đảo; STAFF bị chặn.
- [x] Chủ dự án xác nhận (23:54). Chỉ khi đó mới ghi COMPLETED và nâng baseline.

## 7. Điểm cần chú ý
- Hai kỳ vọng test cũ phải đổi (F7 đính chính, F9) là điều kế hoạch `docs/68` chưa lường hết; đã nêu rõ để bạn quyết.
- Chưa có bản chạy trình duyệt thật cho màn mới trong lượt này: bố cục hộp thoại, nút và bảng chưa được nhìn bằng mắt.
- Danh sách `/reversals` không phân biệt "Từ chối" với "Rút yêu cầu" (danh sách không có `decision`); chi tiết phiếu có.
- Nhãn trạng thái dùng `statusLabel` hiện có: "Chờ duyệt", "Đã ghi sổ", "Đã hủy".
- S1, S2 vẫn ở 4.5S; đếm mù theo QĐ-B1 áp dụng từ 4.5d.
