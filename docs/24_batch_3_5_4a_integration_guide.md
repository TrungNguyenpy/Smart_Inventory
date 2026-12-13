# Đợt 3.5.4a: đọc nhật ký thao tác

Ngày: 13/12/2026. Trạng thái: **COMPLETED** (chủ dự án nghiệm thu 13/12/2026). Baseline trước đợt: Test-All 808 (commit `4ea7516`). Không migration, không đổi dependency.

## 1. API

`GET /api/audit-logs` (OWNER, MANAGER). STAFF nhận 403 `FORBIDDEN`, không token nhận 401.

| Tham số | Ý nghĩa |
|---|---|
| `from`, `to` | `yyyy-MM-dd`, ngày Việt Nam, tính cả hai đầu |
| `actorId`, `entityId` | số nguyên dương |
| `action`, `entityType` | khớp chính xác, phân biệt hoa thường, 1-50 ký tự; giá trị lạ cho trang rỗng |
| `page`, `size` | mặc định 0 và 20; `size` 1-100 |

Tham số sai: 422 `VALIDATION_FAILED` kèm `errors[]`.

```json
{
  "items": [
    {
      "id": 41,
      "actor": { "id": 2, "fullName": "Quản lý A" },
      "action": "CREATE",
      "entityType": "SUPPLIER",
      "entityId": 7,
      "detail": { "name": "NCC Sữa" },
      "createdAt": "2026-12-13T09:15:02.123456Z"
    }
  ],
  "page": 0, "size": 20, "totalItems": 1, "totalPages": 1
}
```

`createdAt` là thời điểm có kèm múi giờ; phía client đổi sang giờ địa phương khi hiển thị.

## 2. Giá trị đang được ghi

| `entityType` | `action` |
|---|---|
| `USER` | `BOOTSTRAP`, `CREATE`, `UPDATE`, `CHANGE_ROLE`, `DEACTIVATE`, `ACTIVATE`, `RESET_PASSWORD`, `CHANGE_PASSWORD` |
| `SKU` | `CREATE`, `UPDATE`, `DEACTIVATE`, `ACTIVATE`, `ADD_UNIT` |
| `SUPPLIER` | `CREATE`, `UPDATE`, `DEACTIVATE`, `ACTIVATE` |
| `document` | `POST`, `REQUEST_REVERSAL`, `APPROVE`, `CANCEL`, `STOCKTAKE_CREATE`, `STOCKTAKE_COUNT` |
| `expected_order` | `EXPECTED_ORDER_CREATE`, `EXPECTED_ORDER_RESCHEDULE`, `EXPECTED_ORDER_CLOSE` |

## 3. Tích hợp

Giải nén `phase03_batch354a.zip` đè lên thư mục gốc repo (đang ở `4ea7516`, không có thay đổi chưa commit), rồi `git status`.

## 4. Chạy và kiểm thử (PowerShell)

```powershell
.\ops\Test-All.ps1
```

Kỳ vọng 824 PASS: Gradle 597, suite Unit 603, E2E 221 (`Audit` thêm 3 ca).

## 5. Đã chạy và chưa chạy

Đã chạy trong môi trường của trợ lý (không có Docker, Gradle, PowerShell):

- Biên dịch bằng kotlinc 2.0.21 với stub Spring và Jackson.
- `AuditLogParserTest` 4/4 (bằng bộ chạy tự viết).
- `AuditLogService` chạy thật trên PostgreSQL 16 qua lớp JDBC thay thế Spring: 11/11 kiểm tra và đo 100.004 dòng.

Chủ dự án chạy trên Windows: `.\ops\Test-All.ps1` 824/824 PASS, 0 FAIL, 0 SKIP (runId 20261213-163535-c6ba), gồm `AuditLogApiIT` 9 ca và E2E `Audit` 17/17. Build thật và cách trả `detail` qua `@JsonRawValue` đã được kiểm trong lần chạy này.

## 6. Checklist nghiệm thu

- [x] `.\ops\Test-All.ps1` 824/824 PASS.
- [ ] Commit, push, CI xanh.
- [x] Chủ dự án xác nhận COMPLETED.
