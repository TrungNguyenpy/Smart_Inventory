# Smart Inventory — 40. Đợt 4.2c: Cảnh báo và Tổng quan

Trạng thái: **COMPLETED** (chủ dự án nghiệm thu 15/12/2026). Commit `323215e`; `Test-Full.ps1` PASS (`ops\reports\full-20261215-164036`): Backend 859/859, Admin Web 232/232 (Web unit 173 mục = 172 test + `npm test`; E2E 47 mục = 44 test + 3 hạ tầng); `CI` #42 và `Web CI` #14 xanh. Mục 4-6 là ghi chép lúc bàn giao. Gốc: `285e648` (HEAD của `main` lúc bắt đầu, đã đối chiếu với `origin/main`). Kế hoạch đã duyệt: `docs/39` (Q1-Q7 theo đề xuất).

## 1. Yêu cầu bổ sung của chủ dự án (15/12/2026) và cách đáp ứng
| Yêu cầu | Cách làm |
|---|---|
| Thống nhất commit gốc (tin nhắn ghi `285e648`, `docs/39` ghi `aac9965`) | HEAD `main` = `285e648` ("docs: accept 4.2b"). `aac9965` là commit code 4.2b trước đó. `docs/39` đã sửa |
| Đồng bộ trạng thái 4.2c ở hai bảng tiến độ | `PROJECT_PROGRESS.md`: dòng tổng thể (giai đoạn 04) và bảng chi tiết, cả hai ghi "đã triển khai, chờ nghiệm thu" |
| Baseline Web hiện hành | Đối chiếu repository: 152 unit, 36 E2E (`ops/web-test-baseline.json` trước đợt này). Đợt này nâng lên 172 và 44 |
| Truy vấn đếm tải độc lập, cache, chống trùng | `useQueries`: mỗi loại một query, key `["inventory","alerts","count",loại]`; TanStack Query gộp request trùng và cache |
| Không polling, không tự làm mới khi focus hoặc reconnect | Mọi query cảnh báo đặt `refetchOnWindowFocus`, `refetchOnReconnect`, `refetchInterval` = tắt. Có unit test và E2E kiểm |
| Lỗi một loại không ảnh hưởng loại khác; phân biệt tải, lỗi, 0 | Mỗi dòng có trạng thái riêng: khung tải (`Đang tải …`), "Không tải được" kèm nút "Thử lại <loại>", hoặc số (0 hiện là "0") |
| Không đổi BFF, timeout | Không sửa proxy. `GET /api/alerts` đã có trong allowlist |
| Bảng gọn, đúng đơn vị SKU hoặc lô, không cộng tổng | Bảng "Số cảnh báo theo loại"; có test khẳng định không có dòng tổng |
| Đổi tên cột | "SL có nguy cơ hết hạn" (thay "Có thể hủy"), chỉ có số ở loại `EXPIRY_RISK` |
| STAFF không thấy và không gọi REORDER, kể cả URL trực tiếp | Tổng quan không tạo query REORDER; `/alerts?type=REORDER` hiện thông báo và tắt query (`enabled: false`); lựa chọn REORDER không có trong bộ lọc. E2E ghi lại mọi request `/api/alerts` của STAFF và khẳng định không có `REORDER` |
| Bộ lọc và trang trên URL | `type`, `category`, `skuId`, `page` |
| Không làm chức năng ghi, không làm trang Gợi ý nhập | Đúng. Chỉ nút "Làm mới" và phân trang |

## 2. Đã làm
- `/alerts`: bảng cảnh báo; lọc loại (một giá trị), nhóm hàng (đúng tên), chip SKU; mô tả ngắn cho từng loại khi lọc; Enter hoặc bấm dòng mở chi tiết SKU.
- Tổng quan (`/`): bảng 6 loại (5 với STAFF) kèm đơn vị (SKU hoặc lô), ý nghĩa, giờ tải gần nhất, nút Làm mới.
- Menu "Cảnh báo" được bật; chi tiết SKU có liên kết "Cảnh báo của SKU này".
- Số lượng theo đơn vị gốc; số đếm là `totalItems` do Backend trả (gọi `type=X&size=1`), không đếm ở trình duyệt.
- Không sửa Backend, database, migration, API contract, proxy, dependency, workflow.

## 3. File
| Loại | File |
|---|---|
| Mới | `admin-web/src/lib/alerts.ts`; `src/components/alerts/alert-list.tsx`; `src/app/(app)/alerts/page.tsx`; `tests/unit/alerts.test.tsx` (20 test); `e2e/alerts.spec.ts` (8 test); `docs/39`, `docs/40` |
| Sửa | `src/components/shell/{overview.tsx,nav.ts}`; `src/components/inventory/{parts,sku-detail}.tsx` (thêm `Chip` dùng chung, liên kết); `src/components/documents/document-list.tsx` (dùng `Chip` chung); `tests/unit/shell.test.tsx`; `e2e/support/{backend,ui}.ts`; `e2e/{documents,inventory}.spec.ts`; `ops/web-test-baseline.json` (chỉ tăng số: 152→172, 36→44); `PROJECT_PROGRESS.md`; `docs/30`, `docs/36` |

Ba test cũ được chỉnh vì hành vi đổi, không bị nới: `shell.test.tsx` (menu nay có "Cảnh báo"; mục mờ dùng ví dụ đợt 4.3 thay vì 4.2); hai test STAFF "không response nào chứa giá nhập" (`documents.spec`, `inventory.spec`) nay chờ Tổng quan tải xong (`overviewLoaded`) trước khi gắn bộ nghe response, vì Tổng quan giờ có request riêng và bị hủy khi chuyển trang làm `response.json()` lỗi. Các assertion về giá nhập giữ nguyên.

## 4. Áp dụng (PowerShell)
Dừng `npm run dev`. Đặt ZIP ở thư mục dự án:

```powershell
cd D:\University\Project\Smart_Inventory
git log -1 --oneline        # mong doi 285e648
git status --short          # nen sach
tar -xf .\smart-inventory-4.2c.zip
git diff 285e648 -- ops     # chi hai so tang: 152->172, 36->44
git status --short
```

Không có dependency hay migration mới.

## 5. Nghiệm thu
Theo yêu cầu của chủ dự án, nghiệm thu bằng `Test-Full.ps1` một lần (đợt cuối 4.2). Cần Docker Desktop, Java 21, Node.js 24.24.0.

```powershell
git add -A -- admin-web ops docs PROJECT_PROGRESS.md
git commit -m "feat(admin-web): 4.2c read-only alerts and overview"
git rev-parse --short HEAD
powershell -ExecutionPolicy Bypass -File .\ops\Test-Full.ps1
```

Mong đợi (chưa chạy): Backend 859/859 như cũ; Admin Web gồm 172 unit và 44 E2E. PASS thì `git push`, rồi xem `CI` và `Web CI` trên đúng commit đó. Không cần chạy riêng `Test-Web.ps1`, `npm test` hay Playwright vì `Test-Full.ps1` đã gồm các bước này.

Khi xem tay (tùy chọn): trong `smartinv_dev`, dữ liệu mẫu của `tao-du-lieu-mau.ps1` đã có hết hàng, dưới tối thiểu, cận hạn. Hai loại cần mức tiêu thụ (`EXPIRY_RISK`, `REORDER`) chỉ xuất hiện khi SKU có `manualDailyUsage` và `leadTimeDays`.

## 6. Kết quả ở môi trường của trợ lý (Linux, Node 24.24.0)
| Bước | Kết quả |
|---|---|
| `npm run lint` (không cảnh báo), `tsc --noEmit`, `npm run build` | PASS |
| Unit test | 172 test, PASS 172 (152 cũ + 20 mới) |
| E2E `alerts` (8), `documents` (11), `inventory` (6), `roles` (4) với **Backend giả lập**, theo đúng thứ tự chạy thật | 29 PASS. Chỉ chứng minh giao diện, selector và luồng test |
| E2E `auth`, `session`, `security` | NOT RUN (Backend giả lập không có khóa đăng nhập, đổi mật khẩu, 403 nên không có ý nghĩa) |
| 44 E2E với Backend thật, `Test-Full.ps1`, Windows PowerShell, GitHub Actions | NOT RUN |

Dữ liệu và kỳ vọng dễ lệch nhất với Backend thật là `seedAlerts` cho `EXPIRY_RISK` và `REORDER`: mới chỉ đối chiếu bằng cách đọc `ReplenishmentEngine.kt` và `AlertService.kt`. Cơ sở: SKU có `manualDailyUsage = 1.000/ngày`, chưa có đủ 7 ngày lịch sử nên engine dùng mức tiêu thụ tay; lô 100.000 hạn sau 30 ngày chỉ dùng được ~31.000 nên phần còn lại là nguy cơ; SKU tồn 2.000, giao hàng 3 ngày, an toàn mặc định 2 ngày có điểm đặt hàng 5.000 nên cần đặt. Nếu Backend thật cho kết quả khác, test sẽ FAIL ở hai loại này; khi đó cần báo cáo để xem lại dữ liệu mẫu, không nới assertion.

## 7. Giới hạn
- **`EXPIRED` không có E2E với Backend thật**: API không nhận lô đã quá hạn, và Backend dùng đồng hồ hệ thống (`Clock.systemUTC()`), E2E không đổi được ngày mà không sửa Backend (ngoài phạm vi). Loại này được kiểm bằng unit test (nhãn, "Quá n ngày", đơn vị, SKU ngừng dùng) và E2E chỉ kiểm danh sách mở được và đếm khớp Backend.
- `EXPIRY_RISK` và `REORDER` chạy engine nên chậm hơn bốn loại SQL; Tổng quan tải từng ô độc lập nên không chặn nhau.
- Thứ tự thực hiện test: `alerts.spec` chạy trước và tạo thêm vài lô có hạn. Test lô toàn kho của `inventory.spec` đọc trang đầu (20 dòng) theo FEFO; nếu về sau số lô hạn gần tăng nhiều thì test này có thể lệch. Hiện chưa xảy ra (đã chạy đúng thứ tự với Backend giả lập).
- Cột "Còn lại" và "SL của lô" để "—" với cảnh báo theo SKU (hết hàng, dưới tối thiểu, cần đặt hàng).
- Không có realtime: dùng nút Làm mới. Làm mới tải lại mọi dữ liệu tra cứu đang hiện.

## 8. Tiêu chí nghiệm thu
- [ ] `Test-Full.ps1` PASS; `CI`, `Web CI` xanh trên cùng commit.
- [ ] Số trên Tổng quan khớp tổng số dòng trong danh sách lọc cùng loại; bấm dòng mở đúng danh sách.
- [ ] Lọc, trang, tải lại và Back giữ đúng trạng thái.
- [ ] Hết hàng, dưới tối thiểu, cận hạn đúng với dữ liệu thật; `EXPIRY_RISK`, `REORDER` đúng khi SKU có mức tiêu thụ.
- [ ] STAFF không thấy Cần đặt hàng trên Tổng quan, bộ lọc, URL trực tiếp.
- [ ] Một loại lỗi không làm hỏng loại khác; không tự tải lại khi quay lại tab.
- [ ] Không có nút ghi dữ liệu nào.

Commit message đề xuất: `feat(admin-web): 4.2c read-only alerts and overview`
