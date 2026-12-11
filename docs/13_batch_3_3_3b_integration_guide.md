# Dot 3.3.3b: danh sach phieu GET /api/documents

Trang thai: COMPLETED (chu du an nghiem thu 11/12/2026, Test-All 512/512 PASS). 3.3.3c chua bat dau.

## 1. Noi dung
API moi (xem `docs/04` muc 20 va bang API chinh thuc o muc 19): `GET /api/documents` (moi vai tro).
- Loc: `type`, `status` (nhieu gia tri, phan tach bang dau phay), `from`, `to` (ngay `yyyy-MM-dd` theo gio Viet Nam), `skuId`, `lotId`, `createdBy`; phan trang `page` (tu 0), `size` 1-100 (mac dinh 20).
- `skuId` va `lotId` cung co thi phai khop tren CUNG mot dong phieu.
- Sap xep co dinh `occurred_at DESC, id DESC`. Moi muc co `lineCount`; khong co `totalBaseQty`, dong hang hay gia nhap.
- `type` chi nhan OPENING, RECEIPT, ISSUE, WASTE; STOCKTAKE va REVERSAL se them o 3.4 (hien tra 422).
- COUNT va trang dung chung mot WHERE; 2 truy van moi lan goi, khong N+1; SKU vo hieu con ton van tra cuu duoc.
Khong V4; V1/V2/V3 khong doi; hanh vi RECEIPT, OPENING, ISSUE, WASTE khong doi; khong tac dong smartinv_dev, `.env.local`, tai khoan that.

## 2. Tich hop (chi giai nen de len repo)
```powershell
cd D:\University\Project\Smart_Inventory
git status                                   # sach truoc khi giai nen
Expand-Archive -Force .\phase03_batch333b.zip -DestinationPath .
git status                                   # chi cac file trong danh sach ben duoi
```
File sua (5): `backend/src/main/kotlin/com/smartinventory/inventory/InventoryControllers.kt` (chi sua comment), `ops/Test-All.ps1` (`MinUnitTests` 354 -> 371), `ops/tests/Unit.Tests.ps1` (2 lop test bat buoc moi), `PROJECT_PROGRESS.md`, `docs/04_backend_technical_decisions.md` (muc 20 va dong API).
File moi (main, 3): `DocumentListModel.kt`, `DocumentListService.kt`, `DocumentListController.kt`.
File moi (test, 2): `DocumentListParserTest.kt`, `DocumentListApiIT.kt`.
File moi (khac): `ops/tests/Documents.Tests.ps1`, file nay.
Khong gui kem `application.yml`: giu ban hien tai tren `main`.

## 3. Lenh nghiem thu (mot lenh)
```powershell
.\ops\Test-All.ps1
```
Du kien: Gradle 371 test (354 + 17), suite Unit 377 (360 + 17), E2E them 6 ca (suite `Documents`, thu tu 84, sau `Wastes`, truoc `LastOwner`), tong 512 = 489 da nghiem thu + 17 + 6. So that se la ket qua ban chay.
Chay rieng: `.\ops\Test-All.ps1 -Suite Documents` (can build truoc).

## 4. Test moi
Gradle 17 = 8 unit thuan (`DocumentListParserTest`) + 9 IT (`DocumentListApiIT`, database `si_doclist`).
- Unit: mac dinh phan trang; type/status nhieu gia tri, hoa thuong, trung lap; gia tri la, rong, STOCKTAKE/REVERSAL bi tu choi; khoang ngay theo gio Viet Nam, can tren mo; ngay sai, from > to; id phai la so nguyen duong (0, am, chu, so thap phan, tran so); page/size; gom nhieu loi trong mot lan.
- IT: moi vai tro xem duoc, khong token 401, khong lo gia nhap/dong hang; type va status nhieu gia tri + WASTE co ly do + thu tu; skuId+lotId khop cung dong (khop cheo giua hai dong -> 0); phieu nhieu dong cung SKU chi hien mot lan; thu tu `occurred_at DESC, id DESC` va cac trang noi lai du, khong lap; loc ngay theo gio Viet Nam va nguoi tao; 15 tham so sai -> 422 theo tung truong, khong ghi gi; COUNT khop tong so dong qua cac trang voi 5 to hop loc; SKU vo hieu van tra cuu duoc.
- E2E (`Documents.Tests.ps1`) 6 ca: vai tro + 401 + khong lo gia nhap; type/status nhieu gia tri + thu tu + ly do huy; khop cung dong; phan trang; validation 422 (15 truong hop + nhieu loi); loc ngay, nguoi tao, SKU vo hieu.
Khong sua test cu nao.

## 5. Ket qua nghiem thu (thuc te, Windows, 11/12/2026)
DA CHAY boi chu du an: `.\ops\Test-All.ps1` 512/512 PASS, 0 FAIL, 0 SKIP, ma thoat 0. Gradle 371; Unit 377/377; `Documents` E2E 6/6; 489 test cu van PASS; Migration va Cleanup PASS.
Qua trinh: lan 1 co 3 fail (ca `order` cua `DocumentListApiIT`: ky vong `page` sai trong test moi; hai ca `WasteApiIT` `SKU_CODE_TAKEN`: loi chap chon co san cua `InboundTestKit`, doi sang bo dem chung toan JVM); lan 2 Gradle xanh, 2 ca E2E `Documents` loi script (`Get-Actor 'OWNER'`, sua bang `Get-OwnerToken`); lan 3 xanh. Khong loi nao o ma `GET /api/documents`.
Khong co test tu dong dem so truy van: 'khong N+1' duoc bao dam bang cau truc (2 cau lenh co dinh).

## 6. Checklist nghiem thu
- [x] `.\ops\Test-All.ps1` ma thoat 0, 0 fail, 0 skipped; Gradle = 371.
- [x] `git status`: chi co file trong danh sach; hash V1/V2/V3 khop; khong co V4; `application.yml` khong bi sua.
- [x] 489 test cu van PASS (khong sua test cu).
- [ ] Thu tay (tuy chon): `GET /api/documents?type=RECEIPT,WASTE&size=5` voi token STAFF -> 200; `?size=500` -> 422 `size`.
- [x] 3.3.3b COMPLETED (chu du an xac nhan 11/12/2026).

## 7. Cach chan doan neu loi
- Loi bien dich Kotlin: gui nguyen van thong bao (file, dong).
- IT do: gui ten test + `backend/build/reports/tests/test/index.html` hoac log.
- E2E do: gui ten ca va dong "mong doi / thuc te" trong `ops\reports\<runId>\`.
- `NoClassDefFoundError` hang loat: `.\gradlew.bat --stop`, xoa `backend\build`, chay lai.
