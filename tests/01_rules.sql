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
SELECT t_err('SELECT t_post(t_doc(''ISSUE'',3,1,''1 hour''),3)','SI002','STAFF không ghi lùi');
SELECT t_err('SELECT t_post(t_doc(''ISSUE'',2,1,''49 hours''),2)','SI003','quá 48 giờ');
SELECT t_err('SELECT t_post(t_doc(''ISSUE'',2,1,''-1 hour''),2)','SI003','occurred_at tương lai');
INSERT INTO documents(doc_type,location_id,occurred_at,created_at,created_by) VALUES ('ISSUE',1,now(),'2000-01-01',3);
SELECT t_ok((SELECT min(created_at) FROM documents) > '2020-01-01', 'created_at do hệ thống đặt');

-- Đảo phiếu
SELECT t_doc('ISSUE',3,2) AS i \gset
SELECT t_post(:i,3);
INSERT INTO documents(doc_type,location_id,occurred_at,created_by,reason,reverses_document_id)
VALUES ('REVERSAL',1,now(),2,'sai',:i) RETURNING id AS v \gset
SELECT t_err(format('SELECT t_post(%s,3)',:v),'SI002','STAFF không duyệt đảo');
SELECT t_err(format('SELECT t_post(%s,2)',:v),'SI002','không tự duyệt yêu cầu đảo');
SELECT t_err(format('UPDATE documents SET status=''REVERSED'' WHERE id=%s',:i),'SI001','không đánh dấu REVERSED tay');
SELECT t_post(:v,4);
SELECT t_ok(t_bal()=10000 AND (SELECT status FROM documents WHERE id=:i)='REVERSED', 'đảo phiếu trả tồn');
SELECT t_ok(NOT EXISTS (SELECT 1 FROM v_daily_consumption), 'phiếu đã đảo không tính vào d');

-- Kiểm kê: đếm 9 l, sau đó xuất 1 l, duyệt vẫn đúng
SELECT t_doc('ISSUE',3,1) AS before_count \gset
SELECT t_post(:before_count,3);
INSERT INTO documents(doc_type,location_id,occurred_at,created_by,reason) VALUES ('STOCKTAKE',1,now(),2,'tuần') RETURNING id AS s \gset
INSERT INTO stocktake_lines(document_id,sku_id,lot_id,counted_qty,counted_by) VALUES (:s,1,1,8500,3);
SELECT t_post(t_doc('ISSUE',3,1),3);
SELECT t_err(format('SELECT t_post(%s,2)',:s),'SI002','không tự duyệt kiểm kê mình tạo');
SELECT t_post(:s,4);
SELECT t_ok(t_bal()=7500, 'kiểm kê cộng chênh lệch, không ghi đè phiếu sau lúc đếm');
SELECT t_err('SELECT t_post(t_doc(''ISSUE'',2,1,''10 minutes''),2)','SI003','chặn occurred_at trước mốc kiểm kê');
INSERT INTO documents(doc_type,location_id,occurred_at,created_by,reason,reverses_document_id)
VALUES ('REVERSAL',1,now(),2,'sai',:before_count) RETURNING id AS v2 \gset
SELECT t_err(format('SELECT t_post(%s,4)',:v2),'SI005','chặn đảo phiếu có trước kiểm kê');

-- Phiếu ghi lùi chen vào trước lúc đếm của đợt đang chờ duyệt
INSERT INTO documents(doc_type,location_id,occurred_at,created_by,reason) VALUES ('STOCKTAKE',1,now(),2,'t2') RETURNING id AS s2 \gset
INSERT INTO stocktake_lines(document_id,sku_id,lot_id,counted_qty,counted_by) VALUES (:s2,1,1,7000,3);
SELECT t_post(t_doc('ISSUE',2,0.5,(SELECT clock_timestamp()-max(posted_at)-interval '1 microsecond' FROM documents WHERE id=:s2 OR id=:s)),2) \gset late_
SELECT t_err(format('SELECT t_post(%s,4)',:s2),'SI005','biến động hồi tố sau khi đếm -> đếm lại');

SELECT t_ok(NOT EXISTS (
  SELECT 1 FROM stock_balances b WHERE b.quantity <>
    (SELECT sum(qty_delta) FROM stock_movements m WHERE m.lot_id=b.lot_id AND m.location_id=b.location_id)),
  'số dư khớp sổ cái');
\echo ALL RULE TESTS PASSED
