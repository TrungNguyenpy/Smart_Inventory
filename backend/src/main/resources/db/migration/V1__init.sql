-- Smart Inventory V1. PostgreSQL 16. Isolation: READ COMMITTED.

CREATE TABLE app_users (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username      text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  full_name     text NOT NULL,
  role          text NOT NULL CHECK (role IN ('OWNER','MANAGER','STAFF')),
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE locations (
  id   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code text NOT NULL UNIQUE,
  name text NOT NULL
);
INSERT INTO locations(code, name) VALUES ('MAIN', 'Kho chính');

CREATE TABLE suppliers (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name           text NOT NULL UNIQUE,
  lead_time_days int CHECK (lead_time_days >= 0),
  is_active      boolean NOT NULL DEFAULT true
);

CREATE TABLE skus (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code               text NOT NULL UNIQUE,
  name               text NOT NULL,
  category           text,
  base_unit          text NOT NULL CHECK (base_unit IN ('g','ml','piece')),
  track_expiry       boolean NOT NULL,
  min_stock          bigint NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
  supplier_id        bigint REFERENCES suppliers,
  lead_time_days     int CHECK (lead_time_days >= 0),          -- NULL: lấy theo NCC
  review_days        int NOT NULL DEFAULT 7 CHECK (review_days >= 1),
  safety_days        int NOT NULL DEFAULT 2 CHECK (safety_days >= 0),
  expiry_warn_days   int NOT NULL DEFAULT 7 CHECK (expiry_warn_days >= 0),
  shelf_life_days    int CHECK (shelf_life_days > 0),
  manual_daily_usage numeric(18,3) CHECK (manual_daily_usage >= 0),
  order_pack_qty     bigint CHECK (order_pack_qty > 0),        -- đơn vị gốc
  moq_qty            bigint CHECK (moq_qty > 0),               -- đơn vị gốc
  is_active          boolean NOT NULL DEFAULT true,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sku_units (
  id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sku_id bigint NOT NULL REFERENCES skus,
  code   text NOT NULL,
  factor bigint NOT NULL CHECK (factor > 0),
  UNIQUE (sku_id, code),
  UNIQUE (id, sku_id)
);

CREATE TABLE lots (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sku_id      bigint NOT NULL REFERENCES skus,
  lot_code    text NOT NULL,
  expiry_date date,
  unit_cost   numeric(18,6) CHECK (unit_cost >= 0),            -- giá trên 1 đơn vị gốc
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sku_id, lot_code),
  UNIQUE (id, sku_id)
);

CREATE TABLE documents (
  id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  doc_type             text NOT NULL CHECK (doc_type IN
                         ('OPENING','RECEIPT','ISSUE','WASTE','STOCKTAKE','REVERSAL')),
  status               text NOT NULL DEFAULT 'DRAFT'
                         CHECK (status IN ('DRAFT','POSTED','REVERSED','CANCELLED')),
  location_id          bigint NOT NULL REFERENCES locations,
  occurred_at          timestamptz NOT NULL,
  created_at           timestamptz NOT NULL,
  created_by           bigint NOT NULL REFERENCES app_users,
  posted_at            timestamptz,
  posted_by            bigint REFERENCES app_users,            -- người duyệt với STOCKTAKE/REVERSAL
  posted_txid          bigint,
  reason               text,
  source_type          text NOT NULL DEFAULT 'MANUAL' CHECK (source_type IN ('MANUAL','QR_ORDER')),
  source_ref           text,
  reverses_document_id bigint REFERENCES documents,
  CHECK ((doc_type = 'REVERSAL') = (reverses_document_id IS NOT NULL)),
  CHECK (doc_type NOT IN ('WASTE','STOCKTAKE','REVERSAL') OR coalesce(btrim(reason),'') <> ''),
  CHECK ((source_type = 'MANUAL') = (source_ref IS NULL)),
  CHECK (status NOT IN ('POSTED','REVERSED') OR (posted_at IS NOT NULL AND posted_by IS NOT NULL))
);
CREATE UNIQUE INDEX uq_documents_source ON documents(source_type, source_ref)
  WHERE source_type <> 'MANUAL' AND status <> 'CANCELLED' AND doc_type <> 'REVERSAL';
CREATE UNIQUE INDEX uq_documents_one_reversal ON documents(reverses_document_id)
  WHERE status IN ('DRAFT','POSTED');

CREATE TABLE expected_orders (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sku_id        bigint NOT NULL REFERENCES skus,
  ordered_qty   bigint NOT NULL CHECK (ordered_qty > 0),
  received_qty  bigint NOT NULL DEFAULT 0 CHECK (received_qty >= 0),  -- có thể vượt ordered_qty
  expected_date date NOT NULL,
  status        text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','CLOSED')),
  created_by    bigint NOT NULL REFERENCES app_users,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, sku_id)
);

CREATE TABLE document_lines (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  document_id       bigint NOT NULL REFERENCES documents,
  sku_id            bigint NOT NULL REFERENCES skus,
  lot_id            bigint NOT NULL,
  unit_id           bigint NOT NULL,
  entered_qty       numeric(18,6) NOT NULL CHECK (entered_qty > 0),
  factor_snapshot   bigint NOT NULL,
  base_qty          bigint NOT NULL CHECK (base_qty > 0),
  expected_order_id bigint,
  fefo_override_reason text,
  FOREIGN KEY (lot_id, sku_id)  REFERENCES lots(id, sku_id),
  FOREIGN KEY (unit_id, sku_id) REFERENCES sku_units(id, sku_id),
  FOREIGN KEY (expected_order_id, sku_id) REFERENCES expected_orders(id, sku_id),
  CHECK (entered_qty * factor_snapshot = base_qty)
);
CREATE INDEX ix_lines_document ON document_lines(document_id);

CREATE TABLE stocktake_lines (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  document_id bigint NOT NULL REFERENCES documents,
  sku_id      bigint NOT NULL REFERENCES skus,
  lot_id      bigint NOT NULL,
  counted_qty bigint CHECK (counted_qty >= 0),   -- NULL: chưa đếm
  system_qty  bigint,
  counted_at  timestamptz,
  counted_by  bigint REFERENCES app_users,
  note        text,
  UNIQUE (document_id, lot_id),
  FOREIGN KEY (lot_id, sku_id) REFERENCES lots(id, sku_id),
  CHECK ((counted_qty IS NULL) = (counted_at IS NULL)),
  CHECK (counted_qty IS NULL OR counted_by IS NOT NULL)
);

CREATE TABLE stock_movements (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  document_id bigint NOT NULL REFERENCES documents,
  location_id bigint NOT NULL REFERENCES locations,
  sku_id      bigint NOT NULL REFERENCES skus,
  lot_id      bigint NOT NULL,
  qty_delta   bigint NOT NULL CHECK (qty_delta <> 0),
  occurred_at timestamptz NOT NULL,
  created_at  timestamptz NOT NULL,
  created_by  bigint NOT NULL REFERENCES app_users,
  FOREIGN KEY (lot_id, sku_id) REFERENCES lots(id, sku_id)
);
CREATE INDEX ix_mov_sku_occurred ON stock_movements(sku_id, occurred_at);
CREATE INDEX ix_mov_sku_created  ON stock_movements(sku_id, created_at);
CREATE INDEX ix_mov_document     ON stock_movements(document_id);

CREATE TABLE stock_balances (
  location_id bigint NOT NULL REFERENCES locations,
  lot_id      bigint NOT NULL,
  sku_id      bigint NOT NULL,
  quantity    bigint NOT NULL,
  CONSTRAINT ck_balance_non_negative CHECK (quantity >= 0),
  PRIMARY KEY (location_id, lot_id),
  FOREIGN KEY (lot_id, sku_id) REFERENCES lots(id, sku_id)
);

CREATE TABLE idempotency_keys (
  request_id   uuid PRIMARY KEY,
  document_id  bigint NOT NULL REFERENCES documents,
  actor_id     bigint NOT NULL REFERENCES app_users,
  payload_hash text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id    bigint NOT NULL REFERENCES app_users,
  action      text NOT NULL,
  entity_type text NOT NULL,
  entity_id   bigint NOT NULL,
  detail      jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);

------------------------------------------------------------------ triggers
-- Mã lỗi riêng để backend map: SI001 trạng thái/bất biến, SI002 quyền,
-- SI003 thời gian, SI004 dữ liệu, SI005 kiểm kê, SI409 idempotency.
CREATE FUNCTION fail(code text, msg text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION '%', msg USING ERRCODE = code; END $$;

CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN PERFORM fail('SI001', TG_TABLE_NAME || ' là bất biến'); RETURN NULL; END $$;

CREATE TRIGGER trg_mov_immutable BEFORE UPDATE OR DELETE ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER trg_mov_no_truncate BEFORE TRUNCATE ON stock_movements
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
CREATE TRIGGER trg_audit_immutable BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER trg_unit_immutable BEFORE UPDATE ON sku_units
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE FUNCTION guard_sku() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.base_unit <> OLD.base_unit OR NEW.track_expiry <> OLD.track_expiry)
     AND (EXISTS (SELECT 1 FROM lots WHERE sku_id = OLD.id)
          OR EXISTS (SELECT 1 FROM sku_units WHERE sku_id = OLD.id)) THEN
    PERFORM fail('SI001','Không đổi đơn vị gốc/cờ hạn khi SKU đã có lô hoặc đơn vị');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_sku_guard BEFORE UPDATE ON skus FOR EACH ROW EXECUTE FUNCTION guard_sku();

CREATE FUNCTION guard_lot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT track_expiry FROM skus WHERE id = NEW.sku_id) <> (NEW.expiry_date IS NOT NULL) THEN
    PERFORM fail('SI004','Hạn dùng bắt buộc khi và chỉ khi SKU theo dõi hạn');
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.sku_id, NEW.expiry_date, NEW.created_at)
       IS DISTINCT FROM (OLD.sku_id, OLD.expiry_date, OLD.created_at)
     AND EXISTS (SELECT 1 FROM stock_movements WHERE lot_id = OLD.id) THEN
    PERFORM fail('SI001','Lô đã có biến động, không sửa được hạn');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_lot_guard BEFORE INSERT OR UPDATE ON lots FOR EACH ROW EXECUTE FUNCTION guard_lot();

CREATE FUNCTION guard_document() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN PERFORM fail('SI001','Không xóa phiếu, hãy hủy'); END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'DRAFT' THEN PERFORM fail('SI001','Phiếu mới phải là DRAFT'); END IF;
    NEW.created_at := clock_timestamp();
    NEW.posted_at := NULL; NEW.posted_by := NULL; NEW.posted_txid := NULL;
    RETURN NEW;
  END IF;
  IF (NEW.created_at, NEW.created_by, NEW.doc_type) IS DISTINCT FROM
     (OLD.created_at, OLD.created_by, OLD.doc_type) THEN
    PERFORM fail('SI001','created_at, created_by, doc_type là bất biến');
  END IF;
  IF OLD.status = 'DRAFT' THEN
    IF NEW.status = 'REVERSED' THEN PERFORM fail('SI001','DRAFT không thể thành REVERSED'); END IF;
    IF NEW.status = 'POSTED'
       AND current_setting('smartinv.posting', true) IS DISTINCT FROM OLD.id::text THEN
      PERFORM fail('SI001','Chỉ ghi sổ qua post_document()');
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status = 'POSTED' AND NEW.status = 'REVERSED'
     AND to_jsonb(NEW) - 'status' = to_jsonb(OLD) - 'status'
     AND EXISTS (SELECT 1 FROM documents r WHERE r.reverses_document_id = OLD.id
                 AND r.status = 'POSTED' AND r.posted_txid = txid_current()) THEN
    RETURN NEW;
  END IF;
  PERFORM fail('SI001','Phiếu đã chốt, không sửa được');
  RETURN NULL;
END $$;
CREATE TRIGGER trg_document_guard BEFORE INSERT OR UPDATE OR DELETE ON documents
  FOR EACH ROW EXECUTE FUNCTION guard_document();

-- Khóa phiếu cha (FOR SHARE) để không thêm/sửa dòng trong lúc đang ghi sổ.
CREATE FUNCTION require_draft(p_doc bigint) RETURNS text LANGUAGE plpgsql AS $$
DECLARE d documents;
BEGIN
  SELECT * INTO d FROM documents WHERE id = p_doc FOR SHARE;
  IF d.status <> 'DRAFT' THEN PERFORM fail('SI001','Chỉ sửa dòng của phiếu DRAFT'); END IF;
  RETURN d.doc_type;
END $$;

CREATE FUNCTION guard_line() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN PERFORM require_draft(OLD.document_id); END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF require_draft(NEW.document_id) IN ('STOCKTAKE','REVERSAL') THEN
    PERFORM fail('SI004','Loại phiếu này không dùng document_lines');
  END IF;
  IF NEW.factor_snapshot IS DISTINCT FROM (SELECT factor FROM sku_units WHERE id = NEW.unit_id) THEN
    PERFORM fail('SI004','Hệ số quy đổi không khớp đơn vị');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_line_guard BEFORE INSERT OR UPDATE OR DELETE ON document_lines
  FOR EACH ROW EXECUTE FUNCTION guard_line();

CREATE FUNCTION guard_stocktake_line() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN PERFORM require_draft(OLD.document_id); END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF require_draft(NEW.document_id) <> 'STOCKTAKE' THEN
    PERFORM fail('SI004','Phiếu không phải kiểm kê');
  END IF;
  -- Tuần tự hóa với ghi sổ cùng SKU
  PERFORM 1 FROM skus WHERE id = NEW.sku_id FOR NO KEY UPDATE;
  IF EXISTS (SELECT 1 FROM stocktake_lines s JOIN documents d ON d.id = s.document_id
             WHERE s.sku_id = NEW.sku_id AND d.status = 'DRAFT' AND d.id <> NEW.document_id) THEN
    PERFORM fail('SI005','SKU đang nằm trong đợt kiểm kê mở khác');
  END IF;
  IF NEW.counted_qty IS NULL THEN
    NEW.system_qty := NULL; NEW.counted_at := NULL; NEW.counted_by := NULL;
  ELSIF TG_OP = 'INSERT' OR NEW.counted_qty IS DISTINCT FROM OLD.counted_qty
        OR NEW.lot_id <> OLD.lot_id OR OLD.counted_at IS NULL THEN
    NEW.system_qty := coalesce((SELECT b.quantity FROM stock_balances b
        JOIN documents d ON d.location_id = b.location_id
        WHERE d.id = NEW.document_id AND b.lot_id = NEW.lot_id), 0);
    NEW.counted_at := clock_timestamp();
  ELSE
    NEW.system_qty := OLD.system_qty; NEW.counted_at := OLD.counted_at;
    NEW.counted_by := OLD.counted_by;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_stocktake_line_guard BEFORE INSERT OR UPDATE OR DELETE ON stocktake_lines
  FOR EACH ROW EXECUTE FUNCTION guard_stocktake_line();

CREATE FUNCTION guard_movement() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d documents;
BEGIN
  SELECT * INTO d FROM documents WHERE id = NEW.document_id;
  IF d.status <> 'POSTED' OR d.posted_txid IS DISTINCT FROM txid_current() THEN
    PERFORM fail('SI001','Biến động chỉ được tạo trong lúc ghi sổ phiếu');
  END IF;
  NEW.created_at := clock_timestamp();
  RETURN NEW;
END $$;
CREATE TRIGGER trg_mov_guard BEFORE INSERT ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION guard_movement();

CREATE FUNCTION apply_movement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO stock_balances(location_id, lot_id, sku_id, quantity)
  VALUES (NEW.location_id, NEW.lot_id, NEW.sku_id, 0)
  ON CONFLICT (location_id, lot_id) DO NOTHING;
  UPDATE stock_balances SET quantity = quantity + NEW.qty_delta
  WHERE location_id = NEW.location_id AND lot_id = NEW.lot_id;
  RETURN NULL;
END $$;
CREATE TRIGGER trg_mov_apply AFTER INSERT ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION apply_movement();

-- Số dư chỉ được đổi từ bên trong trigger (độ sâu > 1)
CREATE FUNCTION guard_balance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() < 2 THEN PERFORM fail('SI001','Không sửa số dư trực tiếp'); END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_balance_guard BEFORE INSERT OR UPDATE OR DELETE ON stock_balances
  FOR EACH ROW EXECUTE FUNCTION guard_balance();

------------------------------------------------------------------ ghi sổ
CREATE FUNCTION post_document(p_doc bigint, p_actor bigint, p_request_id uuid, p_payload_hash text)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  d documents; o documents; k idempotency_keys;
  v_role text; v_now timestamptz; v_sign int;
BEGIN
  SELECT role INTO v_role FROM app_users WHERE id = p_actor AND is_active;
  IF v_role IS NULL THEN PERFORM fail('SI002','Người dùng không hợp lệ'); END IF;

  -- Request trùng đang chạy song song sẽ chờ ở đây đến khi transaction kia xong
  INSERT INTO idempotency_keys(request_id, document_id, actor_id, payload_hash)
  VALUES (p_request_id, p_doc, p_actor, p_payload_hash)
  ON CONFLICT (request_id) DO NOTHING;
  IF NOT FOUND THEN
    SELECT * INTO k FROM idempotency_keys WHERE request_id = p_request_id;
    IF (k.document_id, k.actor_id, k.payload_hash) IS DISTINCT FROM (p_doc, p_actor, p_payload_hash) THEN
      PERFORM fail('SI409','request_id đã dùng cho nội dung khác');
    END IF;
    RETURN k.document_id;
  END IF;

  SELECT * INTO d FROM documents WHERE id = p_doc FOR UPDATE;
  IF d.id IS NULL OR d.status <> 'DRAFT' THEN PERFORM fail('SI001','Phiếu không ở trạng thái DRAFT'); END IF;
  IF d.doc_type = 'REVERSAL' THEN
    SELECT * INTO o FROM documents WHERE id = d.reverses_document_id FOR UPDATE;
    IF o.status <> 'POSTED' OR o.doc_type = 'REVERSAL' OR o.location_id <> d.location_id THEN
      PERFORM fail('SI001','Phiếu gốc không đảo được');
    END IF;
  END IF;

  -- Khóa SKU theo thứ tự id để tránh deadlock
  PERFORM 1 FROM skus WHERE id IN (
      SELECT sku_id FROM document_lines  WHERE document_id = d.id
      UNION SELECT sku_id FROM stocktake_lines WHERE document_id = d.id
      UNION SELECT sku_id FROM stock_movements WHERE document_id = d.reverses_document_id)
    ORDER BY id FOR NO KEY UPDATE;
  v_now := clock_timestamp();   -- lấy sau khi đã có khóa

  IF d.doc_type IN ('STOCKTAKE','REVERSAL') THEN
    IF v_role NOT IN ('OWNER','MANAGER') THEN PERFORM fail('SI002','Cần MANAGER trở lên để duyệt'); END IF;
    IF p_actor = d.created_by THEN PERFORM fail('SI002','Không tự duyệt phiếu của mình'); END IF;
  END IF;
  IF d.doc_type = 'OPENING' AND v_role NOT IN ('OWNER','MANAGER') THEN
    PERFORM fail('SI002','Tồn đầu kỳ cần MANAGER trở lên');
  END IF;

  IF d.doc_type IN ('OPENING','RECEIPT','ISSUE','WASTE') THEN
    IF NOT EXISTS (SELECT 1 FROM document_lines WHERE document_id = d.id) THEN
      PERFORM fail('SI004','Phiếu không có dòng');
    END IF;
    IF d.occurred_at > v_now THEN PERFORM fail('SI003','occurred_at ở tương lai'); END IF;
    IF d.occurred_at < v_now - interval '48 hours' THEN PERFORM fail('SI003','Ghi lùi quá 48 giờ'); END IF;
    IF d.occurred_at < v_now - interval '5 minutes' AND v_role NOT IN ('OWNER','MANAGER') THEN
      PERFORM fail('SI002','Ghi lùi cần MANAGER trở lên');
    END IF;
    IF EXISTS (SELECT 1 FROM stocktake_lines s JOIN documents t ON t.id = s.document_id
               WHERE t.status = 'POSTED' AND s.counted_at >= d.occurred_at
                 AND s.sku_id IN (SELECT sku_id FROM document_lines WHERE document_id = d.id)) THEN
      PERFORM fail('SI003','occurred_at trước mốc kiểm kê đã duyệt');
    END IF;
    IF d.doc_type <> 'WASTE' AND EXISTS (
         SELECT 1 FROM document_lines l JOIN lots t ON t.id = l.lot_id
         WHERE l.document_id = d.id
           AND t.expiry_date < (d.occurred_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date) THEN
      PERFORM fail('SI004','Lô đã hết hạn, chỉ được hủy');
    END IF;
    IF d.doc_type <> 'RECEIPT' AND EXISTS (
         SELECT 1 FROM document_lines WHERE document_id = d.id AND expected_order_id IS NOT NULL) THEN
      PERFORM fail('SI004','Chỉ phiếu nhập được gắn đơn đặt');
    END IF;
  ELSIF d.doc_type = 'STOCKTAKE' THEN
    IF NOT EXISTS (SELECT 1 FROM stocktake_lines WHERE document_id = d.id AND counted_qty IS NOT NULL) THEN
      PERFORM fail('SI005','Chưa đếm dòng nào');
    END IF;
    IF EXISTS (SELECT 1 FROM stocktake_lines WHERE document_id = d.id AND counted_by = p_actor) THEN
      PERFORM fail('SI002','Người đếm không được tự duyệt');
    END IF;
    -- Sau lúc đếm có phiếu ghi lùi, hoặc đảo một phiếu có trước lúc đếm
    IF EXISTS (
      SELECT 1 FROM stocktake_lines s
      JOIN stock_movements m ON m.sku_id = s.sku_id AND m.created_at > s.counted_at
      JOIN documents md ON md.id = m.document_id
      LEFT JOIN documents orig ON orig.id = md.reverses_document_id
      WHERE s.document_id = d.id
        AND (m.occurred_at <= s.counted_at OR orig.posted_at <= s.counted_at)) THEN
      PERFORM fail('SI005','Có biến động hồi tố sau khi đếm, hãy đếm lại');
    END IF;
  ELSE
    IF p_actor IN (o.created_by, o.posted_by) THEN
      PERFORM fail('SI002','Không duyệt đảo phiếu của chính mình');
    END IF;
    IF EXISTS (SELECT 1 FROM stocktake_lines s JOIN documents t ON t.id = s.document_id
               WHERE t.status = 'POSTED' AND t.id <> o.id AND s.counted_at >= o.posted_at
                 AND s.sku_id IN (SELECT sku_id FROM stock_movements WHERE document_id = o.id)) THEN
      PERFORM fail('SI005','Đã có kiểm kê được duyệt sau phiếu gốc, không đảo được');
    END IF;
  END IF;

  PERFORM set_config('smartinv.posting', d.id::text, true);
  UPDATE documents SET status = 'POSTED', posted_at = v_now, posted_by = p_actor,
         posted_txid = txid_current(),
         occurred_at = CASE WHEN doc_type = 'REVERSAL' THEN v_now ELSE occurred_at END
  WHERE id = d.id RETURNING * INTO d;

  IF d.doc_type IN ('OPENING','RECEIPT','ISSUE','WASTE') THEN
    v_sign := CASE WHEN d.doc_type IN ('OPENING','RECEIPT') THEN 1 ELSE -1 END;
    -- Gộp theo lô để kiểm tra âm trên tổng
    INSERT INTO stock_movements(document_id, location_id, sku_id, lot_id, qty_delta, occurred_at, created_by)
    SELECT d.id, d.location_id, sku_id, lot_id, v_sign * sum(base_qty), d.occurred_at, p_actor
    FROM document_lines WHERE document_id = d.id GROUP BY sku_id, lot_id ORDER BY lot_id;
    UPDATE expected_orders e SET received_qty = e.received_qty + x.q
    FROM (SELECT expected_order_id AS id, sum(base_qty) AS q FROM document_lines
          WHERE document_id = d.id AND expected_order_id IS NOT NULL GROUP BY 1) x
    WHERE e.id = x.id;
  ELSIF d.doc_type = 'STOCKTAKE' THEN
    -- Đếm giảm quá tồn hiện tại sẽ vi phạm ck_balance_non_negative
    INSERT INTO stock_movements(document_id, location_id, sku_id, lot_id, qty_delta, occurred_at, created_by)
    SELECT d.id, d.location_id, sku_id, lot_id, counted_qty - system_qty, counted_at, p_actor
    FROM stocktake_lines
    WHERE document_id = d.id AND counted_qty <> system_qty ORDER BY lot_id;
  ELSE
    INSERT INTO stock_movements(document_id, location_id, sku_id, lot_id, qty_delta, occurred_at, created_by)
    SELECT d.id, location_id, sku_id, lot_id, -qty_delta, v_now, p_actor
    FROM stock_movements WHERE document_id = o.id ORDER BY lot_id;
    UPDATE expected_orders e SET received_qty = e.received_qty - x.q
    FROM (SELECT expected_order_id AS id, sum(base_qty) AS q FROM document_lines
          WHERE document_id = o.id AND expected_order_id IS NOT NULL GROUP BY 1) x
    WHERE e.id = x.id;
    UPDATE documents SET status = 'REVERSED' WHERE id = o.id;
  END IF;

  INSERT INTO audit_log(actor_id, action, entity_type, entity_id, detail)
  VALUES (p_actor, 'POST', 'document', d.id, jsonb_build_object('type', d.doc_type, 'request_id', p_request_id));
  PERFORM set_config('smartinv.posting', '', true);
  RETURN d.id;
END $$;

-- Tiêu thụ theo ngày địa phương, đầu vào để tính d
CREATE VIEW v_daily_consumption AS
SELECT m.location_id, m.sku_id,
       (m.occurred_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS usage_date,
       (-sum(m.qty_delta))::bigint AS qty
FROM stock_movements m JOIN documents d ON d.id = m.document_id
WHERE d.doc_type = 'ISSUE' AND d.status = 'POSTED'
GROUP BY 1, 2, 3;
