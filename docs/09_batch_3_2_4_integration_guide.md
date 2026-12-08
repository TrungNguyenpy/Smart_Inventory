# Dot 3.2.4: Test Automation & Integration Acceptance

Trang thai: DA BAN GIAO, CHO NGHIEM THU (chua COMPLETED). Chua chay end-to-end that tren Windows.

## 1. Mot lenh nghiem thu

```powershell
.\ops\Test-All.ps1
```

Yeu cau: Docker Desktop dang chay, Java 21, Windows PowerShell 5.1. Khong can `.env.local`, khong dong vao `smartinv_dev`, OWNER that hay Backend 8081.

Tham so: `-Suite Auth,Catalog` (chi chay nhom chi dinh; hop le: Migration, Unit, Auth, Users, Catalog, Validation, Audit, LastOwner), `-SkipBuild`, `-MinUnitTests 150`, `-BuildTimeoutMinutes 25`, `-HealthTimeoutSeconds 90`, `-TotalTimeoutMinutes 45`, `-PgImage postgres:16`, `-ReportRoot`, `-CleanupStale`, `-AllowSkip`.
Ma thoat 0 chi khi moi test PASS (FAIL, SKIP khong `-AllowSkip`, loi ha tang, 0 test -> ma 1).

## 2. Luong chay

1. Preflight (Docker, Java >= 21, gradlew) -> hash V1/V2/V3 (truoc).
2. Suite Migration -> build + test Gradle qua `Test-Backend.ps1` (co timeout, diet ca cay tien trinh) -> ghi dau build.
3. Suite Unit: doc ket qua JUnit (>= `MinUnitTests`, 0 fail, 0 skip, du 24 lop test bat buoc).
4. Tao container `smartinv-e2e-<runId>` (127.0.0.1, cong ngau nhien, tmpfs) + role/DB qua `Initialize-DevDatabase.ps1 -FromProcessEnv`; chay Backend `java -jar` tren cong ngau nhien.
5. `Test-Api.ps1 -Embedded`: dang nhap OWNER test, chay cac suite API theo thu tu (LastOwner cuoi cung vi pha huy).
6. Finally (ke ca khi loi): dung dung Backend cua lan chay, luu log da che bi mat, xoa container, khoi phuc bien moi truong, hash V1-V3 (sau).

Bao cao: `ops\reports\<runId>\test-report.json`, `junit.xml`, `backend.log` (da che secret).

## 3. Doi chieu 10 yeu cau bat buoc

| # | Cach dap ung |
|---|---|
| 1 | runId rieng; container gan nhan runId/PID; cleanup chi dong vao tai nguyen cua chinh lan chay; don rac cu chi khi `-CleanupStale` |
| 2 | Backend E2E cong ngau nhien (loai 80, 5432, 5434, 8080, 8081) |
| 3 | CI dung MOT job (jar, JUnit o lai cung may); chi dung artifact de tai bao cao |
| 4 | `-SkipBuild` kiem dau build theo hash noi dung: nguon, jar, JUnit; lech -> FAIL |
| 5 | `-MinUnitTests 150` la muc toi thieu, khong gioi han tren |
| 6 | Mat khau qua env/env-file tam; `Hide-Secrets` che secret va JWT trong exception, log, bao cao |
| 7 | Throttle: tai khoan rieng, 5 lan sai, lan 6 = 429 + Retry-After; nguong IP nang len 10000 chi cho Backend E2E; khong cho 15 phut |
| 8 | Thu muc bao cao theo runId |
| 9 | Hash V1-V3 kiem truoc va sau trong `finally` |
| 10 | Xem muc 5 (kiem tra cleanup, ma thoat, timeout, chay lap) |

## 4. Danh sach test (so luong)

| Suite | Test | Noi dung chinh |
|---|---|---|
| Migration | 2 | hash V1-V3, file ton tai |
| Unit | 6 (+150 dong import tu Gradle) | tong >= 150, 0 fail/skip, du lop test |
| Auth | 14 | login, 401, JWT, /me, token gia, doi mat khau, throttle 429 |
| Users | 11 | CRUD, 403, doi vai tro, khoa/mo, reset mat khau |
| Catalog | 24 | locations, suppliers, SKU, units, race, ky tu dac biet |
| Validation | 12 | 400/401/403/404/405/415/422, requestId, khong ro ri noi bo |
| Audit | 14 | so dong audit, no-op, quyen role app, toan ven, Flyway |
| LastOwner | 7 | OWNER cuoi (409), dua dong thoi khoa/ha vai tro |

Tieu chi nghiem thu: `KET QUA: PASS`, ma thoat 0, 0 FAIL, 0 SKIP, >= 150 test Gradle PASS, hash V1-V3 khop truoc va sau, khong con container `smartinv-e2e-*` / tien trinh Backend E2E sau khi chay, bao cao khong chua secret.

## 5. Kiem tra thu cong cac kich ban loi (can chay tren Windows)

- Cleanup: `docker ps -a --filter label=smartinv-e2e=1` phai rong sau moi lan chay (ke ca khi FAIL).
- Chay lap: chay `.\ops\Test-All.ps1` hai lan lien tiep, ca hai PASS.
- Ma thoat: `.\ops\Test-All.ps1; $LASTEXITCODE`; thu `-Suite Auth` (0 khi PASS), thu `-Suite Sai` (khac 0).
- Timeout: `-HealthTimeoutSeconds 1` phai FAIL, don dep sach.
- Stale: `.\ops\Test-All.ps1 -SkipBuild` sau khi sua mot file `.kt` phai FAIL (dau build lech).
- Song song voi Backend dev 8081: van chay, 8081 khong bi dong vao.

## 6. File

Moi: `ops/Test-All.ps1`, `ops/Test-Api.ps1`, `ops/New-BuildStamp.ps1`, `ops/tests/{TestKit,BuildStamp,E2eEnv}.ps1`, `ops/tests/{Migration,Unit,Auth,Users,Catalog,Validation,Audit,LastOwner}.Tests.ps1`, `.github/workflows/ci.yml`, `docs/09_...md`.
Sua: `ops/Initialize-DevDatabase.ps1` (them `-FromProcessEnv`), `ops/Verify-MigrationHashes.ps1` (duong dan portable), `.gitignore` (`ops/reports/`), `PROJECT_PROGRESS.md`, `docs/04` (muc 16).
Khong co V4; V1/V2/V3 khong doi.

## 7. Da chay va chua chay

| Hang muc | Trang thai |
|---|---|
| Kiem cu phap toan bo script (PowerShell 7 parser) | DA CHAY, 0 loi |
| TestKit + 6 suite API voi server HTTP gia (Python): 83 test, bao cao JSON/JUnit khong ro ri secret | DA CHAY. 65 PASS; 1 FAIL do server gia (GET /api/auth/login tra 404 thay vi 405); 17 SKIP do khong co DB |
| Windows PowerShell 5.1 (chi chay duoc PS 7 tren Linux) | CHUA CHAY |
| Docker container, Gradle build, Backend that, kiem tra DB (Audit, LastOwner DB) | CHUA CHAY |
| Test-All.ps1 end-to-end, cleanup, timeout, -SkipBuild | CHUA CHAY |
| GitHub Actions | CHUA CHAY (chi biet ket qua sau push dau tien) |

## 8. Gioi han / rui ro luc chay dau

Cac gia dinh chua xac nhan voi Backend that co the gay FAIL o lan dau: ma 404/405 cho duong khong co, hanh vi X-Request-Id, noi dung loi "permission denied" cua psql, `Start-Process` tren PS 5.1. Gui ket qua (hoac `junit.xml`) de sua tiep; khong sua san pham de cho test qua.
