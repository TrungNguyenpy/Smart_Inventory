# Dot 3.3.3a: WASTE (huy hang)

Trang thai: COMPLETED (chu du an nghiem thu 11/12/2026, Test-All 489/489 PASS). 3.3.3b va 3.3.3c chua bat dau.

## 1. Noi dung
API moi (xem `docs/04` muc 19, co bang API chinh thuc): `POST /api/wastes/preview`, `POST /api/wastes` (moi vai tro).
- Moi dong chi dinh dich danh lo (`lotId`); bat buoc `reason` 3-200 ky tu (luu o `documents.reason`).
- STAFF duoc chi dinh lo; KHONG ap dung quyen hay ly do FEFO override cua ISSUE; gui `fefoOverrideReason` -> 422; khong ghi audit `FEFO_OVERRIDE`.
- Lo het han va SKU bi vo hieu van huy duoc. Ton lich su theo lo (nhu xuat kho): `INSUFFICIENT_STOCK` / `INSUFFICIENT_STOCK_AT_TIME`; nhieu dong cung lo dung chung ton.
- Huy khong tinh vao tieu thu d (`v_daily_consumption` chi lay ISSUE).
- Thay doi pham vi: endpoint huy phieu DRAFT chuyen sang 3.4 (chua co nghiep vu luu nhap).
Khong V4; V1/V2/V3 khong doi; hanh vi RECEIPT, OPENING, ISSUE khong doi; khong tac dong smartinv_dev, `.env.local`, tai khoan that.

## 2. Tich hop (chi giai nen de len repo)
```powershell
cd D:\University\Project\Smart_Inventory
git status                                   # sach truoc khi giai nen
Expand-Archive -Force .\phase03_batch333a.zip -DestinationPath .
git status                                   # chi cac file trong danh sach ben duoi
```
File sua (6): `backend/src/main/kotlin/com/smartinventory/inventory/OutboundSupport.kt` (them tham so `allowExpiredLots`, mac dinh `false`: ISSUE giu nguyen), `backend/src/main/kotlin/com/smartinventory/inventory/IssueRequestParser.kt` (hai ham `parseRequestId`, `parseOccurredAt` tu `private` sang `internal`, khong doi hanh vi), `ops/Test-All.ps1` (`MinUnitTests` 301 -> 354), `ops/tests/Unit.Tests.ps1` (7 lop test bat buoc moi), `PROJECT_PROGRESS.md`, `docs/04_backend_technical_decisions.md` (muc 19).
File moi (main, 4): `WasteModel.kt`, `WastePayload.kt`, `WasteService.kt`, `WasteController.kt`.
File moi (test, 8): `WasteRequestParserTest`, `WastePayloadTest`, `WasteAllocationTest`, `WasteApiIT`, `WasteIdempotencyIT`, `WasteGuardsIT`, `WasteConcurrencyIT`, `WasteTestKit`.
File moi (khac): `ops/tests/Wastes.Tests.ps1`, file nay.
Khong gui kem `application.yml`: giu ban hien tai tren `main`.

## 3. Lenh nghiem thu (mot lenh)
```powershell
.\ops\Test-All.ps1
```
Du kien: Gradle 354 test (301 + 53), suite Unit 360 (307 + 53), E2E them 11 ca (suite `Wastes`, thu tu 83, sau `Issues`, truoc `LastOwner`), tong 489 = 425 da nghiem thu + 53 + 11. So that: xem muc 5.
Chay rieng: `.\ops\Test-All.ps1 -Suite Wastes` (can build truoc).
Luu y: them 4 lop IT (moi lop mot Spring context) nen thoi gian chay dai hon; neu cham gioi han `-TotalTimeoutMinutes` (mac dinh 45), bao lai de chinh.

## 4. Test moi
Gradle 53 = 18 unit thuan (WasteRequestParser 8, WastePayload 5, WasteAllocation 5) + 35 IT (WasteApiIT 18, WasteIdempotencyIT 7, WasteGuardsIT 5, WasteConcurrencyIT 5; moi lop mot database rieng).
Phu cac yeu cau: STAFF chi dinh lo bat ky, khong audit FEFO_OVERRIDE; giu don vi da nhap; lo het han huy duoc (xuat thi LOT_EXPIRED); SKU khong theo doi han; validation theo tung truong (thieu ly do, thieu lo, `fefoOverrideReason`, lo SKU khac, lo khong ton tai, so le); thieu ton hien tai; ton hien tai du nhung ton lich su khong du; lo het han van bi chan boi ton lich su; nhieu dong cung lo (khong an trung, mot bien dong khi ghi); mot dong thieu tu choi ca phieu; SKU vo hieu; khong tinh vao tieu thu; STAFF huy lui bi tu choi; preview (lo het han, an gia nhap, tham khao); ISSUE khong doi hanh vi; idempotency (replay khong ghi them, doi lo/ly do/so luong/thoi gian/thu tu dong/actor -> 409, requestId dung cheo ISSUE va WASTE -> 409, 8 yeu cau cung requestId -> 1 phieu); an gia nhap voi STAFF; doc lai quyen sau khi cho khoa; khong token -> 401; dong thoi (cung lo, cung luc xuat, thu tu SKU nguoc, cung luc nhap, huy lui tranh chap).
E2E (`Wastes.Tests.ps1`) 11 ca: STAFF chi dinh lo + audit, lo het han, validation, thieu ton, ton lich su (+ STAFF huy lui 403), nhieu dong cung lo, khong tinh tieu thu, replay/conflict (ca ISSUE), preview + 401, an gia nhap, 8 yeu cau dong thoi.

## 5. Ket qua nghiem thu (thuc te, Windows, 11/12/2026)
DA CHAY boi chu du an: `.\ops\Test-All.ps1` 489/489 PASS, 0 FAIL, 0 SKIP, ma thoat 0. Gradle 354 test; Unit 360/360; `Wastes` E2E 11/11; `Issues` 11/11; 425 test cu van PASS; Migration va Cleanup PASS (hash V1/V2/V3 khop).
Truoc do tro ly (Linux) chi chay duoc 18 unit thuan moi va kiem tra kieu voi stub; phan con lai do chu du an chay.
Luu y: mot lan chay truoc dung o Preflight vi Docker Desktop chua bat (khong phai loi ma nguon).
Gioi han con lai: kiem tra ton tai thoi diem nghiep vu chi o Backend (xem `docs/04` muc 18 va 19).

## 6. Checklist nghiem thu
- [x] `.\ops\Test-All.ps1` ma thoat 0, 0 fail, 0 skipped; Gradle >= 354.
- [x] `git status`: chi co file trong danh sach; hash V1/V2/V3 khop; khong co V4; `application.yml` khong bi sua.
- [x] 425 test cu van PASS (khong sua test cu).
- [ ] Thu tay (tuy chon): nhap 2 lo, STAFF huy 30 o lo thu hai kem ly do -> 201, `reason` luu, khong co dong `FEFO_OVERRIDE` trong `audit_log`; huy lo het han -> 201; thieu ly do -> 422 `reason`; gui lai cung requestId -> 200 + `Idempotent-Replayed`.
- [x] Xac nhan gioi han: kiem tra ton tai thoi diem nghiep vu chi o Backend (xem `docs/04` muc 18 va 19).
- [x] 3.3.3a COMPLETED (chu du an xac nhan 11/12/2026).

## 7. Cach chan doan neu loi
- Loi bien dich Kotlin: gui nguyen van thong bao (file, dong), toi sua o dot nay.
- IT do: gui ten test + `backend/build/reports/tests/test/index.html` hoac log. Neu loi ket noi PostgreSQL, xem `AppTestSupport.kt` (pool Hikari toi da 8).
- E2E do: gui ten ca va dong "mong doi / thuc te" trong `ops\reports\<runId>\`.
- Loi `NoClassDefFoundError` hang loat: thu muc `backend\build` hong, chay `.\gradlew.bat --stop`, xoa `backend\build` roi chay lai.
