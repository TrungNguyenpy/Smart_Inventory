-- V2: quy tắc duyệt và lịch sử người đếm. V1 đã khóa, không sửa.
-- Phải chạy trong MỘT transaction (Flyway mặc định; psql dùng --single-transaction).
-- Nên dừng ứng dụng khi áp.

-- Chặn ghi đồng thời trong lúc backfill (lỗi ngay nếu không ở trong transaction)
LOCK TABLE documents, stocktake_lines IN EXCLUSIVE MODE;

CREATE TABLE stocktake_count_history (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  document_id bigint NOT NULL REFERENCES documents,
  line_id     bigint NOT NULL REFERENCES stocktake_lines,
  sku_id      bigint NOT NULL REFERENCES skus,
  lot_id      bigint NOT NULL,
  counted_by  bigint NOT NULL REFERENCES app_users,
  counted_at  timestamptz NOT NULL,
  counted_qty bigint NOT NULL CHECK (counted_qty >= 0),
  system_qty  bigint NOT NULL,
  source      text NOT NULL DEFAULT 'COUNT' CHECK (source IN ('COUNT','BACKFILL')),
  request_id  uuid UNIQUE,
  FOREIGN KEY (lot_id, sku_id) REFERENCES lots(id, sku_id),
  CHECK ((source = 'COUNT') = (request_id IS NOT NULL))
);
CREATE INDEX ix_count_history_doc_user ON stocktake_count_history(document_id, counted_by);
CREATE INDEX ix_count_history_line ON stocktake_count_history(line_id);

-- Đợt đang DRAFT lúc áp V2: có thể đã mất người đếm cũ, không cho đếm tiếp hay duyệt
CREATE TABLE stocktake_unverifiable (
  document_id bigint PRIMARY KEY REFERENCES documents,
  flagged_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO stocktake_count_history
  (document_id, line_id, sku_id, lot_id, counted_by, counted_at, counted_qty, system_qty, source)
SELECT document_id, id, sku_id, lot_id, counted_by, counted_at, counted_qty, system_qty, 'BACKFILL'
FROM stocktake_lines WHERE counted_qty IS NOT NULL ORDER BY id;

INSERT INTO stocktake_unverifiable(document_id)
SELECT id FROM documents WHERE doc_type = 'STOCKTAKE' AND status = 'DRAFT';

DO $$
DECLARE ids text;
BEGIN
  SELECT string_agg(document_id::text, ', ' ORDER BY document_id) INTO ids FROM stocktake_unverifiable;
  IF ids IS NOT NULL THEN
    RAISE WARNING 'Cần hủy và đếm lại các đợt kiểm kê DRAFT: %', ids;
  END IF;
END $$;

------------------------------------------------------------------ bất biến
CREATE TRIGGER trg_count_history_immutable BEFORE UPDATE OR DELETE ON stocktake_count_history
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER trg_count_history_no_truncate BEFORE TRUNCATE ON stocktake_count_history
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
CREATE TRIGGER trg_unverifiable_immutable BEFORE UPDATE OR DELETE ON stocktake_unverifiable
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER trg_unverifiable_no_truncate BEFORE TRUNCATE ON stocktake_unverifiable
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
CREATE TRIGGER trg_stocktake_line_no_truncate BEFORE TRUNCATE ON stocktake_lines
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();

-- Lịch sử chỉ được chèn từ trigger của stocktake_lines
CREATE FUNCTION guard_count_history_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() < 2 THEN PERFORM fail('SI001','Không chèn lịch sử đếm trực tiếp'); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_count_history_insert BEFORE INSERT ON stocktake_count_history
  FOR EACH ROW EXECUTE FUNCTION guard_count_history_insert();

------------------------------------------------------------------ dòng kiểm kê
-- Số đếm chỉ đổi qua record_stocktake_count(). Được phép trực tiếp: tạo dòng chưa đếm,
-- sửa ghi chú, xóa số đếm hiện tại (lịch sử vẫn còn), xóa dòng chưa từng đếm.
CREATE OR REPLACE FUNCTION guard_stocktake_line() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    PERFORM require_draft(OLD.document_id);
    IF (TG_OP = 'DELETE' OR (NEW.id, NEW.document_id, NEW.sku_id, NEW.lot_id)
          IS DISTINCT FROM (OLD.id, OLD.document_id, OLD.sku_id, OLD.lot_id))
       AND EXISTS (SELECT 1 FROM stocktake_count_history WHERE line_id = OLD.id) THEN
      PERFORM fail('SI001','Dòng đã từng được đếm, không được xóa hay đổi phiếu/lô');
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  END IF;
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
  ELSIF current_setting('smartinv.counting', true) = NEW.document_id::text THEN
    NEW.system_qty := coalesce((SELECT b.quantity FROM stock_balances b
        JOIN documents d ON d.location_id = b.location_id
        WHERE d.id = NEW.document_id AND b.lot_id = NEW.lot_id), 0);
    NEW.counted_at := clock_timestamp();
  ELSIF TG_OP = 'INSERT' OR (NEW.counted_qty, NEW.system_qty, NEW.counted_at, NEW.counted_by)
        IS DISTINCT FROM (OLD.counted_qty, OLD.system_qty, OLD.counted_at, OLD.counted_by) THEN
    PERFORM fail('SI001','Chỉ ghi số đếm qua record_stocktake_count()');
  END IF;
  RETURN NEW;
END $$;

-- Mỗi lần ghi qua function sinh đúng một dòng lịch sử, trong cùng transaction
CREATE FUNCTION log_stocktake_count() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.counted_qty IS NOT NULL
     AND current_setting('smartinv.counting', true) = NEW.document_id::text THEN
    INSERT INTO stocktake_count_history
      (document_id, line_id, sku_id, lot_id, counted_by, counted_at, counted_qty, system_qty, request_id)
    VALUES (NEW.document_id, NEW.id, NEW.sku_id, NEW.lot_id, NEW.counted_by, NEW.counted_at,
            NEW.counted_qty, NEW.system_qty,
            current_setting('smartinv.count_request')::uuid);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER trg_stocktake_line_log AFTER INSERT OR UPDATE ON stocktake_lines
  FOR EACH ROW EXECUTE FUNCTION log_stocktake_count();

------------------------------------------------------------------ ghi nhận đếm
-- Ghi một lần đếm hoặc đếm lại. Không kiểm tra vai trò (Backend lo), chỉ cần người dùng đang hoạt động.
-- Thứ tự khóa: request_id -> phiếu -> SKU (post_document không dùng khóa request_id nên không tạo vòng chờ).
-- Nội dung idempotency = (phiếu, lô, người đếm, số đếm). p_note KHÔNG thuộc nội dung:
-- gửi lại cùng request_id với ghi chú khác trả kết quả cũ và không đổi ghi chú.
CREATE FUNCTION record_stocktake_count(
  p_doc bigint, p_lot bigint, p_actor bigint, p_qty bigint, p_request_id uuid, p_note text DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE d documents; h stocktake_count_history; v_sku bigint; v_line bigint;
BEGIN
  IF p_qty IS NULL OR p_request_id IS NULL THEN PERFORM fail('SI004','Thiếu số đếm hoặc request_id'); END IF;
  IF NOT EXISTS (SELECT 1 FROM app_users WHERE id = p_actor AND is_active) THEN
    PERFORM fail('SI002','Người đếm không hợp lệ');
  END IF;
  -- Hai request cùng request_id (kể cả khác SKU) xếp hàng ở đây; request sau thấy lịch sử của request trước
  PERFORM pg_advisory_xact_lock(hashtextextended(p_request_id::text, 0));
  SELECT sku_id INTO v_sku FROM lots WHERE id = p_lot;
  IF v_sku IS NULL THEN PERFORM fail('SI004','Lô không tồn tại'); END IF;

  -- FOR SHARE: chờ nếu phiếu đang được duyệt, và chặn duyệt đến khi đếm xong
  SELECT * INTO d FROM documents WHERE id = p_doc FOR SHARE;
  PERFORM 1 FROM skus WHERE id = v_sku FOR NO KEY UPDATE;

  -- Gửi lại cùng request_id: không chụp lại, kể cả khi phiếu đã được duyệt sau đó
  SELECT * INTO h FROM stocktake_count_history WHERE request_id = p_request_id;
  IF h.id IS NOT NULL THEN
    IF (h.document_id, h.lot_id, h.counted_by, h.counted_qty)
       IS DISTINCT FROM (p_doc, p_lot, p_actor, p_qty) THEN
      PERFORM fail('SI409','request_id đã dùng cho nội dung khác');
    END IF;
    RETURN h.line_id;
  END IF;

  IF d.id IS NULL OR d.doc_type <> 'STOCKTAKE' THEN PERFORM fail('SI004','Phiếu không phải kiểm kê'); END IF;
  IF d.status <> 'DRAFT' THEN PERFORM fail('SI001','Chỉ đếm trên phiếu DRAFT'); END IF;
  IF EXISTS (SELECT 1 FROM stocktake_unverifiable WHERE document_id = p_doc) THEN
    PERFORM fail('SI005','Đợt kiểm kê mở trước V2: hãy hủy và tạo đợt mới');
  END IF;

  PERFORM set_config('smartinv.counting', p_doc::text, true);
  PERFORM set_config('smartinv.count_request', p_request_id::text, true);
  UPDATE stocktake_lines SET counted_qty = p_qty, counted_by = p_actor, note = coalesce(p_note, note)
  WHERE document_id = p_doc AND lot_id = p_lot RETURNING id INTO v_line;
  IF v_line IS NULL THEN
    INSERT INTO stocktake_lines(document_id, sku_id, lot_id, counted_qty, counted_by, note)
    VALUES (p_doc, v_sku, p_lot, p_qty, p_actor, p_note) RETURNING id INTO v_line;
  END IF;
  PERFORM set_config('smartinv.counting', '', true);
  RETURN v_line;
END $$;

------------------------------------------------------------------ ghi sổ
CREATE OR REPLACE FUNCTION post_document(p_doc bigint, p_actor bigint, p_request_id uuid, p_payload_hash text)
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
    IF d.doc_type = 'REVERSAL' AND p_actor = d.created_by THEN
      PERFORM fail('SI002','Người yêu cầu đảo không được tự duyệt');
    END IF;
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
    IF EXISTS (SELECT 1 FROM stocktake_unverifiable WHERE document_id = d.id) THEN
      PERFORM fail('SI005','Đợt kiểm kê mở trước V2, không xác minh được người đếm: hãy hủy và tạo đợt mới');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM stocktake_lines WHERE document_id = d.id AND counted_qty IS NOT NULL) THEN
      PERFORM fail('SI005','Chưa đếm dòng nào');
    END IF;
    IF EXISTS (SELECT 1 FROM stocktake_count_history WHERE document_id = d.id AND counted_by = p_actor) THEN
      PERFORM fail('SI002','Người đã trực tiếp đếm không được duyệt đợt kiểm kê');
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
