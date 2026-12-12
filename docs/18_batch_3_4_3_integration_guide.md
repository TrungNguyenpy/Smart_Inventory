# Dot 3.4.3: Stocktake Approval & Posting

Trang thai: COMPLETED (chu du an nghiem thu 12/12/2026; Test-All 676/676 PASS, runId 20261212-203554-d8b3). 3.4.4 chua bat dau.

## 1. Noi dung
Duyet va ghi so chenh lech kiem ke qua `post_document`. Quyet dinh A1-A7, API, DTO, ma loi, thuat toan ton lich su, khoa, bat bien: `docs/04` muc 25.
- `POST /api/stocktakes/{id}/approve` `{requestId, reason}` (OWNER, MANAGER; nguoi tung dem bi 403; nguoi tao chua dem duoc duyet).
- Dieu kien: du dong va khong con lo chua co dong (STOCKTAKE_INCOMPLETE), khong hoi to (STOCKTAKE_RETROACTIVE), ton lich su khong am sau khi ap dieu chinh tai `counted_at` (STOCKTAKE_HISTORY_NEGATIVE).
- Replay doc lai du lieu da ghi (kem `preQty`/`driftQty` luu trong audit APPROVE), khong tinh lai.
Khong V4; V1/V2/V3 khong doi; hanh vi 3.3, 3.4.1, 3.4.2 khong doi.

## 2. Tich hop
```powershell
cd D:\University\Project\Smart_Inventory
git status                                   # sach truoc khi giai nen
Expand-Archive -Force .\phase03_batch343.zip -DestinationPath .
git status                                   # chi cac file trong danh sach ben duoi
```
File sua (main, 5; `backend/src/main/kotlin/com/smartinventory/`): `config/SecurityConfig.kt` (`POST /api/stocktakes/*/approve` chi OWNER, MANAGER), `inventory/StocktakeModel.kt`, `inventory/StocktakeReader.kt`, `inventory/StocktakeService.kt`, `inventory/StocktakeController.kt`.
File moi (test, 3; `backend/src/test/kotlin/com/smartinventory/inventory/`): `StocktakeApprovalParserTest.kt`, `StocktakeApprovalIT.kt`, `StocktakeApprovalConcurrencyIT.kt`.
File sua (test, 2): `StocktakeTestKit.kt` (approve, movementsOf, deltas), `LedgerInvariants.kt` (3 bat bien moi).
File moi (ops): `ops/tests/StocktakeApprovals.Tests.ps1`. File sua (ops): `ops/Test-All.ps1` (`MinUnitTests` 459 -> 483), `ops/tests/Unit.Tests.ps1` (3 lop bat buoc moi), `ops/tests/Invariants.Tests.ps1` (1 ca moi).
Tai lieu: `docs/04_backend_technical_decisions.md` (muc 25), `PROJECT_PROGRESS.md`, file nay.

## 3. Lenh nghiem thu (mot lenh)
```powershell
.\ops\Test-All.ps1
```
Du kien: Gradle 483 (459 + 24), suite Unit 489 (465 + 24), E2E them 10 ca (`StocktakeApprovals` Order 87: 9; `Invariants` 12 thay vi 11). Tong 676 = 642 + 24 + 10; 0 FAIL, 0 SKIP, ma thoat 0, hash V1/V2/V3 khop. Day la so du kien, so that la ket qua ban chay.
Chay rieng (sau khi build): `.\ops\Test-All.ps1 -Suite StocktakeApprovals`.

## 4. Test moi
Gradle 24:
- `StocktakeApprovalParserTest` (4 unit): parse/trim/loi theo truong; hash `STOCKTAKE_APPROVE` (op, stocktakeId, reason; khong trung hash tao dot); ton lich su duoc kiem tai moi diem (giua chung am, diem cuoi am, diem thap nhat); nhieu bien dong cung `occurred_at` xep theo id, dieu chinh nam sau.
- `StocktakeApprovalIT` (12, db `si_stk_apr`): duyet co chenh lech (so cai, `occurred_at = counted_at`, audit APPROVE/POST, tom tat theo SKU, khong tong chung); khong chenh lech; thieu dong va lo chua co dong; nguoi tung dem (ke ca bi ghi de) bi 403, nguoi chua dem duoc duyet; quyen/validation/trang thai; replay (cung phan hoi, khong them so cai/audit, 409 khi khac noi dung/actor/requestId cua dem); `driftQty` luu luc duyet; hoi to chan den khi dem lai; ton lich su am du ton hien tai khong am; ton hien tai am; nhieu lo/nhieu SKU (mot lo sai chan ca don, khong ghi gi); cung `occurred_at`.
- `StocktakeApprovalConcurrencyIT` (8, db `si_stk_apr_cc`): cung requestId song song; hai nguoi duyet; duyet vs dem lai (dieu chinh luon khop so dem cuoi); duyet vs huy; duyet vs xuat cung lo; requestId chung hai chieu voi nhap/xuat/huy hang/tao dot/dem; kiem tra lai sau khi cho khoa (ha quyen, khoa tai khoan, nguoi duyet dem trong luc cho, lo moi xuat hien, bi huy); loi audit APPROVE va loi trong `post_document` rollback toan bo roi cung requestId thanh cong.
E2E 10: `StocktakeApprovals.Tests.ps1` 9 ca + 1 ca bat bien trong `Invariants`.

## 5. Da chay va chua chay trong sandbox cua Claude
DA CHAY (PostgreSQL 16, V1+V2+V3, role `smartinv_app`): kich ban tao dot, dem 50, xuat 80, nhap 100, roi `post_document`: truy van hoi to tra 0 dong; nguoi dem bi tu choi; owner duyet duoc va ton hien tai 70 (xac nhan DB KHONG chan ton lich su am, nen kiem tra o backend la bat buoc); bien dong co `occurred_at = counted_at`; truy van doc `preQty` tu audit (LATERAL jsonb); ba truy van bat bien moi tra 0.
CHUA CHAY: build Gradle, bien dich Kotlin (toan bo ma 3.4.3 chua duoc bien dich), moi test Gradle, E2E PowerShell, CI. Co the con loi bien dich hoac loi test; gui nguyen van de sua.

## 6. Checklist nghiem thu
- [ ] `.\ops\Test-All.ps1` ma thoat 0, 0 FAIL, 0 SKIP; Gradle = 483; tong = 676.
- [ ] `git status`: chi cac file trong danh sach; hash V1/V2/V3 khop; khong co V4.
- [ ] 642 test cu van PASS; `Invariants` 12/12.
- [ ] CI xanh sau push.
- [ ] (Tuy chon) Thu tay: tao dot, STAFF dem, MANAGER khac duyet, kiem tra `GET /api/stocktakes/{id}` co `approval`.
- [ ] Chu du an xac nhan COMPLETED.

## 7. Cach chan doan neu loi
- Loi bien dich Kotlin: gui nguyen van (file, dong).
- IT do: gui ten test + `backend/build/reports/tests/test/index.html` hoac log.
- E2E do: gui ten ca va dong "mong doi / thuc te" trong `ops\reports\<runId>\`.
- `too many clients`: bao lai, khong tang/giam nguong test.
