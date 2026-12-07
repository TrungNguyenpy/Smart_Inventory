#!/bin/bash
# Chạy với role smartinv_app trên DB đã áp V1, V2, V3 (nháp). Kiểm tra đường đi đúng và các đường bị chặn.
PORT=${PORT:-5544}; DB=${DB:-smartinv_t}
app() { psql -h /tmp -p $PORT -U smartinv_app -d $DB -v ON_ERROR_STOP=1 -qAt "$@"; }
pass=0; fail=0
ok()  { echo "PASS $1"; pass=$((pass+1)); }
bad() { echo "FAIL $1 :: $2"; fail=$((fail+1)); }
expect_err() { # expect_err <sqlstate> <tên> <sql>
  out=$(app -c "DO \$x\$ BEGIN BEGIN EXECUTE \$q\$ $3 \$q\$; EXCEPTION WHEN OTHERS THEN IF SQLSTATE = '$1' THEN RETURN; END IF; RAISE EXCEPTION 'got % (%)', SQLSTATE, SQLERRM; END; RAISE EXCEPTION 'không có lỗi'; END \$x\$" 2>&1)
  [ $? -eq 0 ] && ok "$2" || bad "$2" "$out"
}
expect_val() { v=$(app -c "$3" 2>&1); [ "$v" = "$1" ] && ok "$2" || bad "$2" "mong $1 nhận $v"; }

# ---------- đường đi đúng (toàn bộ bằng smartinv_app)
app <<'SQL' > /tmp/ids.txt 2>&1 || { echo "FAIL setup"; cat /tmp/ids.txt; exit 1; }
INSERT INTO app_users(username,password_hash,full_name,role) VALUES ('o','x','Owner','OWNER'),('m','x','Mgr','MANAGER'),('s','x','Staff','STAFF'),('m2','x','Mgr2','MANAGER');
INSERT INTO suppliers(name,lead_time_days) VALUES ('NCC A',2);
INSERT INTO skus(code,name,base_unit,track_expiry) VALUES ('MILK','Sữa','ml',false) RETURNING id AS k \gset
INSERT INTO sku_units(sku_id,code,factor) VALUES (:k,'l',1000) RETURNING id AS u \gset
INSERT INTO lots(sku_id,lot_code) VALUES (:k,'A') RETURNING id AS l \gset
-- nhập 10 l (STAFF 3)
INSERT INTO documents(doc_type,location_id,occurred_at,created_by) VALUES ('RECEIPT',1,clock_timestamp(),3) RETURNING id AS r1 \gset
INSERT INTO document_lines(document_id,sku_id,lot_id,unit_id,entered_qty,factor_snapshot,base_qty) VALUES (:r1,:k,:l,:u,10,1000,10000);
SELECT post_document(:r1,3,'00000000-0000-0000-0000-0000000000a1','h1');
SELECT post_document(:r1,3,'00000000-0000-0000-0000-0000000000a1','h1');
-- xuất 3 l
INSERT INTO documents(doc_type,location_id,occurred_at,created_by) VALUES ('ISSUE',1,clock_timestamp(),3) RETURNING id AS i1 \gset
INSERT INTO document_lines(document_id,sku_id,lot_id,unit_id,entered_qty,factor_snapshot,base_qty) VALUES (:i1,:k,:l,:u,3,1000,3000);
SELECT post_document(:i1,3,gen_random_uuid(),'h2');
-- đảo phiếu xuất: MANAGER 2 yêu cầu, MANAGER 4 duyệt
INSERT INTO documents(doc_type,location_id,occurred_at,created_by,reason,reverses_document_id) VALUES ('REVERSAL',1,now(),2,'nhập nhầm',:i1) RETURNING id AS rv \gset
SELECT post_document(:rv,4,gen_random_uuid(),'h3');
-- xuất quá tồn (20 l) -> bị chặn trong DO để script tiếp tục
INSERT INTO documents(doc_type,location_id,occurred_at,created_by) VALUES ('ISSUE',1,clock_timestamp(),3) RETURNING id AS i2 \gset
INSERT INTO document_lines(document_id,sku_id,lot_id,unit_id,entered_qty,factor_snapshot,base_qty) VALUES (:i2,:k,:l,:u,20,1000,20000);
-- hủy phiếu DRAFT
UPDATE documents SET status='CANCELLED' WHERE id=:i2;
-- audit có lý do duyệt
INSERT INTO audit_log(actor_id,action,entity_type,entity_id,detail) VALUES (4,'APPROVE','document',:rv,'{"reason":"ok"}');
-- kiểm kê: STAFF 3 đếm 9 l, MANAGER 4 duyệt
INSERT INTO documents(doc_type,location_id,occurred_at,created_by,reason) VALUES ('STOCKTAKE',1,now(),2,'kiểm định kỳ') RETURNING id AS st \gset
SELECT record_stocktake_count(:st,:l,3,9000,gen_random_uuid(),'ghi chú');
SELECT post_document(:st,4,gen_random_uuid(),'h4');
\echo k=:k l=:l u=:u r1=:r1 i1=:i1 i2=:i2 st=:st
SQL
echo "--- setup output:"; cat /tmp/ids.txt | tail -3
eval $(grep -o 'k=[0-9]* l=[0-9]* u=[0-9]* r1=[0-9]* i1=[0-9]* i2=[0-9]* st=[0-9]*' /tmp/ids.txt | tr ' ' ';')
[ -n "$l" ] && ok "đường đi đúng: nhập, gửi lại, xuất, đảo, hủy DRAFT, audit, đếm và duyệt kiểm kê" || bad "setup" "không lấy được id"
expect_val 9000 "số dư cuối = 9000 (10000 - 3000 + 3000 đảo - 1000 kiểm kê)" "SELECT quantity FROM stock_balances WHERE lot_id=$l"
expect_val 1 "gửi lại cùng request_id không thêm biến động nhập" "SELECT count(*) FROM stock_movements WHERE document_id=$r1"
expect_val CANCELLED "hủy DRAFT" "SELECT status FROM documents WHERE id=$i2"
expect_val REVERSED "phiếu xuất bị đảo" "SELECT status FROM documents WHERE id=$i1"

# ---------- vi phạm nghiệp vụ vẫn do DB chặn khi chạy bằng smartinv_app
expect_err SI001 "INSERT trực tiếp stock_movements bị chặn bởi trigger" "INSERT INTO stock_movements(document_id,location_id,sku_id,lot_id,qty_delta,occurred_at,created_at,created_by) VALUES ($r1,1,$k,$l,1,now(),now(),1)"
expect_err SI001 "UPDATE trực tiếp stock_balances bị chặn bởi trigger" "UPDATE stock_balances SET quantity=1"
expect_err 42501 "UPDATE stock_movements bị từ chối quyền" "UPDATE stock_movements SET qty_delta=1"
expect_err 42501 "DELETE stock_movements bị từ chối quyền" "DELETE FROM stock_movements"
expect_err 42501 "TRUNCATE stock_movements bị từ chối quyền" "TRUNCATE stock_movements"
expect_err 42501 "DELETE audit_log bị từ chối quyền" "DELETE FROM audit_log"
expect_err 42501 "UPDATE audit_log bị từ chối quyền" "UPDATE audit_log SET action='x'"
expect_err 42501 "UPDATE sku_units (hệ số) bị từ chối quyền" "UPDATE sku_units SET factor=1"
expect_err 42501 "DELETE documents bị từ chối quyền" "DELETE FROM documents"
expect_err 42501 "DELETE app_users bị từ chối quyền" "DELETE FROM app_users"
expect_err 42501 "UPDATE stocktake_count_history bị từ chối quyền" "UPDATE stocktake_count_history SET counted_qty=0"
expect_err 42501 "UPDATE locations bị từ chối quyền" "UPDATE locations SET name='x'"
# ---------- không có quyền quản trị
expect_err 42501 "CREATE TABLE trong schema public" "CREATE TABLE x(i int)"
expect_err 42501 "CREATE FUNCTION trong schema public" "CREATE FUNCTION zz() RETURNS int LANGUAGE sql AS 'SELECT 1'"
expect_err 42501 "DROP TABLE (không phải chủ sở hữu)" "DROP TABLE skus"
expect_err 42501 "tắt trigger (không phải chủ sở hữu)" "ALTER TABLE stock_movements DISABLE TRIGGER ALL"
expect_err 42501 "CREATE ROLE" "CREATE ROLE evil"
out=$(app -c 'CREATE DATABASE evil' 2>&1); echo "$out" | grep -q 'permission denied to create database' && ok 'CREATE DATABASE' || bad 'CREATE DATABASE' "$out"
expect_err 42501 "SET ROLE smartinv_owner" "SET ROLE smartinv_owner"
expect_err 42501 "COPY TO PROGRAM" "COPY (SELECT 1) TO PROGRAM 'id'"
expect_err 42501 "pg_read_file" "SELECT pg_read_file('/etc/passwd')"
expect_err 42501 "đọc flyway_schema_history" "SELECT * FROM flyway_schema_history"
# ---------- PUBLIC: function nội bộ không gọi trực tiếp được
expect_err 42501 "EXECUTE guard_document() trực tiếp" "SELECT guard_document()"
expect_err 42501 "EXECUTE apply_movement() trực tiếp" "SELECT apply_movement()"
expect_err 42501 "EXECUTE forbid_change() trực tiếp" "SELECT forbid_change()"

# ---------- bổ sung 3.1: đơn đặt dự kiến + quyền theo cột + hủy/đếm lại
app <<SQL > /tmp/ids2.txt 2>&1 || { echo "FAIL setup2"; cat /tmp/ids2.txt; }
INSERT INTO expected_orders(sku_id,ordered_qty,expected_date,created_by) VALUES ($k,5000,current_date+1,2) RETURNING id AS eo \\gset
INSERT INTO documents(doc_type,location_id,occurred_at,created_by,source_type) VALUES ('RECEIPT',1,clock_timestamp(),3,'MANUAL') RETURNING id AS r2 \\gset
INSERT INTO document_lines(document_id,sku_id,lot_id,unit_id,entered_qty,factor_snapshot,base_qty,expected_order_id) VALUES (:r2,$k,$l,$u,2,1000,2000,:eo);
SELECT post_document(:r2,3,gen_random_uuid(),'h5');
UPDATE expected_orders SET status='CLOSED', expected_date=current_date+2 WHERE id=:eo;
\\echo eo=:eo r2=:r2
SQL
eval $(grep -o 'eo=[0-9]* r2=[0-9]*' /tmp/ids2.txt | tr ' ' ';')
[ -n "$eo" ] && ok "đơn dự kiến: tạo, nhận hàng cộng received_qty, đóng, đổi ngày" || bad "expected_orders flow" "$(cat /tmp/ids2.txt)"
expect_val 2000 "received_qty cập nhật qua post_document" "SELECT received_qty FROM expected_orders WHERE id=$eo"
# đếm lại cùng dòng bằng request mới, rồi hủy một kiểm kê DRAFT khác
app <<SQL > /tmp/ids3.txt 2>&1 || { echo "FAIL setup3"; cat /tmp/ids3.txt; }
INSERT INTO documents(doc_type,location_id,occurred_at,created_by,reason) VALUES ('STOCKTAKE',1,now(),2,'kiểm 2') RETURNING id AS st2 \\gset
SELECT record_stocktake_count(:st2,$l,3,100,gen_random_uuid(),'lần 1');
SELECT record_stocktake_count(:st2,$l,3,200,gen_random_uuid(),'đếm lại');
UPDATE documents SET status='CANCELLED' WHERE id=:st2;
\\echo st2=:st2
SQL
eval $(grep -o 'st2=[0-9]*' /tmp/ids3.txt)
[ -n "$st2" ] && ok "đếm, đếm lại, hủy kiểm kê DRAFT" || bad "stocktake recount" "$(cat /tmp/ids3.txt)"
expect_val 2 "lịch sử đếm giữ cả 2 lần" "SELECT count(*) FROM stocktake_count_history WHERE document_id=$st2"
# quyền theo cột: các cột không được cấp bị từ chối
expect_err 42501 "UPDATE lots bị từ chối" "UPDATE lots SET lot_code='Z'"
expect_err 42501 "UPDATE document_lines bị từ chối" "UPDATE document_lines SET entered_qty=1"
expect_err 42501 "DELETE document_lines bị từ chối" "DELETE FROM document_lines"
expect_err 42501 "DELETE stocktake_lines bị từ chối" "DELETE FROM stocktake_lines"
expect_err 42501 "UPDATE documents.reason bị từ chối (cột không cấp)" "UPDATE documents SET reason='x'"
expect_err 42501 "UPDATE documents.created_by bị từ chối" "UPDATE documents SET created_by=1"
expect_err 42501 "UPDATE expected_orders.ordered_qty bị từ chối" "UPDATE expected_orders SET ordered_qty=1"
expect_err 42501 "UPDATE stock_balances.location_id bị từ chối" "UPDATE stock_balances SET location_id=1"
expect_err 42501 "UPDATE stocktake_lines.system_qty bị từ chối" "UPDATE stocktake_lines SET system_qty=1"
expect_err 42501 "UPDATE idempotency_keys bị từ chối" "UPDATE idempotency_keys SET payload_hash='x'"
expect_err 42501 "UPDATE stocktake_unverifiable/INSERT bị từ chối" "INSERT INTO stocktake_unverifiable SELECT * FROM stocktake_unverifiable"
expect_err 42501 "TRUNCATE documents" "TRUNCATE documents CASCADE"
expect_err 42501 "tạo bảng tạm (TEMP bị thu)" "CREATE TEMP TABLE t(i int)"
expect_err 42501 "SET ROLE pg_read_all_data" "SET ROLE pg_read_all_data"
expect_err 42501 "SET SESSION AUTHORIZATION" "SET SESSION AUTHORIZATION postgres"
expect_err 42501 "ALTER ROLE tự nâng quyền" "ALTER ROLE smartinv_app SUPERUSER"
app -c "GRANT ALL ON stock_movements TO smartinv_app" >/dev/null 2>&1
expect_val f "GRANT cho chính mình không có hiệu lực (DELETE sổ cái vẫn bị chặn)" "SELECT has_table_privilege('smartinv_app','stock_movements','DELETE')"
expect_err 42501 "đọc pg_authid" "SELECT rolpassword FROM pg_authid"
expect_val 0 "không còn nhóm role nào" "SELECT count(*) FROM pg_auth_members WHERE member = 'smartinv_app'::regrole"
expect_val f "không phải superuser" "SELECT rolsuper FROM pg_roles WHERE rolname=current_user"

# ---------- khớp CHÍNH XÁC bảng GRANT đã duyệt (bảng, cột, function, grant option)
EXP_T="app_users:INSERT,SELECT,UPDATE|audit_log:INSERT,SELECT|document_lines:INSERT,SELECT|documents:INSERT,SELECT|expected_orders:INSERT,SELECT|idempotency_keys:INSERT,SELECT|locations:SELECT|lots:INSERT,SELECT|sku_units:INSERT,SELECT|skus:INSERT,SELECT,UPDATE|stock_balances:INSERT,SELECT|stock_movements:INSERT,SELECT|stocktake_count_history:INSERT,SELECT|stocktake_lines:INSERT,SELECT|stocktake_unverifiable:SELECT|suppliers:INSERT,SELECT,UPDATE|v_daily_consumption:SELECT"
ACT_T=$(app -c "SELECT string_agg(t, '|' ORDER BY t) FROM (SELECT table_name||':'||string_agg(DISTINCT privilege_type, ',' ORDER BY privilege_type) AS t FROM information_schema.role_table_grants WHERE grantee='smartinv_app' GROUP BY table_name) x")
[ "$ACT_T" = "$EXP_T" ] && ok "bảng GRANT cấp bảng khớp bản đã duyệt" || bad "GRANT cấp bảng" "$ACT_T"
EXP_C="documents:occurred_at,posted_at,posted_by,posted_txid,status|expected_orders:expected_date,received_qty,status|stock_balances:quantity|stocktake_lines:counted_by,counted_qty,note"
ACT_C=$(app -c "SELECT string_agg(t, '|' ORDER BY t) FROM (SELECT table_name||':'||string_agg(column_name, ',' ORDER BY column_name) AS t FROM information_schema.column_privileges WHERE grantee='smartinv_app' AND privilege_type='UPDATE' AND table_name IN ('documents','expected_orders','stock_balances','stocktake_lines') GROUP BY table_name) x")
[ "$ACT_C" = "$EXP_C" ] && ok "bảng GRANT UPDATE theo cột khớp bản đã duyệt" || bad "GRANT cột" "$ACT_C"
expect_val "fail,post_document,record_stocktake_count,require_draft" "EXECUTE đúng 4 function" "SELECT string_agg(routine_name, ',' ORDER BY routine_name) FROM information_schema.routine_privileges WHERE grantee='smartinv_app'"
expect_val 0 "không quyền nào WITH GRANT OPTION (bảng)" "SELECT count(*) FROM information_schema.role_table_grants WHERE grantee='smartinv_app' AND is_grantable='YES'"
expect_val f "không đọc được flyway_schema_history" "SELECT has_table_privilege('smartinv_app','flyway_schema_history','SELECT')"
expect_val f "không CONNECT WITH GRANT OPTION/CREATE database" "SELECT has_database_privilege('smartinv_app', current_database(), 'CREATE') OR has_database_privilege('smartinv_app', current_database(), 'TEMPORARY')"
echo "TỔNG: $pass PASS, $fail FAIL"; [ $fail -eq 0 ] && echo "ALL V3 SMOKE TESTS PASSED"
