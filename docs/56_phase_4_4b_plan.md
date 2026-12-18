# Smart Inventory — 56. Kế hoạch Phase 4.4b: Nhập kho (Receipt) và khung phiếu dùng chung

Ngày 17/12/2026. Trạng thái: **ĐÃ DUYỆT 17/12/2026** (QĐ1-QĐ5 kèm điều chỉnh, mục 5); đã triển khai, chờ nghiệm thu (`docs/57`). Nền: `main` tại `6ed4ab6`; baseline 505 unit / 104 E2E, Backend 859.
Kế thừa `docs/54` (Q1-Q10) và `docs/55` mục 7. Khi khác nhau, tài liệu này (sau khi duyệt) ưu tiên cho 4.4b.

## 1. Phạm vi
| Làm | Không làm |
|---|---|
| Chốt ID không an toàn toàn ứng dụng (Q2) | `expectedOrderId` (4.6, Q7) |
| Khung phiếu dùng chung cho 4.4b-e | Tồn đầu, Xuất, Hủy (4.4c-e) |
| Trang `/receipts/new`, menu "Nhập kho" | Backend, migration, API, proxy, allowlist, dependency, workflow |
| `useDraft`: khôi phục lần gửi chưa rõ | Đổi hành vi `minStock` ở `/skus` |

Thứ tự trong đợt: (1) chốt ID, (2) `useDraft`, (3) khung phiếu, (4) form Nhập kho.

## 2. Q2: chốt ID
| Đường đi | Xử lý |
|---|---|
| `apiFetch`, phản hồi thành công (gồm ID trả về sau khi ghi) | Đọc `text()`, `assertSafeIds` trên chữ gốc, rồi `JSON.parse` |
| `apiFetch`, `fetchJsonText`, thân lỗi | Cũng kiểm; ID không an toàn thì `UNSAFE_ID` |
| `fetchJsonText`, `sendExact` thành công | Đã có từ 4.4a |
| Đăng nhập qua BFF (`session-handlers.ts`) | Server đang `JSON.parse` `user.id` trước khi trình duyệt thấy: kiểm trên chữ gốc (QĐ1) |
| `?skuId=`, `?supplierId=` trên URL (`alert-list`, `document-list`, `sku-list`) | Giới hạn `^[1-9]\d{0,14}$` như route chi tiết; quá dài thì bỏ qua tham số |
| ID trên đường dẫn trang | Đã giới hạn 15 chữ số, không đổi |

`UNSAFE_ID` sau khi ghi (2xx) được coi là **chưa rõ kết quả**, không phải thất bại. Sau đợt này sẽ rà bằng test rằng không còn đường đọc ID nào chưa kiểm; trước đó chưa tuyên bố Q2 hoàn tất.

## 3. Quyền và trường dữ liệu
| Trường | Quy tắc web | Backend quyết định |
|---|---|---|
| SKU | Tìm theo mã/tên, chỉ SKU đang hoạt động | `SKU_INACTIVE` |
| Đơn vị | Từ chi tiết SKU; hệ số hiển thị nguyên văn (`unitFactorText`) | thuộc đúng SKU |
| Số lượng | Bắt buộc, `parseQuantityInput` (> 0, 12+6) | quy đổi nguyên, vừa 64 bit |
| Mã lô | Tùy chọn, ≤ 50 và đúng mẫu ký tự; trống thì server sinh | `LOT_CONFLICT` |
| Hạn dùng | Bắt buộc nếu SKU theo dõi hạn; không có ô nếu không | `LOT_EXPIRED` |
| Giá nhập / ĐVT gốc | `parsePriceInput` (≥ 0); **ẩn với STAFF** | `LOT_CONFLICT`, `UNIT_COST_NOT_ALLOWED` |
| Ghi chú | ≤ 500 | |
| Thời điểm nghiệp vụ | Ô tùy chọn cho OWNER/MANAGER, giờ Việt Nam (`+07:00`); mặc định không gửi | không tương lai, ≤ 48 giờ, sau mốc kiểm kê (`INVALID_TIME`); > 5 phút cần OWNER/MANAGER |

1-200 dòng. `Ctrl+Enter`: xem trước; `Enter` ở ô cuối: thêm dòng.

## 4. Luồng nghiệp vụ

### 4.1 Luồng thường
1. Nhập phiếu; nháp tự lưu trong `sessionStorage` (chuỗi đúng như gõ).
2. **Xem trước** (`sendExact` tới `/api/receipts/preview`, không có `lotCode`, `unitCost`). Sửa bất kỳ ô nào thì bản xem trước bị bỏ, phản hồi cũ về muộn bị bỏ qua.
3. Hiện quy đổi, cảnh báo cận hạn, số lượng lớn. Web tự định dạng từ `enteredQty`, `unitCode`, `baseQty` của Backend, **không nhân**. Không dùng chuỗi `display` vì nó trộn dấu chấm thập phân với dấu chấm ngăn nghìn.
4. **Ghi sổ**: hộp xác nhận; nếu `requiresConfirmation` thì phải tick "số lượng đúng", khi đó gửi `confirmLargeQuantity: true`.
5. 201 hoặc 200 replay: xóa nháp, làm mới cache, mở `/documents/{id}`.

Preview không kiểm được xung đột lô (không nhận mã lô, giá): lỗi này chỉ hiện khi ghi.

### 4.2 `requestId` và các kết quả
| Kết quả | Trạng thái | Xử lý |
|---|---|---|
| 409 `CONFIRMATION_REQUIRED` | chưa ghi | Hiện `requestedBaseQty`, `thresholdBaseQty`; đồng ý thì gửi cùng `requestId`, chỉ thêm `confirmLargeQuantity` |
| 4xx khác ở lần gửi đầu | bị từ chối | Lỗi đúng dòng; sửa nội dung thì `requestId` mới |
| 401 | chưa ghi | Đăng nhập lại, giữ nguyên |
| 403 `FORBIDDEN` / `PERMISSION_DENIED` | bị từ chối | Làm mới vai trò (cả hai mã) |
| Mạng, 5xx, `UNSAFE_ID`, `BAD_RESPONSE`, phản hồi bị bỏ do đổi vai trò | **chưa rõ** | Khóa form, mục 4.3 |
| `IDEMPOTENCY_CONFLICT` | chưa rõ | Không đổi `requestId`; kiểm Chứng từ |

`CONFIRMATION_REQUIRED` khớp Backend: `InboundService` khóa theo `requestId`, tra phiếu đã ghi rồi mới kiểm ngưỡng; cờ xác nhận không nằm trong hash; lần bị từ chối không lưu gì. E2E phải chứng minh.

### 4.3 Chưa rõ kết quả
- Trước khi gửi, lưu **đúng chuỗi thân request**, `requestId`, `unresolved = true`. Tải lại trang thì form mở ở trạng thái khóa.
- **Gửi lại**: gửi nguyên chuỗi đã lưu, không dựng lại từ form, không tự gửi. Đổi vai trò hay hết phiên không sửa chuỗi. Ngoại lệ duy nhất: thêm `confirmLargeQuantity` sau khi người dùng xác nhận (QĐ3).
- **STAFF và thân có giá (QĐ4, chốt 18/12)**: giá bị gỡ khỏi `sessionStorage`, giữ `requestId` để đối soát, chỉ OWNER/MANAGER được bỏ yêu cầu (`docs/57` mục 8). Trước đó: không cho gửi lại; không xóa `unitCost`, không sửa thân, không cấp `requestId` mới; giữ trạng thái chưa rõ và hướng dẫn kiểm Chứng từ cùng quản lý. Web đọc lại vai trò ngay trước khi gửi lại.
- Gửi lại bị từ chối: vẫn là chưa rõ.
- **Lối thoát**: mở Chứng từ, tick "đã kiểm tra", bấm tạo yêu cầu mới. Chỉ người dùng làm được.
- Đăng xuất khi còn lần gửi chưa rõ: hộp xác nhận cảnh báo riêng.
- Nháp **chưa gửi** vẫn sửa được; thành STAFF thì bỏ giá trước lần gửi đầu.

### 4.4 Thiết kế `useDraft`
Thêm `unresolved`, `sentBody`, `resend()`; `draft-store` lưu thêm `sentBody` (trường tùy chọn, không đổi `version`). Giữ chữ ký cũ để 3 test hiện có qua nguyên vẹn. `write-intent.ts` không đổi.

### 4.5 Khung phiếu dùng chung
`LineTable` (mỗi loại phiếu tự vẽ ô của dòng), `SkuPicker`, `PreviewPanel`, `UnresolvedPanel`, hook gửi phiếu. 4.4c-e chỉ khai báo trường, payload và phần riêng (chọn lô, lý do). Không dựng trước phần chọn lô.

## 5. Quyết định đã duyệt (17/12/2026)
| # | Quyết định |
|---|---|
| QĐ1 | Kiểm ID trong `session-handlers.ts`, trên chữ gốc, trước `JSON.parse` |
| QĐ2 | Duyệt file bổ sung ở mục 5-6; không mở rộng ngoài danh sách khi chưa duyệt |
| QĐ3 | `CONFIRMATION_REQUIRED`: người dùng xác nhận rõ; chỉ thêm `confirmLargeQuantity: true`, giữ `requestId`; lưu thân đã xác nhận trước khi gửi; mất phản hồi tiếp thì gửi lại đúng thân mới; chứng minh bằng E2E |
| QĐ4 | **Đổi so với đề xuất**: STAFF không được gửi lại thân có giá tạo khi còn là OWNER/MANAGER (mục 4.3). Rà lưu trữ và đối chiếu BA ghi ở `docs/57` |
| QĐ5 | Một đợt: chốt ID → `useDraft` → khung phiếu → Nhập kho |

Bổ sung đã duyệt: ID không an toàn trong phản hồi 2xx là chưa rõ kết quả; phân biệt giới hạn route 15 chữ số với `MAX_SAFE_INTEGER`; lối thoát phải cảnh báo trùng phiếu; nháp gắn đúng tài khoản và loại phiếu, không chứa bí mật; khung chung không chứa logic riêng của RECEIPT.

## 6. File dự kiến (`admin-web/`)
Mới:
- `src/lib/stock-write.ts`
- `src/components/stock-write/{line-table,sku-picker,preview-panel,unresolved-panel,use-document-submit,receipt-form}.ts(x)` (không tạo `document-form`, `submit-bar`: chưa cần)
- `src/app/(app)/receipts/new/page.tsx`
- `tests/unit/{id-guard,stock-draft,stock-write,receipt-form}.test.ts(x)`
- `e2e/zz-phase44-receipts.spec.ts`

Sửa:
| File | Thay đổi |
|---|---|
| `src/lib/api.ts`, `raw-fetch.ts` | Chốt ID |
| `src/server/session-handlers.ts` | Chốt ID khi đăng nhập (QĐ1) |
| `src/components/{alerts/alert-list,documents/document-list,skus/sku-list}.tsx` | Giới hạn ID trên URL |
| `src/lib/use-draft.ts`, `draft-store.ts` | Khôi phục chưa rõ |
| `src/components/shell/{nav.ts,user-actions.tsx}` | Bật menu; cảnh báo đăng xuất |
| `tests/unit/shell.test.tsx` | Chỉ thêm "Nhập kho" vào danh sách link mong đợi (Q9) |
| `e2e/support/backend.ts` | Chỉ thêm hàm |
| `docs/43`, `docs/57`, `PROJECT_PROGRESS.md`; baseline và `docs/36` ở commit nghiệm thu | Tài liệu |

Nếu cần sửa file khác: báo trước.

## 7. Kế hoạch test
**Unit (ước khoảng +60):**
- Chốt ID: `apiFetch` thành công và lỗi, ID sau khi ghi, đăng nhập BFF, tham số URL; `MAX_SAFE_INTEGER` qua, 2^53 bị chặn.
- `useDraft`: khôi phục sau mount lại, `resend` đúng từng byte, từ chối khi gửi lại vẫn chưa rõ, không lưu bí mật.
- Payload: chuỗi chính xác, không `Number`, bỏ giá với STAFF, `occurredAt`.
- Form: theo `trackExpiry`, preview cũ bị bỏ, xác nhận số lớn, bấm đúp, lỗi theo dòng, bảng mục 4.2.

**E2E, Backend và PostgreSQL thật (ước khoảng +11):**
1. Q1 **qua giao diện**: nhập `123456789012,123456` với hệ số 1.000.000; preview, ghi, đọc lại `123.456.789.012.123.456` ở chứng từ, lô, sổ cái; thân request chứa đúng chữ số; giá 18 chữ số.
2. Nhập thường: lô tự sinh, hạn dùng, replay.
3. `CONFIRMATION_REQUIRED` (3 lần nhập trước) rồi ghi cùng `requestId`.
4. Mất phản hồi sau khi Backend đã ghi, gửi lại: đúng 1 phiếu.
5. Như 4, có tải lại trang.
6. Hết phiên giữa chừng, đăng nhập lại.
7. MANAGER bị hạ thành STAFF khi đang chưa rõ: không gửi lại được (cả khi trang chưa biết vai trò mới), không hiện giá, thân không đổi; khôi phục quyền thì gửi lại, đúng 1 phiếu.
8. STAFF không thấy giá, thời điểm.
9. `LOT_CONFLICT`, lô hết hạn: lỗi đúng dòng.
10. Ghi lùi bởi MANAGER.
11. Nhập bằng bàn phím, 768 px không cuộn ngang.

`ZZ-`, tài khoản riêng, không đụng OWNER khởi tạo hay `smartinv_dev`. Số test là ước lượng.

## 8. Tiêu chí nghiệm thu
- [ ] ID từ 2^53 bị chặn ở mọi đường tại mục 2.
- [ ] Round-trip 18 chữ số qua giao diện PASS với Backend và PostgreSQL thật.
- [ ] Gửi lại đúng từng byte; mọi kịch bản chưa rõ chỉ tạo 1 phiếu.
- [ ] STAFF không thấy giá và ô thời điểm, không gửi lại được thân có giá.
- [ ] Khung phiếu không chứa logic riêng của Nhập kho.
- [ ] Test cũ không đổi (trừ kỳ vọng menu), FAIL 0, SKIP 0; baseline không thấp hơn 505/104.
- [ ] `Test-Web.ps1` PASS, exit 0, đúng commit, `commitDirty = False`; chủ dự án xác nhận.

Quy trình: cải tiến B (`-Spec` khi phát triển) + C (không chờ CI) + D (commit chỉ tài liệu, `docs/36` mục 13); commit triển khai, nghiệm thu, commit tài liệu + baseline, push một lần. `Test-Full` dành cho khi đóng 4.4.

## 9. Rủi ro và giới hạn
- Đổi `apiFetch` ảnh hưởng mọi màn: giữ nguyên hành vi lỗi, chạy toàn bộ test cũ.
- Đóng tab thì mất `requestId`: phải tự kiểm Chứng từ.
- Không gửi `occurredAt` mà gửi lại muộn và lần đầu chưa ghi: phiếu mang giờ của lần gửi lại.
- Có `occurredAt` và gửi lại sau 48 giờ, hoặc STAFF gửi lại phiếu ghi lùi: bị từ chối nếu chưa ghi.
- Ghi nhầm chưa đảo được trên web đến 4.5.
- Claude không build được Backend: E2E thật sẽ là NOT RUN khi bàn giao.
