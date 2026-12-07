-- V3: role ứng dụng smartinv_app và quyền tối thiểu (đã duyệt kiến trúc và bảng GRANT ngày 06/12/2026).
-- Chạy bằng role sở hữu schema (Flyway, smartinv_owner), trong một transaction (mặc định của Flyway).
-- Không chứa mật khẩu: smartinv_app ở đây là NOLOGIN; LOGIN + mật khẩu do script provisioning đặt ngoài migration.
-- Không sửa V1/V2. Không dùng SECURITY DEFINER. Migration này KHÔNG chạy lại được (có kiểm tra "chưa có quyền sẵn"):
-- Flyway chỉ chạy một lần. Bảng/function thêm ở V4+ phải tự GRANT rõ ràng.
-- Yêu cầu: PostgreSQL 16 (dùng pg_auth_members.inherit_option/set_option).

------------------------------------------------------------------ 1. Kiểm tra và tạo role
DO $$
DECLARE
  v_app      constant name := 'smartinv_app';
  v_me       constant oid  := (SELECT oid FROM pg_roles WHERE rolname = current_user);
  v_db       constant name := current_database();
  v_app_oid  oid;
  r          pg_roles%ROWTYPE;
  v_msg      text;
BEGIN
  IF current_setting('server_version_num')::int < 160000 THEN
    RAISE EXCEPTION 'V3: cần PostgreSQL 16 trở lên';
  END IF;
  IF current_schema() IS DISTINCT FROM 'public' THEN
    RAISE EXCEPTION 'V3: current_schema() phải là public (hiện tại: %)', current_schema();
  END IF;

  -- 1a. Tạo role nếu chưa có (chỉ khi role migration có quyền); nếu có rồi thì kiểm tra nghiêm ngặt.
  SELECT * INTO r FROM pg_roles WHERE rolname = v_app;
  IF NOT FOUND THEN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE oid = v_me AND (rolsuper OR rolcreaterole)) THEN
      RAISE EXCEPTION 'V3: role "%" không có CREATEROLE nên không tạo được %. Quản trị viên hãy chạy trước: CREATE ROLE % NOLOGIN;',
        current_user, v_app, v_app;
    END IF;
    EXECUTE format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', v_app);
    SELECT * INTO r FROM pg_roles WHERE rolname = v_app;
  ELSIF r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls THEN
    RAISE EXCEPTION 'V3: % đã tồn tại nhưng có thuộc tính quản trị (superuser=% createdb=% createrole=% replication=% bypassrls=%)',
      v_app, r.rolsuper, r.rolcreatedb, r.rolcreaterole, r.rolreplication, r.rolbypassrls;
  END IF;
  v_app_oid := r.oid;

  -- 1b. smartinv_app không được là thành viên (trực tiếp hay gián tiếp, kể cả INHERIT FALSE / chỉ SET) của BẤT KỲ role nào.
  WITH RECURSIVE up(roleid, member, inherit_option, set_option, depth) AS (
    SELECT m.roleid, m.member, m.inherit_option, m.set_option, 1
      FROM pg_auth_members m WHERE m.member = v_app_oid
    UNION
    SELECT m.roleid, m.member, m.inherit_option, m.set_option, up.depth + 1
      FROM pg_auth_members m JOIN up ON m.member = up.roleid
  )
  SELECT string_agg(format('%s -> %s (inherit=%s, set=%s, depth=%s)',
                           (SELECT rolname FROM pg_roles WHERE oid = up.member),
                           (SELECT rolname FROM pg_roles WHERE oid = up.roleid),
                           up.inherit_option, up.set_option, up.depth), '; ')
    INTO v_msg FROM up;
  IF v_msg IS NOT NULL THEN
    RAISE EXCEPTION 'V3: % không được là thành viên của role nào: %', v_app, v_msg;
  END IF;

  -- 1c. Không role nào khác được là thành viên của smartinv_app. Ngoại lệ duy nhất: role migration, với điều kiện
  --     INHERIT FALSE và SET FALSE (ADMIN OPTION tùy ý; CREATEROLE mặc định tự cấp admin=true, inherit=false, set=false).
  --     Nếu createrole_self_grant cấp inherit/set cho role migration thì bị từ chối.
  SELECT string_agg(format('%s (admin=%s, inherit=%s, set=%s)',
                           (SELECT rolname FROM pg_roles WHERE oid = m.member),
                           m.admin_option, m.inherit_option, m.set_option), '; ')
    INTO v_msg
    FROM pg_auth_members m
    WHERE m.roleid = v_app_oid AND (m.member <> v_me OR m.inherit_option OR m.set_option);
  IF v_msg IS NOT NULL THEN
    RAISE EXCEPTION 'V3: có role khác là thành viên của %: %', v_app, v_msg;
  END IF;

  -- 1d. Không sở hữu gì: database, schema, quan hệ, function, kiểu.
  IF EXISTS (SELECT 1 FROM pg_database WHERE datname = v_db AND datdba = v_app_oid) THEN
    RAISE EXCEPTION 'V3: % đang sở hữu database %', v_app, v_db;
  END IF;
  SELECT string_agg(x, ', ') INTO v_msg FROM (
    SELECT 'schema ' || nspname AS x FROM pg_namespace WHERE nspowner = v_app_oid
    UNION ALL SELECT 'relation ' || relnamespace::regnamespace || '.' || relname FROM pg_class WHERE relowner = v_app_oid
    UNION ALL SELECT 'function ' || pronamespace::regnamespace || '.' || proname FROM pg_proc WHERE proowner = v_app_oid
    UNION ALL SELECT 'type ' || typnamespace::regnamespace || '.' || typname FROM pg_type
              WHERE typowner = v_app_oid AND typrelid = 0 AND typelem = 0
  ) s;
  IF v_msg IS NOT NULL THEN
    RAISE EXCEPTION 'V3: % đang sở hữu đối tượng: %', v_app, v_msg;
  END IF;

  -- 1e. Chưa có quyền trực tiếp nào từ trước (mọi đối tượng, mọi schema), trừ USAGE trên schema public và CONNECT trên database
  --     (hai ngoại lệ này không được có WITH GRANT OPTION). CONNECT được chấp nhận trên MỌI database của cluster:
  --     smartinv_app là role cấp cluster, nên CONNECT mà V3 đã cấp ở database khác không được làm hỏng lần migrate này.
  --     Mọi quyền khác trên database khác (CREATE, TEMPORARY, grant option) vẫn bị từ chối.
  SELECT string_agg(x, '; ') INTO v_msg FROM (
    SELECT format('%s %s.%s', a.privilege_type, c.relnamespace::regnamespace, c.relname) AS x
      FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault((CASE WHEN c.relkind = 'S' THEN 's' ELSE 'r' END)::"char", c.relowner))) a
      WHERE a.grantee = v_app_oid
    UNION ALL
    SELECT format('column %s %s.%s.%s', a.privilege_type, c.relnamespace::regnamespace, c.relname, t.attname)
      FROM pg_attribute t JOIN pg_class c ON c.oid = t.attrelid, aclexplode(t.attacl) a
      WHERE t.attacl IS NOT NULL AND a.grantee = v_app_oid
    UNION ALL
    SELECT format('%s function %s.%s', a.privilege_type, p.pronamespace::regnamespace, p.proname)
      FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      WHERE a.grantee = v_app_oid
    UNION ALL
    SELECT format('%s schema %s', a.privilege_type, n.nspname)
      FROM pg_namespace n, aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
      WHERE a.grantee = v_app_oid AND NOT (n.nspname = 'public' AND a.privilege_type = 'USAGE' AND NOT a.is_grantable)
    UNION ALL
    SELECT format('%s database %s', a.privilege_type, d.datname)
      FROM pg_database d, aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a
      WHERE a.grantee = v_app_oid AND NOT (a.privilege_type = 'CONNECT' AND NOT a.is_grantable)
    UNION ALL
    SELECT format('%s type %s.%s', a.privilege_type, t.typnamespace::regnamespace, t.typname)
      FROM pg_type t, aclexplode(t.typacl) a
      WHERE t.typacl IS NOT NULL AND a.grantee = v_app_oid
  ) s;
  IF v_msg IS NOT NULL THEN
    RAISE EXCEPTION 'V3: % đã có quyền cấp sẵn từ trước (phải thu hồi thủ công trước): %', v_app, v_msg;
  END IF;

  -- 1f. Không có default privileges liên quan, không có cấu hình riêng của role (vd search_path).
  IF EXISTS (SELECT 1 FROM pg_default_acl d
             WHERE d.defaclrole = v_app_oid
                OR EXISTS (SELECT 1 FROM aclexplode(d.defaclacl) a WHERE a.grantee = v_app_oid)) THEN
    RAISE EXCEPTION 'V3: có ALTER DEFAULT PRIVILEGES liên quan tới %', v_app;
  END IF;
  SELECT string_agg(array_to_string(s.setconfig, ','), '; ') INTO v_msg
    FROM pg_db_role_setting s WHERE s.setrole = v_app_oid;
  IF v_msg IS NOT NULL THEN
    RAISE EXCEPTION 'V3: % có cấu hình riêng (ALTER ROLE ... SET): %', v_app, v_msg;
  END IF;
END $$;

------------------------------------------------------------------ 2. Thu quyền mặc định của PUBLIC
-- Các lệnh trên schema/đối tượng cần quyền sở hữu (schema public thuộc pg_database_owner trên PG15+).
-- Kết quả được kiểm chứng ở bước 4 thay vì tin vào việc REVOKE không báo lỗi.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
-- Function tạo sau này bởi role này không mặc định cho PUBLIC (mỗi migration phải GRANT rõ)
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- Cấp database: chỉ làm được khi role migration sở hữu database (provisioning dev). Nếu không (vd Testcontainers
-- tạo database bằng superuser) thì quản trị viên phải làm trước; bước 4 sẽ báo lỗi rõ ràng nếu thiếu.
DO $$
DECLARE v_db name := current_database();
BEGIN
  IF pg_has_role(current_user, (SELECT datdba FROM pg_database WHERE datname = v_db), 'USAGE') THEN
    EXECUTE format('REVOKE CONNECT, TEMPORARY ON DATABASE %I FROM PUBLIC', v_db);
    EXECUTE format('GRANT CONNECT ON DATABASE %I TO smartinv_app', v_db);
  END IF;
END $$;

------------------------------------------------------------------ 3. Quyền cho smartinv_app (không GRANT ALL)
GRANT USAGE ON SCHEMA public TO smartinv_app;

-- Danh mục
GRANT SELECT                         ON locations                                   TO smartinv_app;
GRANT SELECT, INSERT, UPDATE         ON app_users, suppliers, skus                  TO smartinv_app;
GRANT SELECT, INSERT                 ON lots, sku_units                             TO smartinv_app;  -- lô và hệ số đơn vị bất biến

-- Đơn đặt dự kiến: sửa chỉ ở cột nghiệp vụ; post_document cập nhật received_qty
GRANT SELECT, INSERT                 ON expected_orders                             TO smartinv_app;
GRANT UPDATE (received_qty, status, expected_date) ON expected_orders               TO smartinv_app;

-- Phiếu: không DELETE; dòng phiếu chỉ thêm (sửa phiếu DRAFT = hủy rồi tạo lại, xem docs/04)
GRANT SELECT, INSERT                 ON documents, document_lines                   TO smartinv_app;
GRANT UPDATE (status, posted_at, posted_by, posted_txid, occurred_at) ON documents  TO smartinv_app;

-- Kiểm kê: ghi số đếm qua record_stocktake_count(); trigger tự điền system_qty, counted_at
GRANT SELECT, INSERT                 ON stocktake_lines                             TO smartinv_app;
GRANT UPDATE (counted_qty, counted_by, note) ON stocktake_lines                     TO smartinv_app;

-- Sổ cái và số dư (function chạy SECURITY INVOKER nên role gọi cần các quyền này; trigger chặn ghi trực tiếp)
GRANT SELECT, INSERT                 ON stock_movements                             TO smartinv_app;
GRANT SELECT, INSERT                 ON stock_balances                              TO smartinv_app;
GRANT UPDATE (quantity)              ON stock_balances                              TO smartinv_app;

-- Hỗ trợ
GRANT SELECT, INSERT                 ON idempotency_keys, audit_log, stocktake_count_history TO smartinv_app;
GRANT SELECT                         ON stocktake_unverifiable, v_daily_consumption TO smartinv_app;

-- Function được gọi trực tiếp hoặc từ function/trigger chạy với quyền người gọi
GRANT EXECUTE ON FUNCTION
  fail(text, text),
  require_draft(bigint),
  post_document(bigint, bigint, uuid, text),
  record_stocktake_count(bigint, bigint, bigint, bigint, uuid, text)
TO smartinv_app;

------------------------------------------------------------------ 4. Kiểm chứng sau cùng (lỗi => rollback toàn bộ V3)
DO $$
DECLARE
  v_db  name := current_database();
  v_app oid  := 'smartinv_app'::regrole;
  v_msg text;
BEGIN
  -- PUBLIC không còn quyền nào trên bảng/sequence/function của schema public
  SELECT string_agg(x, '; ') INTO v_msg FROM (
    SELECT format('%s %s', a.privilege_type, c.relname) AS x
      FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault((CASE WHEN c.relkind = 'S' THEN 's' ELSE 'r' END)::"char", c.relowner))) a
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','v','m','S','p','f') AND a.grantee = 0
    UNION ALL
    SELECT format('%s function %s', a.privilege_type, p.proname)
      FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      WHERE p.pronamespace = 'public'::regnamespace AND a.grantee = 0
  ) s;
  IF v_msg IS NOT NULL THEN RAISE EXCEPTION 'V3: PUBLIC vẫn còn quyền: %', v_msg; END IF;

  -- PUBLIC không có CREATE trên schema public
  IF EXISTS (SELECT 1 FROM pg_namespace n, aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
             WHERE n.nspname = 'public' AND a.grantee = 0 AND a.privilege_type = 'CREATE') THEN
    RAISE EXCEPTION 'V3: PUBLIC vẫn có CREATE trên schema public (role migration cần sở hữu schema public hoặc quản trị viên phải thu hồi trước)';
  END IF;

  -- Database: PUBLIC không CONNECT/TEMPORARY; smartinv_app có CONNECT, không có CREATE/TEMPORARY
  IF EXISTS (SELECT 1 FROM pg_database d, aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a
             WHERE d.datname = v_db AND a.grantee = 0 AND a.privilege_type IN ('CONNECT','TEMPORARY')) THEN
    RAISE EXCEPTION 'V3: PUBLIC vẫn có CONNECT/TEMPORARY trên database %. Quản trị viên chạy: REVOKE CONNECT, TEMPORARY ON DATABASE % FROM PUBLIC; GRANT CONNECT ON DATABASE % TO smartinv_app;', v_db, v_db, v_db;
  END IF;
  IF NOT has_database_privilege(v_app, v_db, 'CONNECT') THEN
    RAISE EXCEPTION 'V3: smartinv_app chưa có CONNECT trên database %', v_db;
  END IF;
  IF has_database_privilege(v_app, v_db, 'CREATE') OR has_database_privilege(v_app, v_db, 'TEMPORARY') THEN
    RAISE EXCEPTION 'V3: smartinv_app có CREATE/TEMPORARY trên database %', v_db;
  END IF;
  IF NOT has_schema_privilege(v_app, 'public', 'USAGE') THEN
    RAISE EXCEPTION 'V3: smartinv_app không có USAGE trên schema public';
  END IF;
  IF has_schema_privilege(v_app, 'public', 'CREATE') THEN
    RAISE EXCEPTION 'V3: smartinv_app có CREATE trên schema public';
  END IF;

  -- smartinv_app không có DELETE/TRUNCATE/REFERENCES/TRIGGER trên bất kỳ bảng nào của public,
  -- và không có UPDATE/DELETE/TRUNCATE trên các bảng bất biến
  SELECT string_agg(c.relname, ', ') INTO v_msg
    FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p')
      AND (has_table_privilege(v_app, c.oid, 'DELETE') OR has_table_privilege(v_app, c.oid, 'TRUNCATE')
        OR has_table_privilege(v_app, c.oid, 'REFERENCES') OR has_table_privilege(v_app, c.oid, 'TRIGGER'));
  IF v_msg IS NOT NULL THEN RAISE EXCEPTION 'V3: smartinv_app có DELETE/TRUNCATE/REFERENCES/TRIGGER trên: %', v_msg; END IF;
  SELECT string_agg(t, ', ') INTO v_msg FROM unnest(ARRAY['stock_movements','audit_log','idempotency_keys',
        'stocktake_count_history','stocktake_unverifiable','sku_units','lots','document_lines']) t
    WHERE has_table_privilege(v_app, ('public.' || t)::regclass, 'UPDATE')
       OR has_any_column_privilege(v_app, ('public.' || t)::regclass, 'UPDATE');
  IF v_msg IS NOT NULL THEN RAISE EXCEPTION 'V3: smartinv_app có UPDATE trên bảng bất biến: %', v_msg; END IF;

  -- Không có quyền nào kèm WITH GRANT OPTION (smartinv_app không tự cấp được cho role khác)
  SELECT string_agg(x, '; ') INTO v_msg FROM (
    SELECT format('%s %s', a.privilege_type, c.relname) AS x
      FROM pg_class c, aclexplode(c.relacl) a WHERE a.grantee = v_app AND a.is_grantable
    UNION ALL
    SELECT format('column %s %s.%s', a.privilege_type, c.relname, t.attname)
      FROM pg_attribute t JOIN pg_class c ON c.oid = t.attrelid, aclexplode(t.attacl) a
      WHERE t.attacl IS NOT NULL AND a.grantee = v_app AND a.is_grantable
    UNION ALL
    SELECT format('%s function %s', a.privilege_type, p.proname)
      FROM pg_proc p, aclexplode(p.proacl) a WHERE a.grantee = v_app AND a.is_grantable
    UNION ALL
    SELECT format('%s schema %s', a.privilege_type, n.nspname)
      FROM pg_namespace n, aclexplode(n.nspacl) a WHERE a.grantee = v_app AND a.is_grantable
    UNION ALL
    SELECT format('%s database %s', a.privilege_type, d.datname)
      FROM pg_database d, aclexplode(d.datacl) a WHERE a.grantee = v_app AND a.is_grantable
  ) s;
  IF v_msg IS NOT NULL THEN RAISE EXCEPTION 'V3: smartinv_app có quyền WITH GRANT OPTION: %', v_msg; END IF;

  -- Bảng lịch sử của Flyway (nếu có trong schema public) không được truy cập bởi smartinv_app
  IF to_regclass('public.flyway_schema_history') IS NOT NULL
     AND (has_table_privilege(v_app, 'public.flyway_schema_history', 'SELECT')
          OR has_any_column_privilege(v_app, 'public.flyway_schema_history', 'SELECT, INSERT, UPDATE')) THEN
    RAISE EXCEPTION 'V3: smartinv_app có quyền trên flyway_schema_history';
  END IF;

  -- smartinv_app không phải thành viên role nào
  IF EXISTS (SELECT 1 FROM pg_auth_members WHERE member = v_app) THEN
    RAISE EXCEPTION 'V3: smartinv_app là thành viên của một role';
  END IF;
END $$;
