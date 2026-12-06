-- Chạy trên DB trống chỉ có V1, TRƯỚC khi áp V2.
\set ON_ERROR_STOP on
\set QUIET on
INSERT INTO app_users(username,password_hash,full_name,role) VALUES
 ('o','x','Owner','OWNER'),('m','x','Mgr','MANAGER'),('s','x','Staff','STAFF'),('m2','x','Mgr2','MANAGER');
INSERT INTO skus(code,name,base_unit,track_expiry) VALUES ('P','Đã duyệt','ml',false),('D','Đang mở','ml',false);
INSERT INTO lots(sku_id,lot_code) VALUES (1,'A'),(2,'A');
-- Đợt 1: đã duyệt theo luật V1 (người duyệt 4 không tạo, không đếm)
INSERT INTO documents(doc_type,location_id,occurred_at,created_by,reason) VALUES ('STOCKTAKE',1,now(),2,'cũ đã duyệt');
INSERT INTO stocktake_lines(document_id,sku_id,lot_id,counted_qty,counted_by) VALUES (1,1,1,5,3);
SELECT post_document(1,4,gen_random_uuid(),'h');
-- Đợt 2: còn DRAFT, người đếm 4 đã bị 3 ghi đè
INSERT INTO documents(doc_type,location_id,occurred_at,created_by,reason) VALUES ('STOCKTAKE',1,now(),2,'cũ đang mở');
INSERT INTO stocktake_lines(document_id,sku_id,lot_id,counted_qty,counted_by) VALUES (2,2,2,7,4);
UPDATE stocktake_lines SET counted_qty=8, counted_by=3 WHERE document_id=2;
CREATE TABLE t_before AS
SELECT 'doc' k, to_jsonb(d) v FROM documents d UNION ALL
SELECT 'line', to_jsonb(l) FROM stocktake_lines l UNION ALL
SELECT 'mov', to_jsonb(m) FROM stock_movements m UNION ALL
SELECT 'bal', to_jsonb(b) FROM stock_balances b;
