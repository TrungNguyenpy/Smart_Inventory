# Dot 3.3.1: Inventory Foundation & Inbound

Trang thai: COMPLETED (chu du an nghiem thu 09/12/2026). Chu du an bao 09/12/2026: Test-All.ps1 337/337 PASS tren Windows (Gradle 224, Receipts 12/12), ma thoat 0.

## 1. Noi dung
API moi (xem `docs/04` muc 17): `POST /api/receipts/preview`, `POST /api/receipts`, `POST /api/openings` (OWNER, MANAGER), `GET /api/documents/{id}`.
Khong V4; V1/V2/V3 khong doi; khong tac dong smartinv_dev, `.env.local`, tai khoan that.

## 2. Tich hop (chi giai nen de len repo)
```powershell
cd D:\University\Project\Smart_Inventory
git status                                   # sach truoc khi giai nen
Expand-Archive -Force .\phase03_batch331.zip -DestinationPath .
git status                                   # chi cac file trong danh sach ben duoi
```
File sua (them thuan): `ApiException.kt` (them `extras`), `ApiExceptionHandler.kt`, `SqlErrorMapper.kt` (22003), `SecurityConfig.kt` (`/api/openings/**`), `SqlErrorMapperTest.kt` (+1 test), `ops/Test-All.ps1` (`MinUnitTests` 150 -> 224), `ops/tests/Unit.Tests.ps1` (10 lop test bat buoc moi), `PROJECT_PROGRESS.md`, `docs/04_backend_technical_decisions.md` (muc 17).
File moi: 13 file `backend/src/main/kotlin/com/smartinventory/inventory/*.kt`, 11 file `backend/src/test/kotlin/com/smartinventory/inventory/*.kt`, `ops/tests/Receipts.Tests.ps1`, file nay.

## 3. Lenh nghiem thu (mot lenh)
```powershell
.\ops\Test-All.ps1
```
Ket qua: Gradle 224 test, E2E them 12 ca (suite `Receipts`, thu tu 80, truoc `LastOwner`), tong 337 (250 cu + 74 + 12 + cac ca tinh cua Unit suite).
Chay rieng khi can: `.\ops\Test-All.ps1 -Suite Receipts` (can build truoc, khong `-SkipBuild` neu nguon doi).

## 4. Test moi
Gradle 74 = 36 unit thuan (QuantityMath 5, InboundRequestParser 8, PayloadCanonicalizer 7, LotPolicy 5, QuantityRules 6, DeadlockRetry 5) + 37 IT (InboundApiIT 17, InboundIdempotencyIT 8, InboundGuardsIT 8, InboundConcurrencyIT 4; moi lop mot database rieng) + 1 (`SqlErrorMapperTest` 22003).
Phu cac yeu cau: FEFO lui ngay duoc lam ro cho 3.3.2 (chua co code xuat); nhieu dong cung SKU khong phan bo doi; requestId trung voi actor/loai phieu/occurredAt khac; khong lo `unitCost` cho STAFF (ghi, GET, preview, thao tac do gia, bi ha vai tro khi cho khoa); deadlock retry chay lai ca transaction (`DeadlockRetryTest`, dem begin/commit/rollback); doc lai quyen sau khi cho khoa (giu khoa tu van tren ket noi rieng); rollback khi audit loi.
E2E (`Receipts.Tests.ps1`) 12 ca: nhap + quy doi, replay, xung dot idempotency, nhieu dong cung SKU, so le, het han/khoa/thieu han, lo bat bien, an gia STAFF, preview va xac nhan so luong lon, OPENING theo vai tro, 8 yeu cau dong thoi, GET phieu.

## 5. Checklist nghiem thu
- [x] `.\ops\Test-All.ps1` ma thoat 0, 0 fail, 0 skipped, tong test >= du kien.
- [x] `git status`: chi co file trong danh sach; hash V1/V2/V3 khop.
- [x] Thu tay (tuy chon): nhap 12 thung -> 144.000 ml; gui lai cung requestId -> 200 + `Idempotent-Replayed`; STAFF khong thay `unitCost`.
- [x] Xac nhan 3 muc cho duyet o `docs/04` muc 17 (D7, STAFF + unitCost tren lo co san, FEFO lui ngay cua 3.3.2).
- [x] Chi sau do moi doi trang thai 3.3.1 thanh COMPLETED.

## 6. Ket qua that va cac sua trong luc chay
Test-All.ps1 (Windows, Docker): 337 PASS, 0 FAIL, 0 SKIP. File them so voi ban giao dau: `ops/../build.gradle.kts` (`springBoot.mainClass`), `support/AppTestSupport.kt` (gioi han pool Hikari trong test).
Sua trong luc chay that: (1) `InboundApiIT` preview thieu `expiryDate` (loi test); (2) 21 IT cu do het ket noi PostgreSQL vi moi ApplicationContext giu pool 10, da gioi han pool test toi da 8; (3) `bootJar` bao khong tim thay lop main (chap chap, nguyen nhan goc chua ro), da chi dinh `springBoot.mainClass` tuong minh; (4) E2E: STAFF vao `/api/openings` tra `FORBIDDEN` (SecurityConfig), da sua ky vong.
Trong moi truong giao ma (Linux) truoc do chi chay duoc 36 unit thuan (compiler 2.0.21 + stub) va chuoi SQL tren PG16; phan con lai duoc kiem chung boi lan chay tren Windows cua chu du an.

## 7. Quyet dinh da chot va dieu kien truoc 3.3.2
D7 (OPENING MANAGER tro len, khong gioi han so lan theo SKU ngoai BA/DB); STAFF gui `unitCost` tren lo co san -> 422 `UNIT_COST_NOT_ALLOWED`; FEFO lui ngay: loai lo co bien dong dau tien sau `occurredAt`, xet han theo Asia/Ho_Chi_Minh.
Dieu kien truoc 3.3.2: lam ro nguy co xuat vuot luong ton tai thoi diem nghiep vu khi phan bo theo ton hien tai (lo duoc dung lai co the nhan them hang sau `occurredAt`).
Chenh lech test: du kien 336, thuc te 337. Test moi dung 86 (Gradle +74, Receipts +12); chenh 1 nam o nen 250 cua 3.2.4 (cac dong khong phai Gradle hien la 95, ghi chu 3.2.4 ghi 94), chua doi chieu voi bao cao 3.2.4 goc.
Nguyen nhan loi `bootJar` chua xac dinh; da ne bang `springBoot.mainClass`.
