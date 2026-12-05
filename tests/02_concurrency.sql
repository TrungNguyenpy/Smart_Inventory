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
SELECT dblink_disconnect('a'), dblink_disconnect('b');
\echo ALL CONCURRENCY TESTS PASSED
