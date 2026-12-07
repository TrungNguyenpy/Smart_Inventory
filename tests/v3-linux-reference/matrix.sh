#!/bin/bash
# Ma trận lỗi cho V3 trên cluster riêng. Mỗi ca: dựng lại role + database từ template, chạy setup (superuser), chạy V3 bằng smartinv_owner.
PORT=${PORT:-5554}; M=/home/claude/si_repo/backend/src/main/resources/db/migration; V3=${V3:-/home/claude/v3work/V3__app_role_and_grants.sql}
A="psql -h /tmp -p $PORT -qAt"; SU="$A -U postgres -v ON_ERROR_STOP=1"
reset_roles() {
  for d in smartinv_t smartinv_t2; do $SU -d postgres -c "DROP DATABASE IF EXISTS $d" >/dev/null; done
  for r in smartinv_app smartinv_owner grp1 grp2 other_user; do [ $r = smartinv_owner ] || $SU -d postgres -c "DROP ROLE IF EXISTS $r" >/dev/null 2>&1; done
}
# template đã áp V1, V2
reset_roles; $SU -d postgres -c "UPDATE pg_database SET datistemplate=false WHERE datname='si_tpl'" >/dev/null; $SU -d postgres -c "DROP DATABASE IF EXISTS si_tpl" >/dev/null
$SU -d postgres -c "DROP ROLE IF EXISTS smartinv_owner" >/dev/null 2>&1; $SU -d postgres -c "CREATE ROLE smartinv_owner LOGIN" -c "CREATE DATABASE si_tpl OWNER smartinv_owner" >/dev/null || exit 1
O="$A -U smartinv_owner -v ON_ERROR_STOP=1"
$O -d si_tpl -f $M/V1__init.sql >/dev/null && $O -d si_tpl --single-transaction -f $M/V2__fix_approval_rules.sql >/dev/null 2>&1 || { echo "template fail"; exit 1; }
$SU -d postgres -c "ALTER DATABASE si_tpl IS_TEMPLATE true" >/dev/null
pass=0; fail=0
# run_case <tên> <kết quả mong đợi: OK | chuỗi lỗi> <SQL setup cấp cluster (trước khi tạo DB)> <SQL setup trong DB> [owner_createrole=0|1] [db_owner=owner|postgres]
run_case() {
  local name="$1" expect="$2" pre="$3" post="$4" cr="${5:-0}" dbo="${6:-smartinv_owner}"
  reset_roles
  # smartinv_owner luôn tồn tại (sở hữu template): đưa về trạng thái chuẩn, không để thuộc tính ca trước rò sang ca sau
  $SU -d postgres -c "ALTER ROLE smartinv_owner LOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB; ALTER ROLE smartinv_owner RESET ALL" >/dev/null
  [ "$cr" = 1 ] && $SU -d postgres -c "ALTER ROLE smartinv_owner CREATEROLE" >/dev/null
  [ -n "$pre" ] && { $SU -d postgres -c "$pre" >/dev/null 2>/tmp/m_err || { echo "SETUP-ERR $name: $(cat /tmp/m_err)"; fail=$((fail+1)); return; }; }
  $SU -d postgres -c "CREATE DATABASE smartinv_t TEMPLATE si_tpl OWNER $dbo" >/dev/null || { echo "SETUP-ERR db $name"; fail=$((fail+1)); return; }
  if [ "$dbo" != smartinv_owner ]; then # owner không sở hữu DB: admin cấp CREATE trên schema, đồng thời chuyển sở hữu bảng đã có sẵn trong template
    $SU -d smartinv_t -c "REASSIGN OWNED BY postgres TO smartinv_owner" >/dev/null 2>&1; $SU -d smartinv_t -c "GRANT USAGE, CREATE ON SCHEMA public TO smartinv_owner" >/dev/null
  fi
  [ -n "$post" ] && { $SU -d smartinv_t -c "$post" >/dev/null 2>/tmp/m_err || { echo "SETUP-ERR $name: $(cat /tmp/m_err)"; fail=$((fail+1)); return; }; }
  before=$($SU -d smartinv_t -c "SELECT count(*) FROM information_schema.role_table_grants WHERE grantee='smartinv_app'" 2>/dev/null)
  out=$($O -d smartinv_t --single-transaction -f $V3 2>&1); rc=$?
  if [ "$expect" = OK ]; then
    [ $rc -eq 0 ] && { echo "PASS  $name"; pass=$((pass+1)); } || { echo "FAIL  $name (mong OK) :: $(echo "$out"|grep ERROR|head -1)"; fail=$((fail+1)); }
  else
    if [ $rc -ne 0 ] && echo "$out" | grep -qF "$expect"; then echo "PASS  $name -> $(echo "$out"|grep -m1 'ERROR'|cut -c1-170)"; pass=$((pass+1));
    else echo "FAIL  $name (mong lỗi '$expect') rc=$rc :: $(echo "$out"|grep -m1 ERROR)"; fail=$((fail+1)); fi
    # rollback hoàn toàn: không còn quyền nào của app trên bảng (nếu role tồn tại)
    if [ $rc -ne 0 ]; then n=$($SU -d smartinv_t -c "SELECT count(*) FROM information_schema.role_table_grants WHERE grantee='smartinv_app'" 2>/dev/null); [ "${n:-0}" = "${before:-0}" ] || { echo "FAIL  $name: rollback không sạch ($n grants)"; fail=$((fail+1)); }; fi
  fi
}
APP="CREATE ROLE smartinv_app NOLOGIN"
# ---- nhánh tạo / không tạo role
run_case "role chưa có, owner không CREATEROLE" "không có CREATEROLE" "" "" 0
run_case "role chưa có, owner CREATEROLE -> V3 tự tạo" OK "" "" 1
run_case "đã có NOLOGIN sạch, owner không CREATEROLE" OK "$APP" "" 0
# CREATEROLE tự cấp INHERIT+SET cho owner trên role mới (createrole_self_grant) -> chấp nhận
run_case "owner tự cấp inherit khi tạo role (createrole_self_grant)" "có role khác là thành viên" "ALTER ROLE smartinv_owner SET createrole_self_grant='inherit'" "" 1
run_case "owner tự cấp set khi tạo role (createrole_self_grant)" "có role khác là thành viên" "ALTER ROLE smartinv_owner SET createrole_self_grant='set'" "" 1
run_case "owner là thành viên của app với INHERIT TRUE" "có role khác là thành viên" "$APP; GRANT smartinv_app TO smartinv_owner WITH ADMIN OPTION, INHERIT TRUE, SET FALSE" "" 0
run_case "owner là thành viên của app với SET TRUE" "có role khác là thành viên" "$APP; GRANT smartinv_app TO smartinv_owner WITH ADMIN OPTION, INHERIT FALSE, SET TRUE" "" 0
run_case "owner là thành viên của app không ADMIN OPTION (cho phép)" OK "$APP; GRANT smartinv_app TO smartinv_owner WITH ADMIN FALSE, INHERIT FALSE, SET FALSE" "" 0
# ---- thuộc tính quản trị
for attr in SUPERUSER CREATEDB CREATEROLE REPLICATION BYPASSRLS; do
  run_case "app có $attr" "thuộc tính quản trị" "CREATE ROLE smartinv_app NOLOGIN $attr" "" 0; done
# ---- membership của app
run_case "app là thành viên INHERIT TRUE" "không được là thành viên" "$APP; CREATE ROLE grp1; GRANT grp1 TO smartinv_app WITH INHERIT TRUE" "" 0
run_case "app là thành viên INHERIT FALSE (không kế thừa)" "inherit=f" "$APP; CREATE ROLE grp1; GRANT grp1 TO smartinv_app WITH INHERIT FALSE, SET FALSE" "" 0
run_case "app là thành viên chỉ SET" "set=t" "$APP; CREATE ROLE grp1; GRANT grp1 TO smartinv_app WITH INHERIT FALSE, SET TRUE" "" 0
run_case "app thành viên gián tiếp (app->grp1->grp2)" "depth=2" "$APP; CREATE ROLE grp1; CREATE ROLE grp2; GRANT grp1 TO smartinv_app WITH INHERIT FALSE, SET FALSE; GRANT grp2 TO grp1 WITH INHERIT TRUE" "" 0
run_case "app thuộc pg_read_all_data" "pg_read_all_data" "$APP; GRANT pg_read_all_data TO smartinv_app" "" 0
run_case "app thuộc pg_execute_server_program" "pg_execute_server_program" "$APP; GRANT pg_execute_server_program TO smartinv_app" "" 0
run_case "app là thành viên role migration" "smartinv_app -> smartinv_owner" "$APP; GRANT smartinv_owner TO smartinv_app" "" 0
# ---- role khác là thành viên của app
run_case "role lạ là thành viên của app" "có role khác là thành viên" "$APP; CREATE ROLE other_user; GRANT smartinv_app TO other_user" "" 0
run_case "owner là thành viên của app (cho phép)" OK "$APP; GRANT smartinv_app TO smartinv_owner WITH ADMIN OPTION, INHERIT FALSE, SET FALSE" "" 0
# ---- sở hữu
run_case "app sở hữu database" "sở hữu database" "$APP" "ALTER DATABASE smartinv_t OWNER TO smartinv_app" 0
run_case "app sở hữu schema" "schema s_app" "$APP" "CREATE SCHEMA s_app AUTHORIZATION smartinv_app" 0
run_case "app sở hữu bảng" "relation public.x" "$APP" "CREATE TABLE public.x(i int); ALTER TABLE public.x OWNER TO smartinv_app" 0
run_case "app sở hữu function" "function public.f1" "$APP" "CREATE FUNCTION public.f1() RETURNS int LANGUAGE sql AS 'select 1'; ALTER FUNCTION public.f1() OWNER TO smartinv_app" 0
run_case "app sở hữu kiểu enum" "type public.e1" "$APP" "CREATE TYPE public.e1 AS ENUM ('a'); ALTER TYPE public.e1 OWNER TO smartinv_app" 0
# ---- quyền cấp sẵn
run_case "đã có SELECT trên bảng" "SELECT public.skus" "$APP" "GRANT SELECT ON public.skus TO smartinv_app" 0
run_case "đã có quyền theo cột" "column UPDATE public.skus.name" "$APP" "GRANT UPDATE (name) ON public.skus TO smartinv_app" 0
run_case "đã có EXECUTE function" "EXECUTE function public.fail" "$APP" "GRANT EXECUTE ON FUNCTION public.fail(text,text) TO smartinv_app" 0
run_case "đã có CREATE trên schema" "CREATE schema public" "$APP" "GRANT CREATE ON SCHEMA public TO smartinv_app" 0
run_case "đã có USAGE trên schema WITH GRANT OPTION" "USAGE schema public" "$APP" "GRANT USAGE ON SCHEMA public TO smartinv_app WITH GRANT OPTION" 0
run_case "đã có CONNECT trên database WITH GRANT OPTION" "CONNECT database smartinv_t" "$APP" "GRANT CONNECT ON DATABASE smartinv_t TO smartinv_app WITH GRANT OPTION" 0
run_case "đã có USAGE trên schema (cho phép)" OK "$APP" "GRANT USAGE ON SCHEMA public TO smartinv_app" 0
run_case "đã có CREATE trên database" "CREATE database smartinv_t" "$APP" "GRANT CREATE ON DATABASE smartinv_t TO smartinv_app" 0
run_case "đã có TEMPORARY trên database" "TEMPORARY database smartinv_t" "$APP" "GRANT TEMPORARY ON DATABASE smartinv_t TO smartinv_app" 0
run_case "đã có CONNECT trên database (cho phép)" OK "$APP" "GRANT CONNECT ON DATABASE smartinv_t TO smartinv_app" 0
# ---- default ACL, cấu hình role
run_case "default privileges của app" "ALTER DEFAULT PRIVILEGES" "$APP" "ALTER DEFAULT PRIVILEGES FOR ROLE smartinv_app IN SCHEMA public GRANT SELECT ON TABLES TO PUBLIC" 0
run_case "default privileges cấp cho app" "ALTER DEFAULT PRIVILEGES" "$APP" "ALTER DEFAULT PRIVILEGES FOR ROLE smartinv_owner IN SCHEMA public GRANT SELECT ON TABLES TO smartinv_app" 0
run_case "ALTER ROLE app SET search_path" "cấu hình riêng" "$APP; ALTER ROLE smartinv_app SET search_path = pg_temp, public" "" 0
# ---- database-level
run_case "owner không sở hữu DB, PUBLIC còn CONNECT/TEMP" "PUBLIC vẫn có CONNECT/TEMPORARY" "$APP" "" 0 postgres
run_case "owner không sở hữu DB, admin đã thu quyền sẵn" OK "$APP" "REVOKE CONNECT, TEMPORARY ON DATABASE smartinv_t FROM PUBLIC; GRANT CONNECT ON DATABASE smartinv_t TO smartinv_app, smartinv_owner; REVOKE CREATE ON SCHEMA public FROM PUBLIC" 0 postgres
run_case "owner không sở hữu DB, thu PUBLIC nhưng quên GRANT CONNECT app" "chưa có CONNECT" "$APP" "REVOKE CONNECT, TEMPORARY ON DATABASE smartinv_t FROM PUBLIC; GRANT CONNECT ON DATABASE smartinv_t TO smartinv_owner; REVOKE CREATE ON SCHEMA public FROM PUBLIC" 0 postgres
run_case "owner không sở hữu schema, PUBLIC còn CREATE schema" "PUBLIC vẫn có CREATE trên schema" "$APP" "REVOKE CONNECT, TEMPORARY ON DATABASE smartinv_t FROM PUBLIC; GRANT CONNECT ON DATABASE smartinv_t TO smartinv_app, smartinv_owner; GRANT CREATE ON SCHEMA public TO PUBLIC" 0 postgres
echo "MATRIX: $pass PASS, $fail FAIL"
