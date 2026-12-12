# Suite Invariants (3.3.4): bat bien toan cuc cua so cai tren TOAN BO database thu nghiem, chay SAU moi suite ghi kho
# (Receipts, Issues, Wastes, Reversals, Integration, Performance) va TRUOC LastOwner. Chi doc. Chi dung ky tu ASCII (PowerShell 5.1).
# Cung dieu kien voi backend/src/test/kotlin/.../inventory/LedgerInvariants.kt.
Register-Suite -Name 'Invariants' -Kind 'Api' -Order 89 -Description 'Bat bien so cai toan cuc: ton = so cai, khong am (hien tai va lich su), audit, tieu thu' -Body {
    function Assert-ZeroRows {
        param([string]$Sql, [string]$What)
        $n = Get-DbScalar $Sql
        Assert-Equal 0 $n ($What + ': so vi pham')
    }

    Test-Case 'co du lieu de kiem tra (so cai khong rong)' {
        Assert-True ([long](Get-DbScalar 'SELECT count(*) FROM stock_movements') -gt 0) 'so cai rong'
    } -NeedsDb

    Test-Case 'ton hien tai = tong bien dong theo tung lo va dia diem' {
        Assert-ZeroRows "SELECT count(*) FROM (SELECT lot_id, location_id, sum(qty_delta) s FROM stock_movements GROUP BY lot_id, location_id) m FULL JOIN stock_balances b ON b.lot_id = m.lot_id AND b.location_id = m.location_id WHERE coalesce(m.s, 0) <> coalesce(b.quantity, 0)" 'ton != so cai'
    } -NeedsDb

    Test-Case 'khong co ton am hien tai' {
        Assert-ZeroRows 'SELECT count(*) FROM stock_balances WHERE quantity < 0' 'ton am'
    } -NeedsDb

    Test-Case 'ton lich su khong am theo tung lo, thu tu (occurred_at, id)' {
        Assert-ZeroRows 'SELECT count(*) FROM (SELECT sum(qty_delta) OVER (PARTITION BY lot_id, location_id ORDER BY occurred_at, id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS running FROM stock_movements) x WHERE running < 0' 'ton lich su am'
    } -NeedsDb

    Test-Case 'bien dong cua moi phieu da ghi khop tong so luong cac dong phieu' {
        Assert-ZeroRows "SELECT count(*) FROM documents d WHERE d.status IN ('POSTED','REVERSED') AND d.doc_type IN ('OPENING','RECEIPT','ISSUE','WASTE') AND (SELECT coalesce(sum(base_qty), 0) FROM document_lines l WHERE l.document_id = d.id) <> (SELECT coalesce(sum(abs(qty_delta)), 0) FROM stock_movements m WHERE m.document_id = d.id)" 'phieu lech so cai'
    } -NeedsDb

    Test-Case 'moi phieu da ghi co dung mot audit POST; khong audit POST mo coi; khoa idempotency tro dung phieu' {
        Assert-ZeroRows "SELECT count(*) FROM documents d WHERE d.status IN ('POSTED','REVERSED') AND (SELECT count(*) FROM audit_log a WHERE a.action = 'POST' AND a.entity_type = 'document' AND a.entity_id = d.id) <> 1" 'phieu khong co dung 1 audit POST'
        Assert-ZeroRows "SELECT count(*) FROM audit_log a WHERE a.action = 'POST' AND a.entity_type = 'document' AND NOT EXISTS (SELECT 1 FROM documents d WHERE d.id = a.entity_id)" 'audit POST mo coi'
        Assert-ZeroRows 'SELECT count(*) FROM idempotency_keys k WHERE NOT EXISTS (SELECT 1 FROM documents d WHERE d.id = k.document_id)' 'khoa idempotency mo coi'
    } -NeedsDb

    Test-Case 'FEFO_OVERRIDE chi la audit bo sung: moi audit FEFO_OVERRIDE gan voi phieu da ghi co audit POST' {
        Assert-ZeroRows "SELECT count(*) FROM audit_log f WHERE f.action = 'FEFO_OVERRIDE' AND NOT EXISTS (SELECT 1 FROM audit_log a WHERE a.action = 'POST' AND a.entity_type = 'document' AND a.entity_id = f.entity_id)" 'FEFO_OVERRIDE khong co POST'
    } -NeedsDb

    Test-Case 'tieu thu theo ngay (v_daily_consumption) = tong xuat ISSUE da ghi, khong tinh huy' {
        Assert-ZeroRows "SELECT abs((SELECT coalesce(sum(qty), 0) FROM v_daily_consumption) - (SELECT coalesce(-sum(m.qty_delta), 0) FROM stock_movements m JOIN documents d ON d.id = m.document_id WHERE d.doc_type = 'ISSUE' AND d.status = 'POSTED'))" 'lech tieu thu'
    } -NeedsDb

    Test-Case 'dao phieu va huy DRAFT (3.4.1): chi phieu da ghi co bien dong; phieu dao = am phieu goc theo lo; REVERSED <=> co phieu dao POSTED; audit APPROVE/CANCEL dung mot' {
        Assert-ZeroRows "SELECT count(*) FROM stock_movements m JOIN documents d ON d.id = m.document_id WHERE d.status NOT IN ('POSTED','REVERSED')" 'bien dong cua phieu chua ghi'
        Assert-ZeroRows "SELECT count(*) FROM documents r WHERE r.doc_type = 'REVERSAL' AND r.status = 'POSTED' AND EXISTS (SELECT 1 FROM (SELECT lot_id, sum(qty_delta) q FROM stock_movements WHERE document_id = r.id GROUP BY lot_id) a FULL JOIN (SELECT lot_id, -sum(qty_delta) q FROM stock_movements WHERE document_id = r.reverses_document_id GROUP BY lot_id) b ON a.lot_id = b.lot_id WHERE a.q IS DISTINCT FROM b.q)" 'phieu dao lech phieu goc'
        Assert-ZeroRows "SELECT count(*) FROM documents o WHERE (o.status = 'REVERSED') <> EXISTS (SELECT 1 FROM documents r WHERE r.reverses_document_id = o.id AND r.doc_type = 'REVERSAL' AND r.status = 'POSTED')" 'REVERSED khong khop phieu dao'
        Assert-ZeroRows "SELECT count(*) FROM documents r WHERE r.doc_type = 'REVERSAL' AND r.status = 'POSTED' AND (SELECT count(*) FROM audit_log a WHERE a.action = 'APPROVE' AND a.entity_type = 'document' AND a.entity_id = r.id) <> 1" 'phieu dao khong co dung 1 APPROVE'
        Assert-ZeroRows "SELECT count(*) FROM documents d WHERE d.status = 'CANCELLED' AND (SELECT count(*) FROM audit_log a WHERE a.action = 'CANCEL' AND a.entity_type = 'document' AND a.entity_id = d.id) <> 1" 'phieu huy khong co dung 1 CANCEL'
    } -NeedsDb

    Test-Case 'kiem ke (3.4.2): moi audit STOCKTAKE_COUNT co dong lich su dem tuong ung (request_id)' {
        Assert-ZeroRows "SELECT count(*) FROM audit_log a WHERE a.action = 'STOCKTAKE_COUNT' AND NOT EXISTS (SELECT 1 FROM stocktake_count_history h WHERE h.document_id = a.entity_id AND CAST(h.request_id AS text) = a.detail ->> 'request_id')" 'audit dem khong co lich su'
    } -NeedsDb

    Test-Case 'duyet kiem ke (3.4.3): bien dong khop dieu chinh; phieu qua API co dung mot audit APPROVE; audit APPROVE thuoc phieu POSTED (fixture SQL khong co STOCKTAKE_CREATE nen chi chiu kiem tra khop so cai)' {
        Assert-ZeroRows "SELECT count(*) FROM documents d WHERE d.doc_type = 'STOCKTAKE' AND d.status = 'POSTED' AND EXISTS (SELECT 1 FROM (SELECT lot_id, qty_delta AS q, occurred_at AS t FROM stock_movements WHERE document_id = d.id) a FULL JOIN (SELECT lot_id, counted_qty - system_qty AS q, counted_at AS t FROM stocktake_lines WHERE document_id = d.id AND counted_qty <> system_qty) b ON a.lot_id = b.lot_id WHERE a.q IS DISTINCT FROM b.q OR a.t IS DISTINCT FROM b.t)" 'bien dong kiem ke != dieu chinh'
        Assert-ZeroRows "SELECT count(*) FROM documents d WHERE d.doc_type = 'STOCKTAKE' AND d.status = 'POSTED' AND EXISTS (SELECT 1 FROM audit_log c WHERE c.action = 'STOCKTAKE_CREATE' AND c.entity_type = 'document' AND c.entity_id = d.id) AND (SELECT count(*) FROM audit_log b WHERE b.action = 'APPROVE' AND b.entity_type = 'document' AND b.entity_id = d.id AND b.detail ->> 'type' = 'STOCKTAKE') <> 1" 'phieu qua API thieu/thua audit APPROVE'
        Assert-ZeroRows "SELECT count(*) FROM audit_log a WHERE a.action = 'APPROVE' AND a.entity_type = 'document' AND a.detail ->> 'type' = 'STOCKTAKE' AND (NOT EXISTS (SELECT 1 FROM documents d WHERE d.id = a.entity_id AND d.doc_type = 'STOCKTAKE' AND d.status = 'POSTED') OR (SELECT count(*) FROM audit_log b WHERE b.action = 'APPROVE' AND b.entity_type = 'document' AND b.entity_id = a.entity_id AND b.detail ->> 'type' = 'STOCKTAKE') <> 1)" 'audit APPROVE khong thuoc phieu POSTED'
    } -NeedsDb

    Test-Case 'tong /api/inventory/stock (qua API, moi trang) = tong stock_balances' {
        $tok = (Get-Actor 'MANAGER').Token
        $sum = [long]0
        $page = 0
        while ($page -lt 500) {
            $r = Invoke-Api GET ('/api/inventory/stock?hasStock=false&size=100&page=' + $page) -Token $tok
            Assert-Status $r @(200) 'stock trang'
            $items = @($r.Body.items)
            foreach ($i in $items) { $sum += [long]$i.quantity }
            if ($items.Count -lt 100) { break }
            $page++
        }
        Assert-Equal (Get-DbScalar 'SELECT coalesce(sum(quantity), 0) FROM stock_balances') $sum 'tong ton qua API'
    } -NeedsDb
}
