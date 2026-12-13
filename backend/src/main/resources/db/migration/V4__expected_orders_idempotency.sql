-- V4: idempotency cho tạo đơn đã đặt (QĐ2). Không sửa V1/V2/V3.
-- NULL cho dòng có sẵn (nâng cấp từ V3).
ALTER TABLE expected_orders
  ADD COLUMN request_id   uuid,
  ADD COLUMN payload_hash text,
  ADD CONSTRAINT ck_expected_orders_request
    CHECK ((request_id IS NULL) = (payload_hash IS NULL)),
  ADD CONSTRAINT uq_expected_orders_request UNIQUE (request_id);
