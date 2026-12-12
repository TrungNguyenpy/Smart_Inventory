# Dot 3.4.1: Reversal & Document Lifecycle

Trang thai: COMPLETED (chu du an nghiem thu 12/12/2026, Test-All 601/601 PASS, CI #10 xanh). 3.4.2, 3.4.3 chua bat dau.

## 1. Noi dung
Dao phieu theo quy trinh yeu cau -> nguoi khac duyet, huy/tu choi phieu DRAFT dung chung, mo rong bo loc loai phieu. Quyet dinh, API, ma loi, khoa va gioi han: `docs/04` muc 23.
- `POST /api/reversals` (OWNER, MANAGER): tao phieu REVERSAL DRAFT cho phieu OPENING/RECEIPT/ISSUE/WASTE da ghi so. Chua ghi so cai.
- `POST /api/reversals/{id}/approve` (OWNER, MANAGER, khac nguoi yeu cau): ghi so qua `post_document`, phieu goc -> REVERSED, bien dong la am cua phieu goc tren dung cac lo goc (ke ca lo het han).
- `POST /api/documents/{id}/cancel` (nguoi tao hoac OWNER, MANAGER): huy DRAFT, bat buoc ly do; tu choi yeu cau dao = huy DRAFT.
- `GET /api/documents` va `GET /api/inventory/movements`: `type` nhan them `STOCKTAKE`, `REVERSAL`. `GET /api/documents/{id}`: them `reversal`, `decision`.
Khong V4; V1/V2/V3 khong doi; hanh vi 3.3 da nghiem thu khong doi; khong tac dong smartinv_dev, `.env.local`, tai khoan that.

## 2. Tich hop (chi giai nen de len repo)
```powershell
cd D:\University\Project\Smart_Inventory
git status                                   # sach truoc khi giai nen
Expand-Archive -Force .\phase03_batch341.zip -DestinationPath .
git status                                   # chi cac file trong danh sach ben duoi
```
File moi (main, 3; `backend/src/main/kotlin/com/smartinventory/inventory/`): `ReversalModel.kt`, `ReversalService.kt`, `ReversalController.kt`.
File sua (main, 3): `config/SecurityConfig.kt` (`/api/reversals/**` chi OWNER, MANAGER), `inventory/DocumentListModel.kt` (them STOCKTAKE, REVERSAL), `inventory/DocumentViews.kt` (`reversal`, `decision`).
File moi (test, 4; `backend/src/test/kotlin/com/smartinventory/inventory/`): `ReversalRequestParserTest.kt`, `ReversalTestKit.kt`, `ReversalApiIT.kt`, `ReversalLifecycleIT.kt`.
File sua (test, 5): `LedgerInvariants.kt` (5 bat bien moi), `DocumentListParserTest.kt`, `InventoryQueryParserTest.kt`, `DocumentListApiIT.kt`, `InventoryQueryApiIT.kt` (vi du loai phieu khong hop le doi tu STOCKTAKE/REVERSAL sang TRANSFER).
File moi (ops): `ops/tests/Reversals.Tests.ps1`. File sua (ops): `ops/Test-All.ps1` (`MinUnitTests` 401 -> 428), `ops/tests/Unit.Tests.ps1` (3 lop bat buoc moi), `ops/tests/Invariants.Tests.ps1` (1 ca moi), `ops/tests/Documents.Tests.ps1`, `ops/tests/Inventory.Tests.ps1` (TRANSFER).
Tai lieu: `docs/04_backend_technical_decisions.md` (muc 23), `PROJECT_PROGRESS.md`, file nay.

## 3. Lenh nghiem thu (mot lenh)
```powershell
.\ops\Test-All.ps1
```
Du kien: Gradle 428 (401 + 27), suite Unit 434 (407 + 27), E2E them 9 ca (suite `Reversals` Order 87: 8, sau `Integration`, truoc `Performance`; `Invariants` 10 thay vi 9). Tong 601 = 565 + 27 + 9; 0 FAIL, 0 SKIP, ma thoat 0, hash V1/V2/V3 khop, cleanup sach. So that la ket qua ban chay.
Chay rieng (sau khi build): `.\ops\Test-All.ps1 -Suite Reversals`.

## 4. Test moi
Gradle 27:
- `ReversalRequestParserTest` (5 unit): parse/trim; loi theo truong; validation duyet/huy; hash on dinh va khong trung giua yeu cau/duyet; quy tac loai phieu duoc dao.
- `ReversalApiIT` (11, db `si_rev`): dao RECEIPT (DRAFT khong bien dong, duyet boi MANAGER khac, delta, `occurred_at = posted_at`, audit REQUEST_REVERSAL/APPROVE/POST, `reversal`/`decision`); dao OPENING; dao ISSUE tra ve lo het han va lo con han, `v_daily_consumption` ve 0; dao WASTE; ton khong du luc yeu cau va luc duyet; tu duyet 403 va nguoi tao/ghi so phieu goc duoc duyet; STAFF 403; khong dao duoc (dang cho, da dao, dao phieu dao, khong ton tai); moc kiem ke chan ca yeu cau moi va duyet dang cho, phieu sau moc van dao duoc; bo loc REVERSAL/STOCKTAKE; bat bien so cai.
- `ReversalLifecycleIT` (11, db `si_rev_life`): replay yeu cau va xung dot requestId (ly do, phieu, actor, requestId cua phieu nhap); replay duyet, duyet lan 2, requestId cua buoc yeu cau khong duyet duoc; rut yeu cau va tu choi (audit `byCreator`, yeu cau lai duoc, huy lai no-op); khong huy phieu da ghi so, 404, 422; huy STOCKTAKE DRAFT boi nguoi tao da bi ha STAFF, STAFF khac 403; hai yeu cau dong thoi; cung requestId dong thoi; duyet vs huy (4 vong); hai nguoi duyet; duyet dao nhap vs xuat cung lo (3 vong, khong am); mat quyen/bi khoa khi cho khoa (403/401, khong ghi gi); loi audit APPROVE va loi trong `post_document` (audit POST) rollback toan bo roi cung requestId thanh cong; loi audit REQUEST_REVERSAL va CANCEL rollback.
E2E 9: `Reversals.Tests.ps1` 8 ca (luong nhap; dao xuat va tieu thu; quyen; ton khong du/dang cho/khong duoc dao/422; idempotency; tu choi va huy; tranh chap yeu cau va duyet vs huy; bo loc) + 1 ca bat bien trong `Invariants`.
Rollback duoc gay bang trigger tam cua superuser tren `audit_log` chi trong database `si_rev_life`, go trong `finally`; khong sua schema chinh thuc.

## 5. Ket qua nghiem thu (thuc te, Windows, 12/12/2026)
DA CHAY boi chu du an: `.\ops\Test-All.ps1` 601/601 PASS, 0 FAIL, 0 SKIP, ma thoat 0 (runId 20261212-164943-5025). Gradle 428; Unit 434/434; `Reversals` 8/8; `Invariants` 10/10; 565 test cu van PASS. CI #10 (commit `1486fc3`) xanh. Hai loi cua test da sua trong luc nghiem thu (ma san xuat khong doi): `ReversalApiIT` nhap kho thieu lo va han dung; ca E2E `movements?type=REVERSAL` thieu dieu kien loc bat buoc.

## 5b. Da chay va chua chay trong sandbox cua Claude (truoc nghiem thu)
DA CHAY: cac cau SQL cua luong dao/huy bang role `smartinv_app` tren PostgreSQL 16 sau V1+V2+V3 (sandbox Linux): GRANT du; `uq_documents_one_reversal`, CHECK ly do, chan dong phieu cho REVERSAL, SI002 tu duyet/STAFF, SI005 moc kiem ke, SI001 huy phieu da chot, `ck_balance_non_negative` khi dao nhap da tieu thu; dao ve lo het han; tieu thu 200 -> 0; cac truy van bat bien moi tra 0 tren du lieu dung.
CHUA CHAY: build Gradle, bien dich Kotlin, moi test Gradle, E2E PowerShell, CI (sandbox khong tai duoc Gradle/Maven Central). Ma Kotlin chi duoc doc ky, chua bien dich.

## 6. Checklist nghiem thu
- [x] `.\ops\Test-All.ps1` ma thoat 0, 0 FAIL, 0 SKIP; Gradle = 428; tong 601.
- [x] `git status`: chi cac file trong danh sach; hash V1/V2/V3 khop; khong co V4.
- [x] 565 test cu van PASS; `Invariants` 10/10.
- [x] CI xanh sau push (#10).
- [ ] (Tuy chon) Thu tay: MANAGER A yeu cau dao mot phieu nhap -> OWNER duyet -> `GET /api/documents/{goc}` co `status: REVERSED`, `reversal.status: POSTED`.
- [x] Chu du an xac nhan 3.4.1 COMPLETED (12/12/2026).

## 7. Cach chan doan neu loi
- Loi bien dich Kotlin: gui nguyen van thong bao (file, dong).
- IT do: gui ten test + `backend/build/reports/tests/test/index.html` hoac log.
- E2E do: gui ten ca va dong "mong doi / thuc te" trong `ops\reports\<runId>\`.
- Neu IT bao het ket noi PostgreSQL (`too many clients`): bao lai, khong tang/giam nguong test.
