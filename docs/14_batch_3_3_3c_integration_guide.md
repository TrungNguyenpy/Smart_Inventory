# Dot 3.3.3c: tra cuu kho /api/inventory

Trang thai: COMPLETED (chu du an nghiem thu 11/12/2026, Test-All 539/539 PASS). 3.3.4 va 3.4 chua bat dau.

## 1. Noi dung
Ba API chi doc (xem `docs/04` muc 21, bang API chinh thuc o muc 19), moi vai tro duoc xem; `unitCost` cua lo chi OWNER, MANAGER thay (STAFF nhan null).
- `GET /api/inventory/stock`: ton theo SKU. `quantity`, `expiredQty`, `nearExpiryQty` (tong SO LUONG don vi goc, khong phai so lo, khong tinh trung), `availableQty = quantity - expiredQty`, `lotCount`, `belowMin`, lo co ton gan han nhat. Loc: `q`, `category`, `active`, `belowMin`, `hasStock`, `supplierId`; phan trang.
- `GET /api/inventory/lots`: lo va so du, sap FEFO. `daysLeft` (0 dung ngay han: chua het han; am: het han), `expiryStatus` (EXPIRED, NEAR, OK, NO_EXPIRY). Lo khong han: `expiryDate` va `daysLeft` null, xep cuoi. Loc: `skuId`, `status` (nhieu gia tri), `hasStock`, `from`/`to` (ngay han).
- `GET /api/inventory/movements`: so cai, moi nhat truoc. Bat buoc it nhat mot trong `skuId`, `lotId`, `documentId`, `from`, `to` (chi `type` la chua du -> 422 truong `filter`). Khong co gia nhap.
- `hasStock` mac dinh `true`; `hasStock=false` tra ca con ton va het ton. SKU vo hieu con ton van hien (co `active`).
- `belowMin = minStock > 0 AND availableQty <= minStock` (theo BA 3.6 va 4.6: ton kha dung, U <= M; BA khong dinh nghia chu "belowMin"). Chu du an da xac nhan khi nghiem thu.
- COUNT va trang dung chung mot WHERE va mot moc ngay hien hanh (Asia/Ho_Chi_Minh, dung chung `ExpiryRules`); 2 truy van moi lan goi, khong N+1.
Khong V4 (khong index moi); V1/V2/V3 khong doi; hanh vi RECEIPT, OPENING, ISSUE, WASTE, `GET /api/documents` khong doi; khong tac dong smartinv_dev, `.env.local`, tai khoan that.

## 2. Tich hop (chi giai nen de len repo)
```powershell
cd D:\University\Project\Smart_Inventory
git status                                   # sach truoc khi giai nen
Expand-Archive -Force .\phase03_batch333c.zip -DestinationPath .
git status                                   # chi cac file trong danh sach ben duoi
```
File sua (4): `ops/Test-All.ps1` (`MinUnitTests` 371 -> 392), `ops/tests/Unit.Tests.ps1` (2 lop test bat buoc moi), `PROJECT_PROGRESS.md`, `docs/04_backend_technical_decisions.md` (muc 21 va dong API).
File moi (main, 3): `InventoryQueryModel.kt`, `InventoryQueryService.kt`, `InventoryQueryController.kt` (thu muc `backend/src/main/kotlin/com/smartinventory/inventory/`).
File moi (test, 2): `InventoryQueryParserTest.kt`, `InventoryQueryApiIT.kt`.
File moi (khac): `ops/tests/Inventory.Tests.ps1`, file nay.
Khong gui kem `application.yml`: giu ban hien tai tren `main`.

## 3. Lenh nghiem thu (mot lenh)
```powershell
.\ops\Test-All.ps1
```
Du kien: Gradle 392 test (371 + 21), suite Unit 398 (377 + 21), E2E them 6 ca (suite `Inventory`, thu tu 85, sau `Documents`, truoc `LastOwner`), tong 539 = 512 da nghiem thu + 21 + 6. So that se la ket qua ban chay.
Chay rieng: `.\ops\Test-All.ps1 -Suite Inventory` (can build truoc).

## 4. Test moi
Gradle 21 = 9 unit thuan (`InventoryQueryParserTest`) + 12 IT (`InventoryQueryApiIT`, database `si_invq`).
- Unit: mac dinh; kieu boolean; text, supplier, phan trang va gom nhieu loi; `lots` (status nhieu gia tri, ngay, khoang dao nguoc); `movements` bat buoc co dieu kien loc (chi `type` la chua du); id, type, khoang ngay; ranh gioi han dung (hom qua, hom nay = daysLeft 0 chua het han, hom nay + so ngay canh bao, + 1); canh bao 0 ngay va lo khong han.
- IT: moi vai tro doc 3 endpoint + 401 + `unitCost` an voi STAFF (lo khong co gia thi null voi MANAGER); `availableQty`, `expiredQty`, `nearExpiryQty` la tong so luong khong tinh trung; ranh gioi han dung va loc `status`, `from`/`to`; lo khong han (null, NO_EXPIRY, xep cuoi); `hasStock` mac dinh va `hasStock=false` (con ton, het ton, chua tung nhap; lo het ton); `belowMin` theo ton kha dung (ton tong 150 nhung kha dung 90; bang dung muc toi thieu; `minStock = 0`); SKU vo hieu con ton van hien va loc `active`; tim kiem `q` (hoa thuong, `%` va `_` la ky tu thuong); so cai khop so du, thu tu, loc theo SKU/lo/phieu/loai/ngay; 19 tham so sai -> 422 theo tung truong; COUNT khop tong so dong qua cac trang; doc khong ghi gi.
- E2E (`Inventory.Tests.ps1`) 6 ca: vai tro + 401 + an `unitCost`; `availableQty` va cac tong; ranh gioi han dung + loc status + lo khong han; `hasStock` + SKU vo hieu; `belowMin`; so cai khop so du + validation 422 (15 truong hop).
Khong sua test cu nao.

## 5. Ket qua nghiem thu (thuc te, Windows, 11/12/2026)
DA CHAY boi chu du an: `.\ops\Test-All.ps1` 539/539 PASS, 0 FAIL, 0 SKIP, ma thoat 0 (runId 20261211-214629-2f70). Gradle 392; Unit 398/398; `Inventory` E2E 6/6; 512 test cu van PASS; Migration va Cleanup PASS. Chay mot lan la xanh, cac cau SQL moi (CTE, FILTER, ESCAPE) chay dung tren PostgreSQL that.
Chu du an xac nhan quy tac `belowMin`.

## 6. Checklist nghiem thu
- [x] `.\ops\Test-All.ps1` ma thoat 0, 0 fail, 0 skipped; Gradle = 392.
- [x] `git status`: chi co file trong danh sach; hash V1/V2/V3 khop; khong co V4; `application.yml` khong bi sua.
- [x] 512 test cu van PASS (khong sua test cu).
- [x] Xac nhan quy tac `belowMin` (tinh theo ton kha dung, `<=`, `minStock > 0`).
- [ ] Thu tay (tuy chon): `GET /api/inventory/stock?belowMin=true` voi token STAFF -> 200; `GET /api/inventory/movements` khong tham so -> 422 `filter`.
- [x] 3.3.3c COMPLETED (chu du an xac nhan 11/12/2026).

## 7. Cach chan doan neu loi
- Loi bien dich Kotlin: gui nguyen van thong bao (file, dong).
- IT do: gui ten test + `backend/build/reports/tests/test/index.html` hoac log.
- E2E do: gui ten ca va dong "mong doi / thuc te" trong `ops\reports\<runId>\`.
- `NoClassDefFoundError` hang loat: `.\gradlew.bat --stop`, xoa `backend\build`, chay lai.
