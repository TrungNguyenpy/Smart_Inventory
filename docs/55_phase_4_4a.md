# Phase 4.4a: Số chính xác và O4 (bàn giao)

Ngày 17/12/2026. Trạng thái: **COMPLETED local** (chủ dự án xác nhận 17/12/2026, mục 6). Kế hoạch: `docs/54`. Nền: `main` tại `85fa300`.

## 1. Đã làm
- Màn 4.2 (tồn, chi tiết SKU, lô, sổ cái, chứng từ, cảnh báo) đọc số lượng và giá đúng từng chữ số; dấu biến động xét trên chuỗi.
- ID (`id`, `*Id`, `*Ids`) vượt 9007199254740991 bị chặn bằng lỗi `UNSAFE_ID`, kiểm trên chữ JSON gốc.
- Nền cho 4.4b: `stringifyExact` (ghi số nguyên văn), `sendExact` (POST giữ chính xác cả chiều lỗi), ô số `form/quantity.ts`. **Chưa form nào dùng.**
- Không đổi: Backend, migration, API, proxy, allowlist, dependency, workflow, `apiFetch`, baseline, test cũ.

## 2. File thay đổi
Mới:
- `admin-web/src/lib/exact-decode.ts`, `admin-web/src/lib/form/quantity.ts`
- `admin-web/tests/unit/{exact-decode,exact-fetch,quantity-input}.test.ts`
- `admin-web/e2e/zz-phase44-precision.spec.ts`
- `docs/54_phase_4_4_plan.md`, `docs/55_phase_4_4a.md`

Sửa (đúng mục 8.2 của `docs/54`):
- `admin-web/src/lib/{exact-json,raw-fetch,inventory,documents,alerts}.ts`
- `admin-web/src/components/inventory/{stock-list,lot-list,movement-list,sku-detail}.tsx`
- `admin-web/src/components/documents/{document-detail,document-tables}.tsx`, `admin-web/src/components/alerts/alert-list.tsx`
- `admin-web/e2e/support/backend.ts` (chỉ thêm `createSkuRaw`)
- `PROJECT_PROGRESS.md`

## 3. Kết quả lúc bàn giao, tại môi trường của Claude (Ubuntu, Node 24.24.0)

Là trạng thái trước nghiệm thu; bằng chứng chính thức ở mục 6.

| Hạng mục | Kết quả |
|---|---|
| `npm run lint` | PASS |
| `npm run typecheck` | PASS |
| `npm test` | PASS 505/505 (445 cũ + 60 mới) |
| `npm run build` | PASS |
| Spec E2E mới trên **Backend giả lập** (Chrome) | 4/4, chỉ chứng minh lớp web và cơ chế của spec |
| E2E với Backend thật (104) | **NOT RUN**: không build được Backend (mạng chặn Maven Central, Gradle Plugin Portal) |
| Round-trip 18 chữ số với Backend và PostgreSQL thật (Q1) | **NOT RUN** |
| `Test-Web.ps1`, `Test-Full.ps1`, CI, Web CI | **NOT RUN** |
| Kiểm tra thủ công trên Windows | **NOT RUN** |

## 4. Tích hợp và nghiệm thu (PowerShell)

```powershell
cd D:\University\Project\Smart_Inventory
git status --short          # phải sạch trước khi giải nén
git log --oneline -1        # mong đợi 85fa300
Expand-Archive -Path "$env:USERPROFILE\Downloads\phase44a.zip" -DestinationPath D:\University\Project\Smart_Inventory -Force
git status --short          # chỉ có các file ở mục 2
git add -A
git commit -m "4.4a: so chinh xac va chan ID 64 bit (O4), cho nghiem thu"
git status --short          # phải trống
powershell -ExecutionPolicy Bypass -File .\ops\Test-Web.ps1
```

Đạt khi: unit 505, E2E 104, FAIL 0, SKIP 0, exit 0, báo cáo trong `ops\reports\` ghi đúng commit và `commitDirty = False`. **Chưa push** trước khi nghiệm thu.

Kiểm tra tay (tùy chọn): mở Tồn kho, một SKU (Lô, Sổ cái), một chứng từ, Cảnh báo; số hiển thị phải như trước.

Sau khi bạn xác nhận: commit riêng gồm tài liệu và `ops/web-test-baseline.json` (505/104), kiểm `git diff --name-only <commit triển khai> HEAD`, rồi push một lần.

## 5. Giới hạn và phát hiện chưa xử lý
1. **ID chưa được chặn ngoài phạm vi 8.2:** `document-list.tsx` và mọi đọc/ghi qua `apiFetch` của 4.1, 4.3 (SKU, nhà cung cấp, người dùng), kể cả ID trả về sau khi ghi. Đề xuất (cần duyệt): thêm chốt kiểm ID trong `src/lib/api.ts`, làm cùng 4.4b. Cho đến lúc đó, yêu cầu Q2 **chưa phủ toàn ứng dụng**.
2. Danh sách `/skus` vẫn đọc `minStock` qua `apiFetch`; giá trị quá lớn hiện "Quá lớn" như đã nghiệm thu ở 4.3b.
3. **Khác kế hoạch:** số lượng là `number` khi giữ đúng từng chữ số, ngược lại là chuỗi (kế hoạch ghi "luôn chuỗi"). Lý do: một test cũ ở `inventory.test.tsx` kỳ vọng `number`. Không mất chính xác; không được tính toán trên các giá trị này.
4. Giá trị lớn mới được thử với tồn, lô, sổ cái, chứng từ và `minStock` của cảnh báo. Backend có tính đúng gợi ý nhập với số cực lớn hay không nằm ngoài phạm vi, chưa kiểm.
5. E2E "ID vượt ngưỡng" sửa phản hồi ngay tại trình duyệt, vì Backend không sinh được ID lớn như vậy.

## 6. Bằng chứng nghiệm thu chính thức (chủ dự án cung cấp, 17/12/2026)

| Mục | Kết quả |
|---|---|
| Commit triển khai | `161b481`, working tree sạch, `commitDirty = False` |
| RunId | `20261217-152624-117a` |
| Báo cáo | `ops/reports/20261217-152624-117a/test-report.json` |
| `Test-Web` | **625/625 PASS**, FAIL 0, SKIP 0, mã thoát 0 |
| Web-Env / Web-Static | 4/4, 4/4 |
| Web-Unit | 506/506 mục (505 test case) |
| Web-Baseline | 2/2 |
| Web-E2E | 107/107 mục (104 test case, Backend thật) |
| Cleanup | 2/2 |
| `Test-Full` | Không chạy ở đợt này |
| `CI`, `Web CI` | **NO RUN** cho `161b481`: chưa push lúc lập hồ sơ. Đợt nhỏ không chờ CI (cải tiến C) |

Báo cáo `20261217-151937-aede` cũng PASS 625/625 nhưng `commitDirty = True`: chỉ lưu làm lịch sử, không phải bằng chứng nghiệm thu.

E2E `zz-phase44-precision` chạy trong lượt trên đã gửi số lượng 18 chữ số qua proxy tới Backend và PostgreSQL thật rồi đọc lại đúng, cho API `receipts`.

## 7. Quyết định sau nghiệm thu (cho 4.4b)
- Thêm chốt kiểm ID không an toàn trong `apiFetch`, làm trước form ghi kho.
- Bắt buộc kiểm chứng round-trip số lượng 18 chữ số với Backend và PostgreSQL thật.
- Giữ hành vi `minStock` tại `/skus` đã nghiệm thu.
- Dữ liệu đọc được phép là `number | string` nếu bảo toàn chính xác; form ghi kho dùng chuỗi chính xác xuyên suốt.
- Không tính nghiệp vụ bằng `Number` khi có nguy cơ mất chính xác.
- **Q1 và Q2 chưa được coi là xử lý toàn diện:** Q1 mới chứng minh ở `receipts`; Q2 còn thiếu các đường đi qua `apiFetch` và `document-list.tsx`.
