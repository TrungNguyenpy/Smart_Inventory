-- Chạy SAU khi áp V2 lên DB đã chạy 03_upgrade_seed.sql.
\set ON_ERROR_STOP on
\set QUIET on
CREATE FUNCTION t_ok(p boolean, p_name text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p IS NOT TRUE THEN RAISE EXCEPTION 'FAIL %', p_name; END IF;
  RAISE NOTICE 'PASS %', p_name;
END $$;
CREATE FUNCTION t_why(p_sql text, p_state text, p_msg text, p_name text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = p_state AND strpos(SQLERRM, p_msg) > 0 THEN RAISE NOTICE 'PASS %', p_name; RETURN; END IF;
    RAISE EXCEPTION 'FAIL %: mã % (%)', p_name, SQLSTATE, SQLERRM;
  END;
  RAISE EXCEPTION 'FAIL %: không có lỗi', p_name;
END $$;
SELECT t_ok(NOT EXISTS (
  (SELECT * FROM t_before) EXCEPT
  (SELECT 'doc', to_jsonb(d) FROM documents d UNION ALL SELECT 'line', to_jsonb(l) FROM stocktake_lines l
   UNION ALL SELECT 'mov', to_jsonb(m) FROM stock_movements m UNION ALL SELECT 'bal', to_jsonb(b) FROM stock_balances b)),
  'dữ liệu V1 không bị sửa hay xóa');
SELECT t_ok((SELECT count(*) FROM stocktake_count_history WHERE source='BACKFILL')=2
  AND NOT EXISTS (SELECT 1 FROM stocktake_count_history h JOIN stocktake_lines l ON l.id=h.line_id
      WHERE (h.counted_by,h.counted_qty,h.system_qty,h.counted_at) IS DISTINCT FROM (l.counted_by,l.counted_qty,l.system_qty,l.counted_at)),
  'backfill đúng dữ liệu hiện có');
SELECT t_ok((SELECT array_agg(document_id) FROM stocktake_unverifiable)=ARRAY[2]::bigint[], 'chỉ đợt DRAFT bị đánh dấu');
SELECT t_why('SELECT post_document(2,1,gen_random_uuid(),''h'')','SI005','trước V2','đợt DRAFT cũ không duyệt được');
SELECT t_why('SELECT record_stocktake_count(2,2,3,8,gen_random_uuid())','SI005','trước V2','đợt DRAFT cũ không đếm tiếp được');
-- Cách xử lý: hủy rồi tạo đợt mới
UPDATE documents SET status='CANCELLED' WHERE id=2;
INSERT INTO documents(doc_type,location_id,occurred_at,created_by,reason) VALUES ('STOCKTAKE',1,now(),2,'đếm lại') RETURNING id AS n \gset
SELECT record_stocktake_count(:n,2,3,8,gen_random_uuid());
SELECT post_document(:n,2,gen_random_uuid(),'h');
SELECT t_ok((SELECT quantity FROM stock_balances WHERE lot_id=2)=8, 'đợt mới đếm và duyệt được');
\echo ALL UPGRADE TESTS PASSED
