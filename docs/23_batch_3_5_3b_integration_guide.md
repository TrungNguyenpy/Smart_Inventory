# Đợt 3.5.3b: gắn đơn đặt vào phiếu nhập

Ngày: 13/12/2026. Trạng thái: **COMPLETED** (chủ dự án nghiệm thu 13/12/2026). Baseline trước đợt: Test-All 788 (commit `5af69e8`). Không migration mới, không đổi dependency.

## 1. API

`POST /api/receipts` và `POST /api/receipts/preview`: mỗi dòng nhận thêm trường tùy chọn `expectedOrderId` (số nguyên dương).

```json
{
  "requestId": "9b2f6c1e-3a55-4f0a-9a57-0f6f0a1b2c3d",
  "lines": [
    { "skuId": 12, "unitId": 31, "enteredQty": 2, "lotCode": "A1", "expiryDate": "2027-03-01", "expectedOrderId": 7 }
  ]
}
```

Dòng phiếu trong `GET /api/documents/{id}`, trong kết quả tạo phiếu và trong preview có thêm `expectedOrderId` (null nếu không gắn).

## 2. Lỗi

| HTTP | code | Khi nào |
|---|---|---|
| 422 | `VALIDATION_FAILED` | `expectedOrderId` không dương, hoặc gửi ở `POST /api/openings` |
| 422 | `EXPECTED_ORDER_MISMATCH` | đơn không tồn tại hoặc thuộc SKU khác |
| 409 | `EXPECTED_ORDER_CLOSED` | đơn đã đóng |

`violations[].field` chỉ đúng dòng (`lines[i].expectedOrderId`). Một phiếu có cả hai loại lỗi đơn thì trả `EXPECTED_ORDER_MISMATCH`. Lỗi ở một dòng thì cả phiếu không được ghi.

## 3. Hành vi

- Ghi sổ phiếu nhập cộng `received_qty`; đảo phiếu trừ lại. Đơn đã đóng vẫn đóng sau khi đảo.
- Nhiều dòng có thể gắn cùng một đơn; một phiếu có thể gắn nhiều đơn.
- Nhận thiếu, đủ, dư đều giữ đơn `OPEN` (đóng tay). `remainingQty` không âm.
- STAFF được gắn đơn khi nhập (D2).
- Gợi ý nhập: hàng nhận được chuyển từ O sang tồn, nên IP không đổi khi không nhận dư.

## 4. Tích hợp

1. Giải nén `phase03_batch353b.zip` đè lên thư mục gốc repo (đang ở `5af69e8` hoặc mới hơn, không có thay đổi chưa commit).
2. Kiểm tra: `git status`.

## 5. Chạy và kiểm thử (PowerShell)

```powershell
.\ops\Test-All.ps1
```

Kỳ vọng 808 PASS: Gradle 584, suite Unit 590, E2E 218 (`ExpectedOrders` thêm 3 ca).

## 6. Đã chạy và chưa chạy

Đã chạy trong môi trường của trợ lý (không có Docker, Gradle, PowerShell):

- Biên dịch bằng kotlinc 2.0.21 với stub Spring (dự án dùng Kotlin 2.4.21).
- Unit test: `ExpectedOrderLinkTest` 5/5, `InboundRequestParserTest` 8/8, `PayloadCanonicalizerTest` 7/7 (bằng bộ chạy tự viết, không phải JUnit).
- Service nhập, preview, đảo phiếu, đóng đơn chạy thật trên PostgreSQL 16 qua lớp JDBC thay thế Spring: 140/140 kiểm tra, gồm 30 lượt nhập và đóng đơn đồng thời.

Chủ dự án chạy trên Windows: `.\ops\Test-All.ps1` 808/808 PASS, 0 FAIL, 0 SKIP (runId 20261213-160841-259e), gồm `ExpectedOrderReceiptIT` 12 ca và E2E `ExpectedOrders` 9/9.

## 7. Checklist nghiệm thu

- [x] `.\ops\Test-All.ps1` 808/808 PASS.
- [x] `ExpectedOrderReceiptIT` 12/12, E2E `ExpectedOrders` đạt đủ.
- [ ] Commit, push, CI xanh.
- [x] Chủ dự án xác nhận COMPLETED.

## 8. Vấn đề còn mở: `AuditFailureRollbackIT` chập chờn

- Lần chạy runId 20261213-160213-86a5: 1/584 test trượt, đăng nhập chủ quán trả 401. Lần chạy lại đạt, không sửa mã.
- Log của test cho thấy context Spring đầu tiên khởi động mà không nạp thành phần của ứng dụng: `Found 0 JPA repository interfaces`, `Using generated security password` (không có `SecurityConfig`), không có log tạo OWNER và log đăng nhập thất bại. Vì vậy bảo mật mặc định của Spring Boot trả 401.
- Chưa rõ vì sao bước quét class không thấy gì. Giả thuyết chưa kiểm chứng: tiến trình khác tác động vào `backend\build` khi đang chạy.
- Nếu lặp lại: chép `backend\build\test-results\test\TEST-*.xml` của lớp trượt trước khi chạy lại (lệnh `clean` sẽ xóa), rồi đề xuất cách sửa để duyệt.
