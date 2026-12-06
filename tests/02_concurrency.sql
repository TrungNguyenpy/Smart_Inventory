-- Chạy sau 01_rules.sql, cùng DB. Truyền: -v conn="dbname=... host=... user=... password=..."
\set ON_ERROR_STOP on
\set QUIET on
CREATE EXTENSION IF NOT EXISTS dblink;
SELECT dblink_connect('a', :'conn'), dblink_connect('b', :'conn');
SELECT quantity AS start FROM stock_balances WHERE lot_id=1 \gset

-- Kịch bản 1: hai người cùng xuất gần hết tồn
SELECT t_doc('ISSUE',3,5) AS d1 \gset
SELECT t_doc('ISSUE',3,5) AS d2 \gset
SELECT dblink_exec('a','BEGIN');
SELECT * FROM dblink('a', format('SELECT t_post(%s,3)', :d1)) AS x(id bigint);
SELECT dblink_send_query('b', format('SELECT t_post(%s,3)', :d2));
SELECT pg_sleep(0.5);
SELECT t_ok(dblink_is_busy('b')=1, 'phiên B phải chờ khóa của A');
SELECT dblink_exec('a','COMMIT');
SELECT * FROM dblink_get_result('b', false) AS x(id bigint);
SELECT t_ok(dblink_error_message('b') LIKE '%ck_balance_non_negative%', 'B bị chặn xuất âm');
SELECT t_ok((SELECT quantity FROM stock_balances WHERE lot_id=1) = :start - 5000, 'chỉ trừ một lần');
SELECT t_ok((SELECT status FROM documents WHERE id=:d2)='DRAFT', 'phiếu B còn nguyên DRAFT');
SELECT dblink_disconnect('b'), dblink_connect('b', :'conn');

-- Kịch bản 2: cùng request_id gửi song song
SELECT t_doc('ISSUE',3,1) AS d3 \gset
SELECT dblink_exec('a','BEGIN');
SELECT * FROM dblink('a', format($q$SELECT post_document(%s,3,'00000000-0000-0000-0000-0000000000aa','p')$q$, :d3)) AS x(id bigint);
SELECT dblink_send_query('b', format($q$SELECT post_document(%s,3,'00000000-0000-0000-0000-0000000000aa','p')$q$, :d3));
SELECT pg_sleep(0.5);
SELECT dblink_exec('a','COMMIT');
SELECT t_ok(id = :d3, 'request trùng nhận lại cùng kết quả') FROM dblink_get_result('b') AS x(id bigint);
SELECT t_ok((SELECT count(*) FROM stock_movements WHERE document_id=:d3)=1, 'chỉ một biến động');
SELECT dblink_disconnect('b'), dblink_connect('b', :'conn');

-- Kịch bản 3: hai request_id khác nhau cùng ghi sổ một phiếu
SELECT t_doc('ISSUE',3,0.1) AS d4 \gset
SELECT dblink_exec('a','BEGIN');
SELECT * FROM dblink('a', format('SELECT t_post(%s,3)', :d4)) AS x(id bigint);
SELECT dblink_send_query('b', format('SELECT t_post(%s,3)', :d4));
SELECT pg_sleep(0.5);
SELECT dblink_exec('a','COMMIT');
SELECT * FROM dblink_get_result('b', false) AS x(id bigint);
SELECT t_ok(dblink_error_message('b') LIKE '%DRAFT%', 'không ghi sổ hai lần');

-- Kiểm kê: SKU riêng (dữ liệu được commit)
SELECT dblink_disconnect('b'), dblink_connect('b', :'conn');
INSERT INTO skus(code,name,base_unit,track_expiry) VALUES ('CONC','Test đếm','ml',false) RETURNING id AS ck \gset
INSERT INTO sku_units(sku_id,code,factor) VALUES (:ck,'ml',1) RETURNING id AS cu \gset
INSERT INTO lots(sku_id,lot_code) VALUES (:ck,'A') RETURNING id AS cl \gset
CREATE FUNCTION t_st() RETURNS bigint LANGUAGE sql AS $$
  INSERT INTO documents(doc_type,location_id,occurred_at,created_by,reason)
  VALUES ('STOCKTAKE',1,now(),2,'conc') RETURNING id $$;
CREATE FUNCTION t_in(p_sku bigint, p_lot bigint, p_unit bigint) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE v bigint;
BEGIN
  INSERT INTO documents(doc_type,location_id,occurred_at,created_by)
  VALUES ('RECEIPT',1,clock_timestamp(),2) RETURNING id INTO v;
  INSERT INTO document_lines(document_id,sku_id,lot_id,unit_id,entered_qty,factor_snapshot,base_qty)
  VALUES (v,p_sku,p_lot,p_unit,10,1,10);
  RETURN v;
END $$;

-- Kịch bản 4: đang đếm (chưa commit) thì người đếm xin duyệt
SELECT t_st() AS s1 \gset
SELECT t_count(:s1,:cl,3,0);
SELECT dblink_exec('a','BEGIN');
SELECT * FROM dblink('a', format('SELECT t_count(%s,%s,4,0)', :s1, :cl)) AS x(id bigint);
SELECT dblink_send_query('b', format('SELECT t_post(%s,4)', :s1));
SELECT pg_sleep(0.5);
SELECT t_ok(dblink_is_busy('b')=1, 'duyệt phải chờ lượt đếm đang mở');
SELECT dblink_exec('a','COMMIT');
SELECT * FROM dblink_get_result('b', false) AS x(id bigint);
SELECT t_ok(dblink_error_message('b') LIKE '%đã trực tiếp đếm%', 'duyệt thấy lịch sử vừa commit');
SELECT dblink_disconnect('b'), dblink_connect('b', :'conn');

-- Kịch bản 5: đang duyệt (chưa commit) thì có người đếm
SELECT dblink_exec('a','BEGIN');
SELECT * FROM dblink('a', format('SELECT t_post(%s,2)', :s1)) AS x(id bigint);
SELECT dblink_send_query('b', format('SELECT t_count(%s,%s,3,7)', :s1, :cl));
SELECT pg_sleep(0.5);
SELECT t_ok(dblink_is_busy('b')=1, 'đếm phải chờ lượt duyệt đang mở');
SELECT dblink_exec('a','COMMIT');
SELECT * FROM dblink_get_result('b', false) AS x(id bigint);
SELECT t_ok(dblink_error_message('b') LIKE '%phiếu DRAFT%', 'không đếm chen vào phiếu đã duyệt');
SELECT t_ok((SELECT count(*) FROM stocktake_count_history WHERE document_id=:s1)=2, 'không có lịch sử thừa');
SELECT dblink_disconnect('b'), dblink_connect('b', :'conn');

-- Kịch bản 6: đang ghi sổ nhập (chưa commit) thì đếm
SELECT t_st() AS s2 \gset
SELECT t_in(:ck,:cl,:cu) AS r1 \gset
SELECT dblink_exec('a','BEGIN');
SELECT * FROM dblink('a', format('SELECT t_post(%s,2)', :r1)) AS x(id bigint);
SELECT dblink_send_query('b', format('SELECT t_count(%s,%s,3,10)', :s2, :cl));
SELECT pg_sleep(0.5);
SELECT t_ok(dblink_is_busy('b')=1, 'đếm phải chờ ghi sổ cùng SKU');
SELECT dblink_exec('a','COMMIT');
SELECT * FROM dblink_get_result('b') AS x(id bigint);
SELECT t_ok((SELECT system_qty FROM stocktake_lines WHERE document_id=:s2)=10, 'đếm chụp tồn sau khi ghi sổ xong');
SELECT dblink_disconnect('b'), dblink_connect('b', :'conn');

-- Kịch bản 7: đang đếm (chưa commit) thì ghi sổ nhập
SELECT t_in(:ck,:cl,:cu) AS r2 \gset
SELECT dblink_exec('a','BEGIN');
SELECT * FROM dblink('a', format('SELECT t_count(%s,%s,3,10)', :s2, :cl)) AS x(id bigint);
SELECT dblink_send_query('b', format('SELECT t_post(%s,2)', :r2));
SELECT pg_sleep(0.5);
SELECT t_ok(dblink_is_busy('b')=1, 'ghi sổ phải chờ lượt đếm cùng SKU');
SELECT dblink_exec('a','COMMIT');
SELECT * FROM dblink_get_result('b') AS x(id bigint);
SELECT t_ok((SELECT system_qty FROM stocktake_lines WHERE document_id=:s2)=10
        AND (SELECT quantity FROM stock_balances WHERE lot_id=:cl)=20, 'số chụp là trước khi nhập, tồn sau nhập đúng');
SELECT t_why(format('SELECT t_post(%s,2)', :s2),'SI005','hồi tố','phiếu lập trước lúc đếm, ghi sổ sau: yêu cầu đếm lại');

-- Kịch bản 8: cùng request_id, khác SKU/phiếu, gửi song song
SELECT dblink_disconnect('b'), dblink_connect('b', :'conn');
INSERT INTO skus(code,name,base_unit,track_expiry) VALUES ('CONC2','Test request 2','ml',false) RETURNING id AS k2 \gset
INSERT INTO lots(sku_id,lot_code) VALUES (:k2,'A') RETURNING id AS l2 \gset
INSERT INTO skus(code,name,base_unit,track_expiry) VALUES ('CONC3','Test request 3','ml',false) RETURNING id AS k3 \gset
INSERT INTO lots(sku_id,lot_code) VALUES (:k3,'A') RETURNING id AS l3 \gset
SELECT t_st() AS s3 \gset
SELECT t_st() AS s4 \gset
SELECT dblink_exec('a','BEGIN');
SELECT * FROM dblink('a', format($q$SELECT record_stocktake_count(%s,%s,3,1,'00000000-0000-0000-0000-0000000000dd')$q$, :s3, :l2)) AS x(id bigint);
SELECT dblink_send_query('b', format($q$SELECT record_stocktake_count(%s,%s,3,1,'00000000-0000-0000-0000-0000000000dd')$q$, :s4, :l3));
SELECT pg_sleep(0.5);
SELECT t_ok(dblink_is_busy('b')=1, 'cùng request_id khác SKU: phiên B phải chờ');
SELECT dblink_exec('a','COMMIT');
SELECT * FROM dblink_get_result('b', false) AS x(id bigint);
SELECT t_ok(dblink_error_message('b') LIKE '%request_id đã dùng cho nội dung khác%', 'cùng request_id khác SKU: SI409, không phải 23505');
SELECT t_ok((SELECT count(*) FROM stocktake_count_history WHERE request_id='00000000-0000-0000-0000-0000000000dd')=1, 'chỉ một lịch sử cho request_id');
SELECT dblink_disconnect('b'), dblink_connect('b', :'conn');

-- Kịch bản 9: cùng request_id, cùng nội dung, gửi song song (khác note)
SELECT dblink_exec('a','BEGIN');
SELECT * FROM dblink('a', format($q$SELECT record_stocktake_count(%s,%s,3,1,'00000000-0000-0000-0000-0000000000dd')$q$, :s3, :l2)) AS x(id bigint);
SELECT dblink_send_query('b', format($q$SELECT record_stocktake_count(%s,%s,3,1,'00000000-0000-0000-0000-0000000000dd','ghi chú khác')$q$, :s3, :l2));
SELECT pg_sleep(0.5);
SELECT t_ok(dblink_is_busy('b')=1, 'gửi lại song song: phiên B phải chờ');
SELECT dblink_exec('a','COMMIT');
SELECT t_ok(id = (SELECT id FROM stocktake_lines WHERE document_id=:s3), 'gửi lại song song nhận cùng dòng') FROM dblink_get_result('b') AS x(id bigint);
SELECT t_ok((SELECT note IS NULL FROM stocktake_lines WHERE document_id=:s3), 'ghi chú không thuộc nội dung idempotency, không bị đổi');
SELECT t_ok((SELECT count(*) FROM stocktake_count_history WHERE document_id=:s3)=1, 'gửi lại song song không ghi thêm lịch sử');
SELECT dblink_disconnect('a'), dblink_disconnect('b');
\echo ALL CONCURRENCY TESTS PASSED
