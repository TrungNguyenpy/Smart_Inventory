-- Chạy trên DB trống đã áp V1. Dừng ngay khi có lỗi.
\set ON_ERROR_STOP on
\set QUIET on
CREATE FUNCTION t_err(p_sql text, p_state text, p_name text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = p_state THEN RAISE NOTICE 'PASS %', p_name; RETURN; END IF;
    RAISE EXCEPTION 'FAIL %: mã % (%)', p_name, SQLSTATE, SQLERRM;
  END;
  RAISE EXCEPTION 'FAIL %: không có lỗi', p_name;
END $$;
CREATE FUNCTION t_ok(p boolean, p_name text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p IS NOT TRUE THEN RAISE EXCEPTION 'FAIL %', p_name; END IF;
  RAISE NOTICE 'PASS %', p_name;
END $$;
-- Như t_err nhưng kiểm cả thông báo, để biết đúng nguyên nhân bị từ chối
CREATE FUNCTION t_why(p_sql text, p_state text, p_msg text, p_name text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = p_state AND strpos(SQLERRM, p_msg) > 0 THEN RAISE NOTICE 'PASS %', p_name; RETURN; END IF;
    RAISE EXCEPTION 'FAIL %: mã % (%)', p_name, SQLSTATE, SQLERRM;
  END;
  RAISE EXCEPTION 'FAIL %: không có lỗi', p_name;
END $$;
CREATE FUNCTION t_count(p_doc bigint, p_lot bigint, p_user bigint, p_qty bigint) RETURNS bigint LANGUAGE sql AS
$$ SELECT record_stocktake_count(p_doc, p_lot, p_user, p_qty, gen_random_uuid()) $$;
-- Tạo phiếu 1 dòng, trả id
CREATE FUNCTION t_doc(p_type text, p_user bigint, p_qty numeric, p_ago interval DEFAULT '0', p_lot bigint DEFAULT 1)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE v bigint;
BEGIN
  INSERT INTO documents(doc_type, location_id, occurred_at, created_by, reason)
  VALUES (p_type, 1, clock_timestamp() - p_ago, p_user, 'test') RETURNING id INTO v;
  INSERT INTO document_lines(document_id, sku_id, lot_id, unit_id, entered_qty, factor_snapshot, base_qty)
  VALUES (v, 1, p_lot, 1, p_qty, 1000, p_qty * 1000);
  RETURN v;
END $$;
CREATE FUNCTION t_post(p_doc bigint, p_user bigint) RETURNS bigint LANGUAGE sql AS
$$ SELECT post_document(p_doc, p_user, gen_random_uuid(), 'h') $$;
CREATE FUNCTION t_bal() RETURNS bigint LANGUAGE sql AS
$$ SELECT quantity FROM stock_balances WHERE lot_id = 1 $$;

-- users: 1 owner, 2 manager, 3 staff, 4 manager
INSERT INTO app_users(username, password_hash, full_name, role) VALUES
 ('o','x','Owner','OWNER'),('m','x','Mgr','MANAGER'),('s','x','Staff','STAFF'),('m2','x','Mgr2','MANAGER');
INSERT INTO skus(code,name,base_unit,track_expiry) VALUES ('MILK','Sữa tươi','ml',true);
INSERT INTO sku_units(sku_id,code,factor) VALUES (1,'l',1000);
INSERT INTO lots(sku_id,lot_code,expiry_date) VALUES (1,'A',current_date+30),(1,'OLD',current_date-10);

-- Nhập 10 l, backdate 1 giờ bởi manager
SELECT t_doc('RECEIPT',2,10,'1 hour') AS r \gset
SELECT post_document(:r,2,'00000000-0000-0000-0000-000000000001','h1');
SELECT t_ok(t_bal()=10000, 'nhập quy đổi đúng');
SELECT post_document(:r,2,'00000000-0000-0000-0000-000000000001','h1');
SELECT t_ok(t_bal()=10000 AND (SELECT count(*) FROM stock_movements)=1, 'idempotent khi gửi lại');
SELECT t_err(format($q$SELECT post_document(%s,2,'00000000-0000-0000-0000-000000000001','KHAC')$q$,:r),'SI409','cùng request_id khác nội dung');

SELECT t_err('UPDATE stock_movements SET qty_delta=1','SI001','sổ cái không UPDATE');
SELECT t_err('DELETE FROM stock_movements','SI001','sổ cái không DELETE');
SELECT t_err('TRUNCATE stock_movements','SI001','sổ cái không TRUNCATE');
SELECT t_err('UPDATE stock_balances SET quantity=0','SI001','không sửa số dư trực tiếp');
SELECT t_err(format('UPDATE documents SET reason=''x'' WHERE id=%s',:r),'SI001','phiếu đã ghi sổ bất biến');
SELECT t_err(format('DELETE FROM document_lines WHERE document_id=%s',:r),'SI001','dòng đã ghi sổ bất biến');

SELECT t_err('SELECT t_post(t_doc(''ISSUE'',3,11),3)','23514','chặn xuất âm');
SELECT t_err('SELECT t_doc(''ISSUE'',3,0.0000001)','23514','chặn số lượng không hợp lệ');
SELECT t_err('SELECT t_doc(''ISSUE'',3,0.0005)','23514','chặn quy đổi ra số lẻ');
SELECT t_err('SELECT t_post(t_doc(''ISSUE'',3,1,''0'',2),3)','SI004','chặn xuất lô hết hạn');
SELECT t_why('SELECT t_post(t_doc(''ISSUE'',3,1,''1 hour''),3)','SI002','Ghi lùi cần MANAGER','STAFF không ghi lùi');
SELECT t_err('SELECT t_post(t_doc(''ISSUE'',2,1,''49 hours''),2)','SI003','quá 48 giờ');
SELECT t_err('SELECT t_post(t_doc(''ISSUE'',2,1,''-1 hour''),2)','SI003','occurred_at tương lai');
INSERT INTO documents(doc_type,location_id,occurred_at,created_at,created_by) VALUES ('ISSUE',1,now(),'2000-01-01',3);
SELECT t_ok((SELECT min(created_at) FROM documents) > '2020-01-01', 'created_at do hệ thống đặt');

-- Đảo phiếu
SELECT t_doc('ISSUE',3,2) AS i \gset
SELECT t_post(:i,3);
INSERT INTO documents(doc_type,location_id,occurred_at,created_by,reason,reverses_document_id)
VALUES ('REVERSAL',1,now(),2,'sai',:i) RETURNING id AS v \gset
SELECT t_why(format('SELECT t_post(%s,3)',:v),'SI002','Cần MANAGER','STAFF không duyệt đảo');
SELECT t_why(format('SELECT t_post(%s,2)',:v),'SI002','Người yêu cầu đảo','không tự duyệt yêu cầu đảo');
SELECT t_err(format('UPDATE documents SET status=''REVERSED'' WHERE id=%s',:i),'SI001','không đánh dấu REVERSED tay');
SELECT t_post(:v,4);
SELECT t_ok(t_bal()=10000 AND (SELECT status FROM documents WHERE id=:i)='REVERSED', 'đảo phiếu trả tồn');
SELECT t_ok(NOT EXISTS (SELECT 1 FROM v_daily_consumption), 'phiếu đã đảo không tính vào d');

-- Kiểm kê: đếm 9 l, sau đó xuất 1 l, duyệt vẫn đúng
SELECT t_doc('ISSUE',3,1) AS before_count \gset
SELECT t_post(:before_count,3);
INSERT INTO documents(doc_type,location_id,occurred_at,created_by,reason) VALUES ('STOCKTAKE',1,now(),2,'tuần') RETURNING id AS s \gset
SELECT t_count(:s,1,3,8500);
SELECT t_post(t_doc('ISSUE',3,1),3);
SELECT t_why(format('SELECT t_post(%s,3)',:s),'SI002','Cần MANAGER','STAFF không duyệt kiểm kê (đợt đã đếm)');
SELECT t_post(:s,2);
SELECT t_ok(t_bal()=7500, 'kiểm kê cộng chênh lệch, không ghi đè phiếu sau lúc đếm');
SELECT t_err('SELECT t_post(t_doc(''ISSUE'',2,1,''10 minutes''),2)','SI003','chặn occurred_at trước mốc kiểm kê');
INSERT INTO documents(doc_type,location_id,occurred_at,created_by,reason,reverses_document_id)
VALUES ('REVERSAL',1,now(),2,'sai',:before_count) RETURNING id AS v2 \gset
SELECT t_err(format('SELECT t_post(%s,4)',:v2),'SI005','chặn đảo phiếu có trước kiểm kê');

-- Phiếu ghi lùi chen vào trước lúc đếm của đợt đang chờ duyệt
INSERT INTO documents(doc_type,location_id,occurred_at,created_by,reason) VALUES ('STOCKTAKE',1,now(),2,'t2') RETURNING id AS s2 \gset
SELECT t_count(:s2,1,3,7000);
SELECT t_post(t_doc('ISSUE',2,0.5,(SELECT clock_timestamp()-max(posted_at)-interval '1 microsecond' FROM documents WHERE id=:s2 OR id=:s)),2) \gset late_
SELECT t_err(format('SELECT t_post(%s,4)',:s2),'SI005','biến động hồi tố sau khi đếm -> đếm lại');

-- Quy tắc duyệt. Dùng SKU riêng và ROLLBACK để không đổi dữ liệu cho test sau.
-- users: 1 owner, 2 manager, 3 staff, 4 manager
BEGIN;
INSERT INTO skus(code,name,base_unit,track_expiry) VALUES ('APPR','Test duyệt','ml',false) RETURNING id AS ak \gset
INSERT INTO sku_units(sku_id,code,factor) VALUES (:ak,'ml',1) RETURNING id AS au \gset
INSERT INTO lots(sku_id,lot_code) VALUES (:ak,'A') RETURNING id AS al \gset

-- Phiếu gốc: manager 2 tạo, manager 4 ghi sổ
INSERT INTO documents(doc_type,location_id,occurred_at,created_by) VALUES ('RECEIPT',1,clock_timestamp(),2) RETURNING id AS r1 \gset
INSERT INTO document_lines(document_id,sku_id,lot_id,unit_id,entered_qty,factor_snapshot,base_qty) VALUES (:r1,:ak,:al,:au,100,1,100);
SELECT t_post(:r1,4);
-- Owner 1 yêu cầu đảo
INSERT INTO documents(doc_type,location_id,occurred_at,created_by,reason,reverses_document_id)
VALUES ('REVERSAL',1,now(),1,'sai',:r1) RETURNING id AS rv \gset
SELECT t_why(format('SELECT t_post(%s,1)',:rv),'SI002','Người yêu cầu đảo','người yêu cầu đảo không được tự duyệt');
SAVEPOINT a;
SELECT t_post(:rv,2);
SELECT t_ok((SELECT status FROM documents WHERE id=:r1)='REVERSED', 'người tạo phiếu gốc được duyệt đảo');
ROLLBACK TO a;
SELECT t_post(:rv,4);
SELECT t_ok((SELECT status FROM documents WHERE id=:r1)='REVERSED', 'người ghi sổ phiếu gốc được duyệt đảo');

-- Manager 2 tạo đợt, manager 4 trực tiếp đếm
INSERT INTO documents(doc_type,location_id,occurred_at,created_by,reason) VALUES ('STOCKTAKE',1,now(),2,'duyệt') RETURNING id AS st \gset
SELECT t_count(:st,:al,4,5);
SELECT t_why(format('SELECT t_post(%s,4)',:st),'SI002','đã trực tiếp đếm','MANAGER đã đếm không được tự duyệt');
SELECT t_why(format('SELECT t_post(%s,3)',:st),'SI002','Cần MANAGER','STAFF không duyệt kiểm kê');
SELECT t_post(:st,2);
SELECT t_ok((SELECT status FROM documents WHERE id=:st)='POSTED', 'người tạo đợt không đếm được duyệt');
ROLLBACK;

-- Lịch sử người đếm. SKU riêng, ROLLBACK ở cuối.
BEGIN;
INSERT INTO app_users(username,password_hash,full_name,role) VALUES ('m3','x','Mgr3','MANAGER') RETURNING id AS m3 \gset
INSERT INTO skus(code,name,base_unit,track_expiry) VALUES ('HIST','Test lịch sử','ml',false) RETURNING id AS hk \gset
INSERT INTO sku_units(sku_id,code,factor) VALUES (:hk,'ml',1) RETURNING id AS hu \gset
INSERT INTO lots(sku_id,lot_code) VALUES (:hk,'A') RETURNING id AS la \gset
INSERT INTO lots(sku_id,lot_code) VALUES (:hk,'B') RETURNING id AS lb \gset
INSERT INTO lots(sku_id,lot_code) VALUES (:hk,'C') RETURNING id AS lc \gset
INSERT INTO documents(doc_type,location_id,occurred_at,created_by,reason) VALUES ('STOCKTAKE',1,now(),2,'h') RETURNING id AS h \gset

-- MANAGER 4 đếm, đếm lại cùng số
SELECT record_stocktake_count(:h,:la,4,10,'00000000-0000-0000-0000-0000000000c1') AS line \gset
SELECT counted_at AS at1 FROM stocktake_lines WHERE id=:line \gset
SELECT t_count(:h,:la,4,10);
SELECT t_ok((SELECT count(*) FROM stocktake_count_history WHERE line_id=:line AND counted_by=4)=2, 'đếm lại cùng số vẫn ghi lịch sử');
SELECT t_ok((SELECT counted_at > :'at1' FROM stocktake_lines WHERE id=:line), 'đếm lại cùng số chụp lại counted_at');
SELECT t_why(format('SELECT t_post(%s,4)',:h),'SI002','đã trực tiếp đếm','MANAGER đếm lại cùng số không được duyệt');

-- request_id
SELECT record_stocktake_count(:h,:la,4,10,'00000000-0000-0000-0000-0000000000c1');
SELECT t_ok((SELECT count(*) FROM stocktake_count_history WHERE line_id=:line)=2, 'gửi lại request đếm không ghi thêm');
SELECT record_stocktake_count(:h,:la,4,10,'00000000-0000-0000-0000-0000000000c1','ghi chú khác');
SELECT t_ok((SELECT note IS NULL FROM stocktake_lines WHERE id=:line)
        AND (SELECT count(*) FROM stocktake_count_history WHERE line_id=:line)=2, 'ghi chú không thuộc idempotency: gửi lại với ghi chú khác không đổi gì');
SELECT t_why(format($q$SELECT record_stocktake_count(%s,%s,3,10,'00000000-0000-0000-0000-0000000000c1')$q$,:h,:la),'SI409','request_id','cùng request_id khác người đếm');
SELECT t_why(format($q$SELECT record_stocktake_count(%s,%s,4,11,'00000000-0000-0000-0000-0000000000c1')$q$,:h,:la),'SI409','request_id','cùng request_id khác số đếm');

-- STAFF 3 ghi đè dòng của 4; MANAGER m3 đếm dòng khác
SELECT t_count(:h,:la,3,12);
SELECT t_count(:h,:lb,:m3,5);
SELECT t_ok((SELECT counted_by FROM stocktake_lines WHERE id=:line)=3, 'dòng hiện người đếm cuối');
SELECT t_why(format('SELECT t_post(%s,4)',:h),'SI002','đã trực tiếp đếm','bị STAFF ghi đè vẫn không được duyệt');
SELECT t_why(format('SELECT t_post(%s,%s)',:h,:m3),'SI002','đã trực tiếp đếm','người đếm dòng khác không được duyệt');
SELECT t_why(format('SELECT t_post(%s,3)',:h),'SI002','Cần MANAGER','STAFF đã đếm bị chặn do vai trò');

-- Bất biến và đường ghi trực tiếp
SELECT t_why('UPDATE stocktake_count_history SET counted_by=1','SI001','bất biến','lịch sử không UPDATE');
SELECT t_why('DELETE FROM stocktake_count_history','SI001','bất biến','lịch sử không DELETE');
SELECT t_why('TRUNCATE stocktake_count_history','SI001','bất biến','lịch sử không TRUNCATE');
SELECT t_why('TRUNCATE stocktake_lines CASCADE','SI001','bất biến','dòng kiểm kê không TRUNCATE');
SELECT t_why(format($q$INSERT INTO stocktake_count_history(document_id,line_id,sku_id,lot_id,counted_by,counted_at,counted_qty,system_qty,request_id)
  VALUES (%s,%s,%s,%s,1,now(),1,0,gen_random_uuid())$q$,:h,:line,:hk,:la),'SI001','trực tiếp','không chèn lịch sử trực tiếp');
SELECT t_why(format('DELETE FROM stocktake_lines WHERE id=%s',:line),'SI001','từng được đếm','không xóa dòng đã đếm');
SELECT t_why(format('UPDATE stocktake_lines SET lot_id=%s WHERE id=%s',:lc,:line),'SI001','từng được đếm','không đổi lô dòng đã đếm');
SELECT t_why(format('UPDATE stocktake_lines SET counted_qty=99 WHERE id=%s',:line),'SI001','record_stocktake_count','không UPDATE số đếm trực tiếp');
SELECT t_why(format('UPDATE stocktake_lines SET counted_by=1 WHERE id=%s',:line),'SI001','record_stocktake_count','không UPDATE người đếm trực tiếp');
SELECT t_why(format('INSERT INTO stocktake_lines(document_id,sku_id,lot_id,counted_qty,counted_by) VALUES (%s,%s,%s,1,1)',:h,:hk,:lc),'SI001','record_stocktake_count','không INSERT số đếm trực tiếp');
UPDATE stocktake_lines SET note='ghi chú' WHERE id=:line;
UPDATE stocktake_lines SET counted_qty=NULL WHERE id=:line;
SELECT t_ok((SELECT count(*) FROM stocktake_count_history WHERE line_id=:line)=3, 'sửa ghi chú, xóa số đếm: lịch sử giữ nguyên');
SELECT t_why(format('DELETE FROM stocktake_lines WHERE id=%s',:line),'SI001','từng được đếm','xóa số đếm rồi vẫn không xóa được dòng');
SELECT t_why(format('SELECT t_post(%s,4)',:h),'SI002','đã trực tiếp đếm','xóa số đếm không giúp né quy tắc');

-- Người tạo đợt (2) không đếm được duyệt
SAVEPOINT p;
SELECT t_post(:h,2);
SELECT t_ok((SELECT status FROM documents WHERE id=:h)='POSTED', 'người tạo đợt không đếm được duyệt');
SELECT t_why(format('SELECT t_count(%s,%s,3,1)',:h,:la),'SI001','phiếu DRAFT','không đếm trên phiếu POSTED');
SELECT t_ok(record_stocktake_count(:h,:la,4,10,'00000000-0000-0000-0000-0000000000c1')=:line, 'gửi lại sau khi đã duyệt trả kết quả cũ');
ROLLBACK TO p;
-- Người ngoài (1) không đếm được duyệt
SELECT t_post(:h,1);
SELECT t_ok((SELECT status FROM documents WHERE id=:h)='POSTED', 'người không tham gia đếm được duyệt');
ROLLBACK TO p;
UPDATE documents SET status='CANCELLED' WHERE id=:h;
SELECT t_why(format('SELECT t_count(%s,%s,3,1)',:h,:la),'SI001','phiếu DRAFT','không đếm trên phiếu CANCELLED');

-- SI005 rồi đếm lại
INSERT INTO documents(doc_type,location_id,occurred_at,created_by,reason) VALUES ('STOCKTAKE',1,now(),2,'h2') RETURNING id AS h2 \gset
INSERT INTO documents(doc_type,location_id,occurred_at,created_by) VALUES ('RECEIPT',1,clock_timestamp(),2) RETURNING id AS rc \gset
INSERT INTO document_lines(document_id,sku_id,lot_id,unit_id,entered_qty,factor_snapshot,base_qty) VALUES (:rc,:hk,:la,:hu,50,1,50);
SELECT t_count(:h2,:la,3,50) AS l2 \gset
SELECT system_qty AS q1, counted_at AS c1 FROM stocktake_lines WHERE id=:l2 \gset
SELECT t_post(:rc,2);
SELECT t_why(format('SELECT t_post(%s,2)',:h2),'SI005','hồi tố','biến động hồi tố chặn duyệt');
SELECT t_count(:h2,:la,3,50);
SELECT t_ok((SELECT :q1=0 AND system_qty=50 AND counted_at > :'c1' FROM stocktake_lines WHERE id=:l2), 'đếm lại sau SI005 chụp lại tồn và thời điểm');
SELECT t_post(:h2,2);
SELECT t_ok((SELECT status FROM documents WHERE id=:h2)='POSTED', 'duyệt được sau khi đếm lại');
ROLLBACK;

SELECT t_ok(NOT EXISTS (
  SELECT 1 FROM stock_balances b WHERE b.quantity <>
    (SELECT sum(qty_delta) FROM stock_movements m WHERE m.lot_id=b.lot_id AND m.location_id=b.location_id)),
  'số dư khớp sổ cái');
\echo ALL RULE TESTS PASSED
