# Smart Inventory — 64. Kế hoạch Phase 4.4f: Integration & Acceptance (đóng Phase 4.4)

Ngày 18/12/2026. Trạng thái: **COMPLETED 18/12/2026** (chủ dự án xác nhận; `docs/65`) (QĐ1–QĐ6 mặc định đã được chủ dự án duyệt 18/12/2026 21:20). Chưa đánh dấu COMPLETED; Test-Web và Test-Full PASS trên commit `f5a8c3f` (mục 10.7). Nền: `main` tại `43fc063` (đã `git fetch`, khớp bản chủ dự án đã push); baseline 610 unit / 146 E2E, Backend 859.
Kế thừa `docs/54` (dòng 4.4f: "Ma trận quyền, cache, phiên, tablet 768 px, tài liệu"), `docs/55`, `docs/57`, `docs/59`, `docs/61`, `docs/63`. Không đổi nghiệp vụ, Backend, migration, API, allowlist, proxy, dependency, CI.

## 1. Bản chất của đợt này
4.4f **không thêm tính năng**. Đợt này chứng minh bốn phiếu kho (Nhập, Tồn đầu, Xuất, Hủy) hoạt động đúng **cùng nhau** và đóng Phase 4.4 bằng bằng chứng. Mã sản phẩm chỉ đổi nếu rà soát tìm ra lỗi; khi đó báo cáo trước, chờ duyệt rồi mới sửa (Q9).

| Làm | Không làm |
|---|---|
| Spec tích hợp `zz-phase44-integration.spec.ts` (mục 3) | Tính năng mới, Kiểm kê/Đảo phiếu (4.5) |
| Rà soát mã 4.4 theo danh sách R (mục 4), báo cáo phát hiện | Sửa Backend (kể cả việc Backend từ chối `unitCost` của STAFF), sửa `session-provider`, route chi tiết chứng từ 16 chữ số |
| Unit "hợp đồng" nhỏ giữ cho bốn form không lệch nhau (mục 5) | Đổi workflow CI |
| Hồ sơ đóng `docs/64` kết quả + bàn giao sang 4.5, cập nhật `docs/54`, `docs/43`, `PROJECT_PROGRESS.md` | Triển khai production |

## 2. Hiện trạng đã kiểm (đọc mã `43fc063`)
- Làm mới cache: `use-document-submit.ts` làm mất hiệu lực **mọi** truy vấn trừ `me` sau khi ghi thành công, nên Tồn kho, Lô, Sổ cái, Chứng từ, Cảnh báo đều tải lại. `waste-form.tsx` có thêm một lần làm mới `INVENTORY_KEY` là **thừa nhưng vô hại** (không sửa, ghi vào báo cáo).
- Đăng xuất: `user-actions.tsx` đọc `listDraftForms(user.id)` nên tự bao cả bốn khóa nháp (`receipt`, `opening`, `issue`, `waste`); E2E hiện chỉ kiểm bằng nháp nhà cung cấp (`phase43-integration`).
- Phiên hết hạn giữa lúc ghi: có test ở `zz-phase44-receipts` (Nhập), chưa có cho Xuất và Hủy.
- Tablet 768 px: có test riêng trong từng spec; chưa có một lượt duyệt chung cả bốn trang.
- Ma trận quyền: Tồn đầu chặn STAFF đã có test (4.4c); chưa có ma trận gộp ba vai trò × bốn phiếu (UI + API).
- CI: `.github/workflows/web.yml` chạy `Test-Web.ps1 -E2eOnly` nên tự gom spec mới, không cần sửa workflow. Claude **không xem được kết quả CI** (chưa có quyền GitHub trong phiên này).

## 3. Test tích hợp E2E (Backend và PostgreSQL thật; ước +7 test)
SKU mã `ZZ-`, tài khoản tạo riêng, không đổi OWNER khởi tạo; tên spec bắt đầu `zz-` (bài học W3). Lô hết hạn tạo theo cách của 4.4e (không phụ thuộc nửa đêm).
1. **Hành trình xuyên bốn phiếu**: Tồn đầu → Nhập (hai lô, hộp → ml, 18 chữ số) → Xuất FEFO → Hủy lô đã chọn → kiểm bằng **điều hướng trong ứng dụng, không tải lại trang**: Tồn kho, danh sách Lô, Sổ cái, Chứng từ (đủ 4 loại), Cảnh báo đều khớp số của Backend từng chữ số (chứng minh làm mới cache).
2. **Ma trận quyền** STAFF/MANAGER/OWNER × {Nhập, Tồn đầu, Xuất, Hủy}: menu, truy cập URL, và gọi thẳng API; STAFF chặn Tồn đầu (UI và 403), ba vai trò còn lại đúng quyền.
3. **Hết phiên giữa chừng** ở Xuất và Hủy: đăng nhập lại tại chỗ, nội dung còn, một phiếu.
4. **Đăng xuất khi có nháp và khi có lần gửi chưa rõ** ở Xuất và Hủy: hộp thoại cảnh báo đúng loại; "xóa nháp và đăng xuất" xóa sạch; tài khoản kế tiếp không thấy nháp của bốn loại.
5. **Ba lần gửi chưa rõ song song** (Nhập, Xuất, Hủy) độc lập: tải lại, gửi lại từng cái, mỗi cái đúng một phiếu, `requestId` không lẫn.
6. **Tài khoản bị khóa/đổi vai trò giữa lúc đang nhập phiếu**: ghi bị từ chối đúng, nháp giữ nguyên, không lọt sang tài khoản khác.
7. **Tablet 768 px**: bốn trang phiếu không tràn ngang, bấm được menu và nút chính (bấm menu ở màn rộng trước, bài học 4.4d).

## 4. Rà soát R (báo cáo, không tự sửa)
R1 mọi chỗ web đọc/ghi số lượng đều qua giải mã/serialize chính xác (không `Number()`/`parseFloat` trên trường số lượng hoặc ID) · R2 không có `localStorage`, không mật khẩu/token trong nháp · R3 mọi form khóa đúng khi `busy`/`unresolved`, không có đường gửi hai lần · R4 vai trò: ẩn/hiện ô đúng, không dựa vào ẩn để bảo mật · R5 nhãn truy cập (label, role, thông báo lỗi) và bàn phím trên bốn form · R6 mã chết/lặp giữa `issue-form` và `waste-form` (đã chấp nhận ở QĐ1 của 4.4e; chỉ ghi nhận) · R7 đối chiếu allowlist với đường gọi thực tế của web (không có đường thừa/thiếu) · R8 danh sách "còn mở" của 4.4 còn đúng.
Kết quả: bảng phát hiện trong `docs/64` (không có thì ghi "không phát hiện", kèm cách đã kiểm).

## 5. Unit (ước +4–6)
Hợp đồng nhẹ, không thay test cũ: bốn khóa nháp đều được `listDraftForms` thấy; menu có đúng bốn link phiếu theo vai trò (STAFF không có Tồn đầu); allowlist chứa đúng bốn cặp `POST /api/{receipts,openings,issues,wastes}` và `/preview` tương ứng; cấu hình form (khóa nháp, đường preview/ghi) của bốn form khớp bảng một nơi. Số thật chốt ở nghiệm thu.

## 6. Quyết định cần duyệt
| # | Câu hỏi | Mặc định đề xuất |
|---|---|---|
| QĐ1 | 4.4f không sửa mã sản phẩm trừ khi rà soát tìm ra lỗi; có lỗi thì báo cáo và chờ duyệt | **Duyệt** |
| QĐ2 | Một spec tích hợp 7 test như mục 3 | **Duyệt** |
| QĐ3 | Rà soát R1–R8 chỉ báo cáo; các việc còn mở (Backend từ chối `unitCost` STAFF, `stripPrices` chỉ ở hai trang, route chứng từ 16 chữ số, đảo tồn đầu nhầm) **chuyển sang 4.5 hoặc hạng mục riêng**, không làm trong 4.4f | **Duyệt** |
| QĐ4 | Điều kiện **đóng** Phase 4.4: `Test-Web` **và `Test-Full`** PASS cùng một commit triển khai, `commitDirty=False`, rồi commit nghiệm thu chỉ có tài liệu/baseline, **và** `CI`, `Web CI` xanh trên commit nghiệm thu (chủ dự án báo; Claude không tự xác nhận) | **Duyệt** |
| QĐ5 | Nếu `Test-Full` PASS nhưng CI chưa có kết quả: ghi "4.4 COMPLETED local; CI chờ", **không** ghi "COMPLETED hoàn toàn" | **Duyệt** |
| QĐ6 | Hồ sơ đóng viết thành `docs/65` (đóng 4.4 và bàn giao 4.5, theo khuôn `docs/53`) ở **commit nghiệm thu**, không ở commit triển khai | **Duyệt** |

## 7. File dự kiến (`admin-web/` trừ khi nói khác)
Mới: `e2e/zz-phase44-integration.spec.ts`, `tests/unit/phase44-contract.test.ts`, `docs/64`.
Sửa: `e2e/support/backend.ts` (chỉ thêm hàm, nếu cần), `docs/43`, `docs/54` (dòng trạng thái), `PROJECT_PROGRESS.md`. Ở commit nghiệm thu: `docs/36`, `ops/web-test-baseline.json`, `docs/65`.
Không đổi: Backend, `.github/workflows`, `ops/*.ps1`, dependency, allowlist, proxy, mọi form đã nghiệm thu.

## 8. Tiêu chí nghiệm thu (docs/54 mục 7)
- [ ] Hành trình bốn phiếu: mọi màn đọc khớp Backend sau khi ghi, không tải lại trang.
- [ ] Ma trận quyền 3 vai trò × 4 phiếu đúng ở UI và API.
- [ ] Phiên, đăng xuất, nháp song song: không mất, không lẫn, không ghi trùng.
- [ ] Tablet 768 px không tràn ngang.
- [ ] Test cũ giữ nguyên, FAIL 0, SKIP 0, không thấp hơn 610/146.
- [ ] `Test-Web.ps1` PASS và **`Test-Full.ps1` PASS** cùng commit triển khai, `commitDirty=False`, Backend 859.
- [ ] `CI`, `Web CI` xanh trên commit nghiệm thu (chủ dự án xác nhận).
- [ ] Chủ dự án xác nhận mới COMPLETED. Quy trình B + C + D; `phase44f.zip` ở bước triển khai.

## 9. Rủi ro
- Spec tích hợp không chạy được ở máy Claude (Backend thật không build được): **NOT RUN** khi bàn giao; 4.4d và 4.4e cho thấy lỗi spec chủ yếu nằm ở giả định về Backend, nên mỗi giả định mới sẽ được liệt kê trong hồ sơ bàn giao.
- `Test-Full` chạy cả Backend (859) nên lâu hơn; lỗi Backend không liên quan web nếu có phải báo riêng, không sửa trong 4.4f.
- Test 6 phụ thuộc cách Backend xử lý token của tài khoản bị khóa; nếu hành vi khác kỳ vọng sẽ báo Expected/Received, không nới assertion.


## 10. Kết quả triển khai (đợt 4.4f)

### 10.1. File mới (không sửa file nào đã nghiệm thu)
| File | Nội dung |
|---|---|
| `admin-web/tests/unit/phase44-contract.test.ts` | 10 unit: menu theo vai trò, mỗi trang có `page.tsx`, endpoint ghi/xem trước nằm trong allowlist, tập endpoint ghi đúng và không có DELETE/PUT/preview Tồn đầu, khóa nháp tách theo form và người dùng |
| `admin-web/e2e/zz-phase44-integration.spec.ts` | 7 E2E tích hợp (mục 3), dùng helper sẵn có của `e2e/support/backend.ts`; không đổi helper |
| `docs/64`, `docs/43`, `docs/54`, `PROJECT_PROGRESS.md` | Cập nhật trạng thái |

Không đổi Backend, migration V1–V4, API, proxy, allowlist, dependency, CI. Không xóa/skip/làm yếu test cũ.

### 10.2. Bằng chứng
| Hạng mục | Kết quả | Ghi chú |
|---|---|---|
| `tsc --noEmit`, `eslint src tests e2e` | PASS (máy Claude) | |
| `npm run build` | PASS (máy Claude) | |
| Vitest toàn bộ | PASS 620/620 (610 + 10) (máy Claude) | baseline chính thức vẫn 610 cho tới khi nghiệm thu |
| `zz-phase44-integration` 7 test | **NOT RUN** | cần Backend + PostgreSQL thật, chủ dự án chạy `Test-Web.ps1` |
| Test-Web toàn bộ (kỳ vọng 620 unit / 153 E2E) | **NOT RUN** | |
| Test-Full (Backend 859 + Web) | **NOT RUN** | |
| CI, Web CI | **NO RUN** (Claude không xem được) | chủ dự án báo kết quả |

Giả định trong E2E chưa kiểm với Backend thật (nếu fail, báo cáo là phát hiện, không nới assertion):
- Khóa tài khoản / hạ quyền giữa chừng làm lần ghi kế tiếp bị từ chối (test 6). Nếu Backend chỉ kiểm token mà không kiểm trạng thái tài khoản/vai trò hiện tại thì phiếu sẽ được ghi: đó là phát hiện bảo mật, cần báo cáo.
- Thứ tự FEFO theo hạn dùng sớm nhất (test 1, 5).
- `GET /api/documents?skuId=` và `GET /api/skus/{id}` trả `type`/`category` dạng chữ như trang web đang dùng.

### 10.3. Rà soát R1–R8
| Mục | Kết quả | Mức | Đề xuất |
|---|---|---|---|
| R1 chính xác số/ID | Không có `Number()`/`parseFloat` trên số lượng hoặc ID ngoài thư viện exact; ID tuyến được chặn bởi `^[1-9]\d{0,14}$`. Hạn chế đã biết: chứng từ có ID 16+ chữ số không mở được trang chi tiết | Thấp (đã biết) | Hoãn 4.5/đợt riêng |
| R2 lưu trữ | Chỉ `sessionStorage`; khóa nháp từ chối trường giống bí mật; không `localStorage` | Không | — |
| R3 khóa gửi trùng | Cả 4 form khóa khi `busy`/`unresolved`/`done`; đã có test bấm đúp mỗi form | Không | — |
| R4 | Xem S1 | Trung bình | Xem dưới |
| R5 truy cập | Nhãn/role dùng ổn định, chưa kiểm sâu bằng công cụ a11y | Thông tin | Rà bằng công cụ ở 4.5 nếu cần |
| R6 trùng mã | `issue-form.tsx` và `waste-form.tsx` lặp SentSummary/setLines/onKeyDown/chữ ký xem trước (đã chấp nhận ở QĐ1 4.4e) | Thấp | Gộp ở đợt dọn dẹp riêng |
| R7 allowlist | Mọi `/api` web gọi đều có trong allowlist; `invalidateQueries` thừa trong waste-form vô hại | Không | — |
| R8 mục mở | Xem mục 10.4 | — | — |

Nhỏ: `stripPrices` xóa `occurredAt` của nháp Nhập/Tồn đầu khi hạ quyền, còn nháp Hủy giữ `occurredAt` (quyết định 4.4e). Chỉ ghi nhận.

### 10.4. Vấn đề bảo mật còn tồn tại (chưa xử lý; **chặn triển khai production**)
| ID | Vấn đề | Mức | Hướng xử lý (cần duyệt riêng) |
|---|---|---|---|
| S1 | STAFF gửi được `unitCost` qua API khi tạo lô mới; Backend chỉ từ chối khi dùng lại lô có sẵn. Web chỉ ẩn ô giá. Ảnh hưởng toàn vẹn dữ liệu giá vốn, không lộ dữ liệu | Trung bình | Backend từ chối `unitCost` của STAFF ở mọi trường hợp (+ test Backend) |
| S2 | `stripPrices` chỉ chạy ở trang Nhập kho/Tồn đầu, chưa phủ toàn ứng dụng (nháp/giá còn trong bộ nhớ khi đổi vai trò ở trang khác) | Thấp–trung bình | Chuyển vào `session-provider` khi `me` đổi vai trò (+ unit test) |

Mục mở khác (hoãn): đảo Tồn đầu nhập nhầm (4.5); route chứng từ ID 16 chữ số; gộp mã lặp issue/waste.

### 10.5. Kế hoạch nghiệm thu (QĐ4–QĐ5)
1. Chủ dự án giải nén `phase44f.zip`, chạy `npm ci`, `tsc`, `eslint`, `vitest`, `Test-Web.ps1 -Spec zz-phase44-integration`.
2. Commit mã (commit sạch), chạy `Test-Web.ps1` toàn bộ và `Test-Full.ps1` trên **cùng commit**.
3. Gửi kết quả; Claude làm gói `phase44f-accept.zip` chỉ gồm docs/65 + baseline + PROGRESS. Không có CI xanh thì ghi "4.4 COMPLETED local; CI chờ".

### 10.6. Lần chạy `-Spec` đầu (RunId `20261218-213243-7a2a`, PARTIAL, không dùng nghiệm thu)
5/7 PASS, 2 FAIL, cả hai là **lỗi của spec**, không phải lỗi ứng dụng:
1. Hành trình: tôi kiểm tồn bằng regex trên chữ nối của cả dòng (`...ml30030000400...`) nên không khớp dù ô "300" đã đúng ngay sau Tồn đầu. Sửa: kiểm ô `300`/`500`/`350`/`300` của dòng SKU, không nới giá trị.
2. Ma trận vai trò: `openingStatusAs` gửi Tồn đầu không mã lô/hạn dùng cho SKU có theo dõi hạn dùng nên Backend trả 422 (không phải 201). Sửa: dùng SKU không theo dõi hạn dùng; vẫn kiểm MANAGER 201 và STAFF 403.
Giả định khóa tài khoản/đổi quyền (test 6) được Backend xác nhận: PASS.

### 10.7. Kết quả cuối
Commit `f5a8c3f`, `commitDirty = False`: Test-Web 789/789 (`20261218-214208-3573`), Test-Full PASS (`full-20261218-214709`, Backend 859/859). Baseline 620 / 153. CI #62 và Web CI #34 xanh trên `f624d29`. Chủ dự án xác nhận nghiệm thu 18/12/2026 22:15. Chi tiết `docs/65`.
