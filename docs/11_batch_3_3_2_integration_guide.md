# Dot 3.3.2: Outbound & FEFO

Trang thai: DA GIAO, CHO NGHIEM THU (chua chay tren Windows). Khong tu danh dau COMPLETED.

## 1. Noi dung
API moi (xem `docs/04` muc 18): `POST /api/issues/preview`, `POST /api/issues` (moi vai tro). Dong chi dinh lo (`lotId` + `fefoOverrideReason`) la FEFO override: MANAGER tro len, bat buoc ly do 3-200 ky tu.
Khong V4; V1/V2/V3 khong doi; hanh vi nhap kho khong doi; khong co WASTE (3.3.3); khong tac dong smartinv_dev, `.env.local`, tai khoan that.

## 2. Tich hop (chi giai nen de len repo)
```powershell
cd D:\University\Project\Smart_Inventory
git status                                   # sach truoc khi giai nen
Expand-Archive -Force .\phase03_batch332.zip -DestinationPath .
git status                                   # chi cac file trong danh sach ben duoi
```
File sua: `backend/src/main/kotlin/com/smartinventory/inventory/InboundGuards.kt` (them overload `IdempotencyService.verify(..., docType: String, ...)`; ham cu goi lai ham moi, hanh vi khong doi), `ops/Test-All.ps1` (`MinUnitTests` 224 -> 301), `ops/tests/Unit.Tests.ps1` (10 lop test bat buoc moi), `PROJECT_PROGRESS.md`, `docs/04_backend_technical_decisions.md` (muc 18 va mot dong o cuoi muc 17).
File moi (main, 10): `HistoricalStock.kt`, `ReductionAllocator.kt`, `SplitLines.kt`, `IssueModel.kt`, `IssueRequestParser.kt`, `IssuePayload.kt`, `LotAvailability.kt`, `OutboundSupport.kt`, `OutboundService.kt`, `OutboundController.kt`.
File moi (test, 11): `HistoricalStockTest`, `ReductionAllocatorTest`, `SplitLinesTest`, `IssueRequestParserTest`, `IssuePayloadTest`, `LotAvailabilitySqlIT`, `OutboundApiIT`, `OutboundIdempotencyIT`, `OutboundGuardsIT`, `OutboundConcurrencyIT`, `OutboundTestKit`.
File moi (khac): `ops/tests/Issues.Tests.ps1`, file nay.

## 3. Lenh nghiem thu (mot lenh)
```powershell
.\ops\Test-All.ps1
```
Du kien: Gradle 301 test (224 + 77), E2E them 11 ca (suite `Issues`, thu tu 82, truoc `LastOwner`), tong 425 = 337 da nghiem thu + 77 + 11. Day la so DU KIEN, con so that se la ket qua ban chay.
Chay rieng: `.\ops\Test-All.ps1 -Suite Issues` (can build truoc).

## 4. Test moi
Gradle 77 = 39 unit thuan (HistoricalStock 10, ReductionAllocator 13, SplitLines 5, IssueRequestParser 6, IssuePayload 5) + 1 doi chieu SQL ngau nhien voi ban tham chieu Kotlin (`LotAvailabilitySqlIT`, bang tam) + 37 IT (OutboundApiIT 19, OutboundIdempotencyIT 7, OutboundGuardsIT 6, OutboundConcurrencyIT 5; moi lop mot database rieng).
Phu cac yeu cau: xuat lui ngay; nhap them sau thoi diem xuat; ton hien tai du nhung ton lich su khong du (`INSUFFICIENT_STOCK_AT_TIME`); cung timestamp (theo id); ton thap nhat giua ky; nhieu lo; nhieu dong cung SKU; ket hop tu dong + chi dinh lo; ghi de bi chan boi gioi han lich su; lo het han; SKU bi khoa van xuat; idempotency (replay khong audit trung, doi lo/ly do/so luong/thoi gian/ghi chu -> 409); doc lai quyen sau khi cho khoa; khong lo `unitCost` cho STAFF; rollback khi audit loi; dong thoi (khong ban lo, thu tu SKU nguoc, xuat cung luc nhap, xuat lui tranh chap, ghi de tranh chap).
E2E (`Issues.Tests.ps1`) 11 ca: FEFO tach lo, thieu ton, thieu ton lich su, chi dinh lo theo vai tro + audit, replay/conflict, nhieu dong, lo het han + SKU bi khoa, STAFF xuat lui, preview, an gia nhap, 8 yeu cau dong thoi.

## 5. Ket qua nghiem thu (thuc te, Windows, 10/12/2026)
DA CHAY boi chu du an: `.\ops\Test-All.ps1` 425/425 PASS, 0 FAIL, 0 SKIP, ma thoat 0. Gradle 301 test; Unit 307/307; `Issues` E2E 11/11; 337 test cu van PASS; Migration va Cleanup PASS (hash V1/V2/V3 khop).
Truoc do tro ly (Linux) chi chay duoc 39 unit thuan va doi chieu SQL ton lich su tren PostgreSQL 16 cuc bo; phan con lai do chu du an chay.
Luu y: 1 lan chay trung gian FAIL do loi script test (`Get-Actor 'OWNER'`, da sua), 1 lan Build loi do thu muc build hong; ca hai khong phai loi ma nguon.
Gioi han con lai: kiem tra ton tai thoi diem nghiep vu chi o Backend (xem `docs/04` muc 18).

## 6. Checklist nghiem thu
- [x] `.\ops\Test-All.ps1` ma thoat 0, 0 fail, 0 skipped; Gradle >= 301.
- [x] `git status`: chi co file trong danh sach; hash V1/V2/V3 khop; khong co V4.
- [x] 337 test cu van PASS (khong sua test cu).
- [ ] Thu tay (tuy chon, khong bat buoc): nhap 2 lo, xuat 150 -> tach 2 dong theo FEFO; STAFF chi dinh lo -> 403; MANAGER chi dinh lo kem ly do -> 201 va co dong `FEFO_OVERRIDE` trong `audit_log`; gui lai cung requestId -> 200 + `Idempotent-Replayed`.
- [x] Xac nhan gioi han: kiem tra ton tai thoi diem nghiep vu chi o Backend (xem `docs/04` muc 18).
- [x] 3.3.2 COMPLETED (chu du an xac nhan 10/12/2026).

## 7. Cach chan doan neu loi
- Loi bien dich Kotlin: gui nguyen van thong bao (file, dong), toi sua o dot nay.
- IT do: gui ten test + `backend/build/reports/tests/test/index.html` hoac log. Neu loi ket noi PostgreSQL, xem `AppTestSupport.kt` (pool Hikari toi da 8).
- E2E do: gui ten ca va dong "mong doi / thuc te" trong `ops\reports\<runId>\`.
