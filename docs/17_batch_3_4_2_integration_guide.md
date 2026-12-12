# Dot 3.4.2: Stocktake Foundation & Counting

Trang thai: COMPLETED (chu du an nghiem thu 12/12/2026, Test-All 642/642 PASS). 3.4.3 chua bat dau.

## 1. Noi dung
Tao dot kiem ke, ghi/ghi lai so dem, lich su dem, tra cuu. Khong duyet, khong ghi so, khong doi ton (3.4.3). Quyet dinh Q1-Q8, API, DTO, ma loi, khoa, hop dong replay/ghi chu: `docs/04` muc 24.
- `POST /api/stocktakes` (OWNER, MANAGER); `GET /api/stocktakes/{id}`; `POST /api/stocktakes/{id}/counts` (moi vai tro); `GET /api/stocktakes/{id}/counts`.
- Huy dot: `POST /api/documents/{id}/cancel` (3.4.1). Danh sach: `GET /api/documents?type=STOCKTAKE`.
Khong V4; V1/V2/V3 khong doi; hanh vi 3.3/3.4.1 khong doi. Mot thay doi dung chung da duoc chu du an duyet: `IdempotencyService.find()` (InboundGuards.kt) tra 409 neu requestId da dung cho so dem (idempotency hai chieu).

## 2. Tich hop
```powershell
cd D:\University\Project\Smart_Inventory
git status                                   # sach truoc khi giai nen
Expand-Archive -Force .\phase03_batch342.zip -DestinationPath .
git status                                   # chi cac file trong danh sach ben duoi
```
File moi (main, 4; `backend/src/main/kotlin/com/smartinventory/inventory/`): `StocktakeModel.kt`, `StocktakeReader.kt`, `StocktakeService.kt`, `StocktakeController.kt`.
File sua (main, 2): `config/SecurityConfig.kt` (`POST /api/stocktakes` chi OWNER, MANAGER), `inventory/InboundGuards.kt` (`find()` kiem tra them `stocktake_count_history`).
File moi (test, 4; `backend/src/test/kotlin/com/smartinventory/inventory/`): `StocktakeRequestParserTest.kt`, `StocktakeTestKit.kt`, `StocktakeApiIT.kt`, `StocktakeConcurrencyIT.kt`.
File sua (test, 1): `LedgerInvariants.kt` (1 bat bien moi).
File moi (ops): `ops/tests/Stocktakes.Tests.ps1`. File sua (ops): `ops/Test-All.ps1` (`MinUnitTests` 428 -> 459), `ops/tests/Unit.Tests.ps1` (3 lop bat buoc moi), `ops/tests/Invariants.Tests.ps1` (1 ca moi).
Tai lieu: `docs/04_backend_technical_decisions.md` (muc 24), `PROJECT_PROGRESS.md`, file nay.

## 3. Lenh nghiem thu (mot lenh)
```powershell
.\ops\Test-All.ps1
```
Du kien: Gradle 459 (428 + 31), suite Unit 465 (434 + 31), E2E them 10 ca (`Stocktakes` Order 87: 9; `Invariants` 11 thay vi 10). Tong 642 = 601 + 31 + 10; 0 FAIL, 0 SKIP, ma thoat 0. Day la so du kien, so that la ket qua ban chay.
Chay rieng (sau khi build): `.\ops\Test-All.ps1 -Suite Stocktakes`.

## 4. Test moi
Gradle 31:
- `StocktakeRequestParserTest` (9 unit): parse tao dot va gioi han 200/201 SKU; loi theo truong; dem 0 va trim ghi chu; loi dem; quy doi don vi chinh xac; bien 10% (900/1100 khong can, 899/1101 can, 0 <-> >0, khong tran so); chenh lech va phan tram; loc/phan trang; hash payload.
- `StocktakeApiIT` (13, db `si_stk`): tao dot (lo het han, lo 0 ton bi loai, so cai khong doi, audit, Location); pham vi sai bi tu choi ca yeu cau; dung 2000 dong tao du va 2001 bi tu choi; `unlistedLots` toi da 100 kem tong that 101; SKU ban va huy giai phong; quyen; dem theo thung, dem 0, NOTE_REQUIRED, khong doi so cai; bien 10% qua API; dem lai, lich su, `superseded`, phan trang, ghi chu khong ke thua; replay lan dem cu sau dem moi/huy; LOT_NOT_IN_SCOPE, lo moi trong pham vi; loc/phan trang/tom tat view; huy dot da dem giu du lieu va bat bien.
- `StocktakeConcurrencyIT` (9, db `si_stk_cc`): replay tao dot va xung dot (ly do, tap SKU, actor; thu tu SKU khong quan trong); requestId cheo hai chieu voi nhap/xuat/huy hang/ton dau/tao dot/yeu cau va duyet dao; dem song song cung requestId; hai lan dem khac nhau; tao song song (cung SKU, cung requestId); dem vs huy; dem trong luc xuat/nhap (khong deadlock); mat quyen/bi khoa khi cho khoa; loi audit rollback toan bo roi cung requestId thanh cong.
E2E 10: `Stocktakes.Tests.ps1` 9 ca + 1 ca bat bien trong `Invariants`.
Rollback duoc gay bang trigger tam cua superuser tren `audit_log` chi trong database `si_stk_cc`, go trong `finally`. Test pham vi lon dung ket noi quan tri voi `session_replication_role = replica` chi trong database test, dua ton ve 0 trong `finally`.

## 5. Ket qua nghiem thu (thuc te, Windows, 12/12/2026)
DA CHAY boi chu du an: `.\ops\Test-All.ps1` 642/642 PASS, 0 FAIL, 0 SKIP, ma thoat 0 (runId 20261212-181714-77fb). Gradle 459; Unit 465/465; `Stocktakes` 9/9; `Invariants` 11/11; 601 test cu van PASS. Hai loi cua test da sua trong luc nghiem thu (ma san xuat khong doi): `StocktakeConcurrencyIT` dung SKU trong luc do so phieu; ca E2E dem theo thung thieu don vi `thung`.

## 5b. Da chay va chua chay trong sandbox cua Claude (truoc nghiem thu)
DA CHAY: cac cau SQL cua luong tao dot, dem, dem lai, replay, huy bang role `smartinv_app` tren PostgreSQL 16 sau V1+V2+V3 (GRANT du; `record_stocktake_count`, trigger SI005, CHECK ly do; khong sinh bien dong).
CHUA CHAY: build Gradle, bien dich Kotlin (toan bo ma 3.4.2 chua duoc bien dich), moi test Gradle, E2E PowerShell, CI (sandbox khong tai duoc Gradle/Maven). Co the con loi bien dich hoac loi test; gui nguyen van de sua.

## 6. Checklist nghiem thu
- [x] `.\ops\Test-All.ps1` ma thoat 0, 0 FAIL, 0 SKIP; Gradle = 459; tong = 642.
- [x] `git status`: chi cac file trong danh sach; hash V1/V2/V3 khop; khong co V4.
- [x] 601 test cu van PASS.
- [ ] CI xanh sau push (chua duoc xac nhan).
- [ ] (Tuy chon) Thu tay: MANAGER tao dot, STAFF dem 1 lo, xem `GET /api/stocktakes/{id}`.
- [x] Chu du an xac nhan 3.4.2 COMPLETED (12/12/2026).

## 7. Cach chan doan neu loi
- Loi bien dich Kotlin: gui nguyen van (file, dong).
- IT do: gui ten test + `backend/build/reports/tests/test/index.html` hoac log.
- E2E do: gui ten ca va dong "mong doi / thuc te" trong `ops\reports\<runId>\`.
- `too many clients`: bao lai, khong tang/giam nguong test.
