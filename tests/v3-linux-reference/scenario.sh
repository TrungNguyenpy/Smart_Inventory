#!/bin/bash
# scenario.sh <A|B|C> <port> : kịch bản provisioning + áp V1,V2,V3 + smoke bằng smartinv_app
S=$1; PORT=$2; M=/home/claude/si_repo/backend/src/main/resources/db/migration; V3=${V3:-/home/claude/v3work/V3__app_role_and_grants.sql}
A="psql -h /tmp -p $PORT -qAt -v ON_ERROR_STOP=1"
$A -U postgres -d postgres -c "CREATE ROLE smartinv_owner LOGIN" || exit 1
case $S in
 A) # dev: admin tạo sẵn app NOLOGIN; owner KHÔNG có CREATEROLE; database thuộc owner
    $A -U postgres -c "CREATE ROLE smartinv_app NOLOGIN" -c "CREATE DATABASE smartinv_t OWNER smartinv_owner" ;;
 B) # V3 tự tạo role: owner có CREATEROLE (tạm), app chưa tồn tại
    $A -U postgres -c "ALTER ROLE smartinv_owner CREATEROLE" -c "CREATE DATABASE smartinv_t OWNER smartinv_owner" ;;
 C) # kiểu Testcontainers: database do superuser tạo, admin tự thu quyền PUBLIC trước, owner chỉ được CREATE trên schema
    $A -U postgres -c "CREATE ROLE smartinv_app NOLOGIN" -c "CREATE DATABASE smartinv_t"
    $A -U postgres -d smartinv_t -c "REVOKE CONNECT, TEMPORARY ON DATABASE smartinv_t FROM PUBLIC" -c "GRANT CONNECT ON DATABASE smartinv_t TO smartinv_owner, smartinv_app" -c "REVOKE CREATE ON SCHEMA public FROM PUBLIC" -c "GRANT USAGE, CREATE ON SCHEMA public TO smartinv_owner" ;;
esac || exit 1
O="$A -U smartinv_owner -d smartinv_t"
$O -f $M/V1__init.sql >/dev/null || exit 1
$O --single-transaction -f $M/V2__fix_approval_rules.sql >/dev/null 2>&1 || exit 1
$O --single-transaction -f $V3 || { echo "V3 FAILED"; exit 1; }
$A -U postgres -c "ALTER ROLE smartinv_app LOGIN PASSWORD 'x'"
$O -c "CREATE TABLE flyway_schema_history(i int)"
echo "== quyền sau V3: owner CREATEROLE=$($A -U postgres -c "SELECT rolcreaterole FROM pg_roles WHERE rolname='smartinv_owner'")  membership: $($A -U postgres -c "SELECT string_agg(m.roleid::regrole||'<-'||m.member::regrole||' admin='||admin_option||' inherit='||inherit_option||' set='||set_option,',') FROM pg_auth_members m WHERE roleid='smartinv_app'::regrole")"
PORT=$PORT DB=smartinv_t /home/claude/v3work/smoke_as_app.sh
