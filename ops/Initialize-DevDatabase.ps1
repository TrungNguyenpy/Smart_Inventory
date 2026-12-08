#requires -Version 5.1
<#
 Provisioning database development trong container Docker (mac dinh smart-inv-pg, port 5434), CHAY LAI AN TOAN:
  - KHONG xoa/ghi de database nao; KHONG dung toi smartinv, smartinv_test, smartinv_upgrade.
  - Role da ton tai thi KHONG doi mat khau.
  - smartinv_owner: tao LOGIN, NOCREATEROLE (khong cap CREATEROLE thuong truc). Neu da co CREATEROLE chi canh bao.
  - smartinv_app: tao NOLOGIN truoc, roi bat LOGIN + dat mat khau chi khi role chua LOGIN va chua co mat khau.
  - Database (mac dinh smartinv_dev) thuoc smartinv_owner; thu CONNECT/TEMPORARY cua PUBLIC chi tren database nay; cap CONNECT cho smartinv_app.
 Mat khau doc tu .env.local va chuyen qua stdin cua psql (khong nam trong tham so dong lenh/danh sach tien trinh, khong in ra man hinh).
 Luu y: mat khau nam trong cau lenh SQL; neu may chu bat log_statement=all thi log cua may chu se chua no (chi la may development).
#>
param([switch]$FromProcessEnv)   # Dung boi ops\Test-All.ps1: lay cau hinh tu bien moi truong cua tien trinh, KHONG doc .env.local
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'Common.ps1')
Assert-Command docker
if (-not $FromProcessEnv) { Import-EnvLocal }

$container = Get-RequiredEnv 'SI_PG_CONTAINER'
$admin = Get-RequiredEnv 'SI_PG_ADMIN_USER'
$dbName = Get-RequiredEnv 'SI_DB_NAME'
$owner = Get-RequiredEnv 'SI_DB_FLYWAY_USER'
$app = Get-RequiredEnv 'SI_DB_APP_USER'
$ownerPw = Get-RequiredEnv 'SI_DB_FLYWAY_PASSWORD'
$appPw = Get-RequiredEnv 'SI_DB_APP_PASSWORD'

foreach ($n in @($dbName, $owner, $app, $admin)) {
    if ($n -notmatch '^[a-z_][a-z0-9_]{0,62}$') { throw "Ten khong hop le (chi a-z, 0-9, _): $n" }
}
if (@('smartinv', 'smartinv_test', 'smartinv_upgrade', 'postgres', 'template0', 'template1') -contains $dbName) {
    throw "Tu choi: $dbName la database khong duoc phep tac dong."
}
if ($owner -ne 'smartinv_owner' -or $app -ne 'smartinv_app') {
    throw 'V3 yeu cau ten role smartinv_owner va smartinv_app. Khong doi SI_DB_FLYWAY_USER / SI_DB_APP_USER.'
}
foreach ($pw in @($ownerPw, $appPw)) {
    if ($pw -notmatch '^[\x21-\x7E]{16,}$') { throw 'Mat khau phai co it nhat 16 ky tu ASCII in duoc, khong chua khoang trang.' }
}
if ($ownerPw -eq $appPw) { throw 'Mat khau owner va app phai khac nhau.' }

function ConvertTo-SqlLiteral([string]$s) { return "'" + $s.Replace("'", "''") + "'" }

function Invoke-Psql {
    param([string]$Sql, [string]$Db = 'postgres')
    $saved = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    try {
        $out = $Sql | & docker exec -i $container psql -U $admin -d $Db -v ON_ERROR_STOP=1 -q -t -A
        $code = $LASTEXITCODE
    } finally { $ErrorActionPreference = $saved }
    if ($code -ne 0) { throw "psql that bai (ma thoat $code)." }
    return $out
}

$running = (& docker inspect -f '{{.State.Running}}' $container)
if ($LASTEXITCODE -ne 0 -or $running.Trim() -ne 'true') { throw "Container $container khong chay. Chay: docker start $container" }

# 1. Role (khong doi mat khau role da ton tai)
$ownerLit = ConvertTo-SqlLiteral $ownerPw
$appLit = ConvertTo-SqlLiteral $appPw
$roleSql = @"
SET client_min_messages = warning;
DO `$do`$
DECLARE r pg_roles%ROWTYPE; has_pw boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'smartinv_owner') THEN
    CREATE ROLE smartinv_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD $ownerLit;
  END IF;
  SELECT * INTO r FROM pg_roles WHERE rolname = 'smartinv_app';
  IF NOT FOUND THEN
    CREATE ROLE smartinv_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    SELECT * INTO r FROM pg_roles WHERE rolname = 'smartinv_app';
  END IF;
  IF NOT r.rolcanlogin THEN
    SELECT rolpassword IS NOT NULL INTO has_pw FROM pg_authid WHERE rolname = 'smartinv_app';
    IF has_pw THEN
      ALTER ROLE smartinv_app LOGIN;                       -- giu nguyen mat khau da co
    ELSE
      ALTER ROLE smartinv_app LOGIN PASSWORD $appLit;
    END IF;
  END IF;
END `$do`$;
SELECT 'owner_createrole=' || rolcreaterole FROM pg_roles WHERE rolname = 'smartinv_owner';
"@
$status = Invoke-Psql -Sql $roleSql
if ($status -match 'owner_createrole=true') {
    Write-Warning 'smartinv_owner dang co CREATEROLE. Khong tu thu hoi. Neu khong can, quan tri vien chay: ALTER ROLE smartinv_owner NOCREATEROLE;'
}
Write-Host 'Role smartinv_owner / smartinv_app san sang (mat khau role da ton tai khong bi doi).'

# 2. Database
$dbOwner = Invoke-Psql -Sql "SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname = '$dbName';"
if ([string]::IsNullOrWhiteSpace($dbOwner)) {
    Invoke-Psql -Sql "CREATE DATABASE $dbName OWNER smartinv_owner;" | Out-Null
    Write-Host "Da tao database $dbName (owner smartinv_owner)."
} elseif ($dbOwner.Trim() -ne 'smartinv_owner') {
    throw "Database $dbName da ton tai nhung thuoc '$($dbOwner.Trim())', khong phai smartinv_owner. Dung lai, khong thay doi."
} else {
    Write-Host "Database $dbName da ton tai (owner smartinv_owner), giu nguyen du lieu."
}

# 3. Quyen cap database: chi tren database nay
Invoke-Psql -Db 'postgres' -Sql "REVOKE CONNECT, TEMPORARY ON DATABASE $dbName FROM PUBLIC; GRANT CONNECT ON DATABASE $dbName TO smartinv_app;" | Out-Null
Write-Host "Da thu CONNECT/TEMPORARY cua PUBLIC va cap CONNECT cho smartinv_app tren $dbName (database khac khong bi dong toi)."
Write-Host 'Xong. Buoc tiep theo: ops\Start-Backend.ps1 (Flyway se chay V1, V2, V3 bang smartinv_owner).'
