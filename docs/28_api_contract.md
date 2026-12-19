# Smart Inventory — 28. Hợp đồng API Backend (V1)

Ngày: 14/12/2026. Viết tay từ mã nguồn tại commit `0ecec3e` (60 endpoint). Danh sách endpoint và quyền đã đối chiếu với `RoleMatrixIT`; 79 lớp request/response đã được quét: tên mọi trường đều xuất hiện trong tài liệu. Phép quét không kiểm từng trường nằm đúng kiểu nào, không kiểm kiểu dữ liệu, mã lỗi, mô tả hành vi, và không sinh từ OpenAPI. Khi tài liệu và mã khác nhau, mã đúng: hãy báo để sửa tài liệu.

## 1. Quy ước chung

### 1.1 Truyền tải
- JSON UTF-8. Riêng `/api/imports/*` dùng `multipart/form-data`.
- Xác thực: `Authorization: Bearer <accessToken>`. Vai trò đọc lại từ database ở mỗi request.
- Công khai: `POST /api/auth/login` và `GET /actuator/health`.
- `X-Request-Id`: client được gửi (8-64 ký tự `A-Z a-z 0-9 . _ -`), server trả lại trong header; thiếu hoặc sai dạng thì server tự sinh. Đây là mã dò log, **không phải** `requestId` idempotency trong body.

### 1.2 Cột "Quyền"
`Public` không cần token; `*` mọi vai trò đã đăng nhập; `M` OWNER, MANAGER; `O` chỉ OWNER.

### 1.3 Phân trang
- Tham số `page` (từ 0), `size` (1-100, mặc định 20; riêng kiểm kê mặc định 50).
- Trả về `{items, page, size, totalItems, totalPages}` (ký hiệu `Page<T>`).
- Không có tham số sắp xếp; mỗi danh sách có thứ tự cố định ghi ở từng mục.

### 1.4 Kiểu dữ liệu
- Số lượng tồn (`quantity`, `baseQty`, `...Qty` kiểu số nguyên) là **đơn vị gốc** (`g`, `ml`, `piece`).
- `enteredQty`, `factor`: số lượng theo đơn vị đã chọn và hệ số. Quy đổi ra số lẻ của đơn vị gốc bị từ chối, không làm tròn.
- Ngày: `yyyy-MM-dd`. Thời điểm: ISO-8601 kèm múi giờ; `occurredAt` gửi lên bắt buộc có múi giờ.
- Bộ lọc `from`/`to` là ngày theo `Asia/Ho_Chi_Minh`, gồm cả hai đầu.
- Trường ghi `?` có thể `null`.

### 1.5 `requestId` (idempotency)
- UUID trong body (import tồn đầu: trường form). Client sinh **một lần cho một ý định ghi** và giữ nguyên khi gửi lại.
- Gửi lại cùng người, cùng thao tác, cùng nội dung: trả kết quả đã lưu, status 200, header `Idempotent-Replayed: true`.
- Cùng `requestId` mà khác nội dung, người hoặc thao tác: 409 `IDEMPOTENCY_CONFLICT`, không ghi gì.

### 1.6 Thời gian của phiếu
`occurredAt` bỏ trống = giờ server. Không ở tương lai, không cũ quá 48 giờ, không trước mốc đếm của kiểm kê đã duyệt (422 `INVALID_TIME`). Cũ hơn 5 phút cần OWNER/MANAGER (403 `PERMISSION_DENIED`).

### 1.7 Lỗi (RFC 9457, `application/problem+json`)
```json
{"type":"urn:smartinventory:problem:validation-failed","title":"Dữ liệu không hợp lệ","status":422,
 "detail":"Dữ liệu gửi lên không hợp lệ.","instance":"/api/receipts","code":"VALIDATION_FAILED",
 "requestId":"...","errors":[{"field":"lines[0].enteredQty","message":"phải lớn hơn 0"}]}
```
- Client phân nhánh theo `code`, không theo `title`/`detail`.
- `errors[]` là `{field, message}`; riêng import CSV là `{row, field, message}`.
- Một số mã kèm dữ liệu ở cấp ngoài cùng (mục 9).
- Tham số kiểu số/boolean sai dạng ở `locations`, `suppliers`, `skus`, `users` và `{id}` không phải số trả 400 `BAD_REQUEST`; ở các API còn lại, tham số lọc sai trả 422 `VALIDATION_FAILED`.

## 2. Xác thực (3 endpoint)

| Quyền | Endpoint | Body | Trả về |
|---|---|---|---|
| Public | `POST /api/auth/login` | `{username, password}` | 200 `{accessToken, tokenType:"Bearer", expiresAt, user:{id, username, fullName, role}}` |
| `*` | `GET /api/auth/me` | | 200 `{id, username, fullName, role}` |
| `*` | `POST /api/auth/change-password` | `{currentPassword, newPassword}` | 204 |

- Token sống 8 giờ; không có refresh token, không có API đăng xuất, không thu hồi từng token. Khóa tài khoản chặn ngay.
- Sai 5 lần theo (username, IP) hoặc 30 lần theo IP trong 15 phút: khóa 15 phút, 429 `LOGIN_THROTTLED` kèm `Retry-After`.
- Mật khẩu: tối thiểu 12 ký tự, tối đa 72 byte UTF-8, không trùng tên đăng nhập.
- Lỗi: 401 `INVALID_CREDENTIALS`; 422 `INVALID_CURRENT_PASSWORD`.

## 3. Người dùng (8 endpoint, `O`)

| Endpoint | Tham số / body | Trả về |
|---|---|---|
| `GET /api/users` | `q, role, active, page, size`; sắp theo username | `Page<User>` |
| `GET /api/users/{id}` | | `User` |
| `POST /api/users` | `{username, fullName, role, password}` | 201 `User` |
| `PATCH /api/users/{id}` | `{fullName}` | `User` |
| `PUT /api/users/{id}/role` | `{role}` | `User` |
| `POST /api/users/{id}/activate` | | `User` |
| `POST /api/users/{id}/deactivate` | | `User` |
| `POST /api/users/{id}/reset-password` | `{newPassword}` | 204 |

`User` = `{id, username, fullName, role, active, createdAt}`. `role`: `OWNER`, `MANAGER`, `STAFF`. `username`: 3-50 ký tự `a-z 0-9 . _ -` (tự đổi về chữ thường).
Lỗi: 409 `USERNAME_TAKEN`, 409 `LAST_OWNER`, 422 `SELF_RESET_NOT_ALLOWED`.

## 4. Danh mục

### 4.1 Địa điểm (2, chỉ đọc)
| Quyền | Endpoint | Trả về |
|---|---|---|
| `*` | `GET /api/locations?page&size` | `Page<{id, code, name}>` |
| `*` | `GET /api/locations/{id}` | `{id, code, name}` |

### 4.2 Nhà cung cấp (6)
| Quyền | Endpoint | Tham số / body | Trả về |
|---|---|---|---|
| `*` | `GET /api/suppliers` | `q, active, page, size`; sắp theo tên | `Page<Supplier>` |
| `*` | `GET /api/suppliers/{id}` | | `Supplier` |
| `M` | `POST /api/suppliers` | `{name, leadTimeDays?}` | 201 `Supplier` |
| `M` | `PUT /api/suppliers/{id}` | `{name, leadTimeDays?}` | `Supplier` |
| `M` | `POST /api/suppliers/{id}/activate` | | `Supplier` |
| `M` | `POST /api/suppliers/{id}/deactivate` | | `Supplier` |

`Supplier` = `{id, name, leadTimeDays?, active}`. Lỗi: 409 `SUPPLIER_NAME_TAKEN`.
**PUT thay toàn bộ:** bỏ `leadTimeDays` là xóa giá trị đang có.

### 4.3 SKU và đơn vị (8)
| Quyền | Endpoint | Tham số / body | Trả về |
|---|---|---|---|
| `*` | `GET /api/skus` | `q` (mã/tên), `category, active, supplierId, page, size`; sắp theo mã | `Page<SkuListItem>` |
| `*` | `GET /api/skus/{id}` | | `Sku` |
| `*` | `GET /api/skus/{id}/units` | | `[{id, code, factor}]` |
| `M` | `POST /api/skus` | `{code, name, baseUnit, trackExpiry, category?, minStock?, supplierId?, leadTimeDays?, reviewDays?, safetyDays?, expiryWarnDays?, shelfLifeDays?, manualDailyUsage?, orderPackQty?, moqQty?}` | 201 `Sku` |
| `M` | `PUT /api/skus/{id}` | `{name, minStock, reviewDays, safetyDays, expiryWarnDays, category?, supplierId?, leadTimeDays?, shelfLifeDays?, manualDailyUsage?, orderPackQty?, moqQty?}` | `Sku` |
| `M` | `POST /api/skus/{id}/activate` | | `Sku` |
| `M` | `POST /api/skus/{id}/deactivate` | | `Sku` |
| `M` | `POST /api/skus/{id}/units` | `{code, factor}` (`factor` >= 2) | 201 `Sku` |

- `SkuListItem` = `{id, code, name, category?, baseUnit, trackExpiry, minStock, supplierId?, active}`. `Sku` thêm `{leadTimeDays?, reviewDays, safetyDays, expiryWarnDays, shelfLifeDays?, manualDailyUsage?, orderPackQty?, moqQty?, createdAt, units[]}`.
- Mặc định khi tạo: `minStock` 0, `reviewDays` 7, `safetyDays` 2, `expiryWarnDays` 7.
- `code`: 2-40 ký tự `A-Z 0-9 . _ -` (tự đổi chữ hoa); `name` 1-150; `category` tối đa 60; `baseUnit`: `g`, `ml`, `piece`.
- `code`, `baseUnit`, `trackExpiry` không sửa được. Đơn vị không sửa, không xóa; quy cách mới là đơn vị mới.
- **PUT thay toàn bộ:** trường tùy chọn bị bỏ sẽ thành `null`. Form sửa phải gửi lại mọi giá trị đang có.
- Lỗi: 409 `SKU_CODE_TAKEN`, `UNIT_CODE_TAKEN`.

## 5. Phiếu kho

### 5.1 Nhập và tồn đầu (3)
| Quyền | Endpoint | Body | Trả về |
|---|---|---|---|
| `*` | `POST /api/receipts/preview` | `{occurredAt?, lines[]}` | 200 `ReceiptPreview` (không ghi) |
| `*` | `POST /api/receipts` | `{requestId, occurredAt?, note?, confirmLargeQuantity?, lines[]}` | 201 `Document` + `Location` |
| `M` | `POST /api/openings` | như trên | 201 `Document` + `Location` |

- Dòng: `{skuId, unitId, enteredQty, lotCode?, expiryDate?, unitCost?, expectedOrderId?}`; 1-200 dòng; `note` tối đa 500.
- `expiryDate` bắt buộc với SKU theo dõi hạn, cấm với SKU khác. `expectedOrderId` chỉ cho phiếu nhập.
- Bỏ `lotCode`: server sinh `R<docId>-<n>` (nhập) hoặc `O<docId>-<n>` (tồn đầu).
- Lô đã có: hạn phải trùng; STAFF không được gửi `unitCost`.
- `ReceiptPreview` = `{occurredAt, lines[{index, skuId, skuCode, unitId, unitCode, enteredQty, factor, baseQty, baseUnit, display, expiryDate?, expectedOrderId?}], requiresConfirmation, largeQuantities[], warnings[]}`.
- Lỗi: 409 `CONFIRMATION_REQUIRED` (`items[]` = `{skuId, requestedBaseQty, thresholdBaseQty, previousReceipts}`; gửi lại cùng `requestId` với `confirmLargeQuantity: true`), 409 `LOT_CONFLICT`, 422 `UNIT_COST_NOT_ALLOWED` (STAFF gửi `unitCost` ở BẤT KỲ dòng nào, lô mới hay lô có sẵn, từ 4.5S), 422 `STOCK_TOTAL_OVERFLOW` (tổng tồn SKU sau phiếu vượt 9223372036854775807 đơn vị gốc; `items[]` = `{skuId, skuCode, currentQty, addQty, maxQty}`, số dạng chuỗi; từ 4.5S, cũng áp cho tồn đầu, duyệt đảo phiếu xuất/hủy và duyệt kiểm kê có chênh lệch tăng), `SKU_INACTIVE`, `LOT_EXPIRED`, `EXPECTED_ORDER_MISMATCH`, 409 `EXPECTED_ORDER_CLOSED`.

### 5.2 Xuất (2)
| Quyền | Endpoint | Body | Trả về |
|---|---|---|---|
| `*` | `POST /api/issues/preview` | `{occurredAt?, lines[]}` | 200 `IssuePreview` (không ghi) |
| `*` | `POST /api/issues` | `{requestId, occurredAt?, note?, lines[]}` | 201 `Document` + `Location` |

- Dòng: `{skuId, unitId, enteredQty, lotId?, fefoOverrideReason?}`. Chỉ định `lotId` cần OWNER/MANAGER và lý do 3-200 ký tự; không chỉ định thì phân bổ FEFO.
- `IssuePreview` = `{occurredAt, feasible, lines[], shortages[], candidates[], note}`; `lines[]` có `{index, skuId, skuCode, lotId, lotCode, expiryDate?, unitId, unitCode, enteredQty, factor, baseQty, baseUnit, display, fefoOverride}`.
- `candidates[]` = `{skuId, lotId, lotCode, expiryDate?, daysLeft?, expired, currentQty, availableAtTime, fefoRank?}`.
- Thiếu tồn: 409 `INSUFFICIENT_STOCK` hoặc `INSUFFICIENT_STOCK_AT_TIME`, `items[]` = `{code, skuId, skuCode, lotId?, lotCode?, requested, availableAtTime, availableNow, baseUnit}`. Không ghi một phần.
- Lỗi khác: 403 `PERMISSION_DENIED`, 422 `LOT_EXPIRED`.

### 5.3 Hủy hàng (2)
| Quyền | Endpoint | Body | Trả về |
|---|---|---|---|
| `*` | `POST /api/wastes/preview` | `{occurredAt?, lines[]}` | 200 `{occurredAt, feasible, lines[], shortages[], lots[], note}` |
| `*` | `POST /api/wastes` | `{requestId, occurredAt?, reason, lines[]}` | 201 `Document` + `Location` |

Mọi dòng bắt buộc `lotId`; không có `fefoOverrideReason`; `reason` 3-200. Được hủy lô đã hết hạn.

### 5.4 Chứng từ (3)
| Quyền | Endpoint | Tham số / body | Trả về |
|---|---|---|---|
| `*` | `GET /api/documents` | `type, status` (nhiều giá trị, phân tách bằng dấu phẩy), `from, to, skuId, lotId, createdBy, page, size`; mới nhất trước | `Page<DocumentListItem>` |
| `*` | `GET /api/documents/{id}` | | `Document` |
| `*` | `POST /api/documents/{id}/cancel` | `{reason}` | `Document`; hủy lại là replay |

- `type`: `OPENING, RECEIPT, ISSUE, WASTE, STOCKTAKE, REVERSAL`. `status`: `DRAFT, POSTED, REVERSED, CANCELLED`.
- `DocumentListItem` = `{id, type, status, locationCode, occurredAt, createdAt, createdBy{id, fullName}, postedAt?, reason?, lineCount}`.
- `Document` = `{id, type, status, locationCode, occurredAt, createdAt, createdBy, postedAt?, postedBy?, reason?, reversesDocumentId?, reversal?{id, status}, decision?{action, by, at, reason?}, lines[], movements[], warnings[]}`.
- `lines[]` = `{id, skuId, skuCode, skuName, lotId, lotCode, expiryDate?, unitId, unitCode, enteredQty, factor, baseQty, baseUnit, unitCost?, fefoOverrideReason?, expectedOrderId?}`. STAFF luôn nhận `unitCost: null`.
- `movements[]` = `{id, skuId, lotId, lotCode, qtyDelta, occurredAt, createdAt}`. `warnings[]` = `{code:"NEAR_EXPIRY", skuId, lotCode, expiryDate, daysLeft}`.
- Hủy chỉ áp dụng cho `DRAFT`: người tạo hoặc OWNER/MANAGER (403 `PERMISSION_DENIED`, 409 `STATE_CONFLICT`). Đây cũng là cách từ chối yêu cầu đảo.

### 5.5 Đảo phiếu (2, `M`)
| Endpoint | Body | Trả về |
|---|---|---|
| `POST /api/reversals` | `{requestId, documentId, reason}` | 201 `Document` (phiếu REVERSAL, `DRAFT`) |
| `POST /api/reversals/{id}/approve` | `{requestId, reason}` | 200 `Document` (`POSTED`; phiếu gốc thành `REVERSED`) |

Đảo được `OPENING, RECEIPT, ISSUE, WASTE` đang `POSTED`. Người yêu cầu không được tự duyệt.
Lỗi: 403 `PERMISSION_DENIED`; 409 `REVERSAL_PENDING` (`pendingReversalId`), `REVERSAL_NOT_ALLOWED`, `INSUFFICIENT_STOCK` (`items[]`), `STOCKTAKE_CONFLICT` (`stocktakeIds`), `STATE_CONFLICT`.

### 5.6 Kiểm kê (5)
| Quyền | Endpoint | Tham số / body | Trả về |
|---|---|---|---|
| `M` | `POST /api/stocktakes` | `{requestId, reason, skuIds[1..200]}` | 201 `Stocktake` + `Location` |
| `*` | `GET /api/stocktakes/{id}` | `counted, skuId, hasVariance, page, size` | `Stocktake` |
| `*` | `POST /api/stocktakes/{id}/counts` | `{requestId, lotId, unitId, enteredQty, note?}` (0 hợp lệ) | 201 `Count` |
| `*` | `GET /api/stocktakes/{id}/counts` | `lotId, page, size`; mới nhất trước | `Page<Count>` |
| `M` | `POST /api/stocktakes/{id}/approve` | `{requestId, reason}` | 200 `Approval` |

- `Stocktake` = `{id, status, reason?, locationCode, createdAt, createdBy, summary{lines, counted, uncounted, withVariance}, lines: Page<Line>, unlistedLots[{sku, lot, currentQty}], unlistedTotal, unlistedLimit, approval?}`.
- `Line` = `{id, sku{id, code, name, baseUnit}, lot{id, code, expiryDate?}, systemQty?, countedQty?, variance?, variancePercent?, countedAt?, countedBy?, note?, countCount, currentQty}`.
- `Count` = `{id, lineId, stocktakeId, sku, lot, countedQty, systemQty, variance, variancePercent?, countedAt, countedBy, note?, source, superseded}`.
- `Approval` = `{id, status, approval{postedAt, postedBy?, reason?, summary{lines, adjusted, unchanged, increasedLines, decreasedLines}, bySku[]}, adjustments[{sku, lot, systemQty, countedQty, delta, occurredAt, preQty?, driftQty?}]}`. `adjustments` không phân trang (tới 2000 dòng).
- Tối đa 2000 dòng/đợt. Ghi chú 3-200 ký tự, bắt buộc khi lệch > 10% hoặc một bên bằng 0. Người đã đếm không được duyệt.
- Lỗi: 409 `STOCKTAKE_SKU_BUSY` (`skuIds, stocktakeIds`), `STOCKTAKE_INCOMPLETE` (`uncountedTotal, uncountedLines, unlistedTotal, unlistedLots, limit`), `STOCKTAKE_RETROACTIVE` (`total, lines, limit`), `STOCKTAKE_HISTORY_NEGATIVE` (`total, items, limit`), `STOCKTAKE_CONFLICT`, `STATE_CONFLICT`; 422 `EMPTY_SCOPE` (`skuIds`), `LOT_NOT_IN_SCOPE` (`lotId, skuId`), `NOTE_REQUIRED` (`field, systemQty, countedQty, variance`).

## 6. Tra cứu kho và gợi ý

### 6.1 Tồn, lô, sổ cái (3, `*`)
| Endpoint | Tham số | Trả về |
|---|---|---|
| `GET /api/inventory/stock` | `q, category, active, belowMin, hasStock` (mặc định `true`), `supplierId, page, size`; theo mã | `Page<Stock>` |
| `GET /api/inventory/lots` | `skuId, status` (`OK, NEAR, EXPIRED, NO_EXPIRY`), `hasStock` (mặc định `true`), `from, to` (theo hạn), `page, size`; FEFO | `Page<Lot>` |
| `GET /api/inventory/movements` | `skuId, lotId, documentId, type, from, to, page, size`; mới nhất trước; **cần ít nhất một** trong `skuId, lotId, documentId, from, to` | `Page<Movement>` |

- `Stock` = `{skuId, code, name, category?, baseUnit, active, trackExpiry, minStock, quantity, expiredQty, nearExpiryQty, availableQty, lotCount, belowMin, nearestExpiryDate?, nearestDaysLeft?}`. Muốn thấy SKU chưa có tồn phải gửi `hasStock=false`.
- `Lot` = `{lotId, lotCode, skuId, skuCode, skuName, active, baseUnit, expiryDate?, daysLeft?, expiryStatus, quantity, unitCost?}` (STAFF: `unitCost: null`).
- `Movement` = `{id, documentId, docType, skuId, lotId, lotCode, qtyDelta, occurredAt, createdAt, createdBy}`.

### 6.2 Cảnh báo (1, `*`)
`GET /api/alerts?type&skuId&category&page&size` → `Page<Alert>`.
- `type` (nhiều giá trị): `OUT_OF_STOCK, EXPIRED, LOW_STOCK, NEAR_EXPIRY, EXPIRY_RISK, REORDER`; danh sách sắp theo đúng thứ tự này.
- `Alert` = `{type, sku{id, code, name, baseUnit, active}, availableQty, minStock, lot?{id, code}, qty?, expiryDate?, daysLeft?, wasteRiskQty?}`.
- `REORDER` chỉ hiện cho OWNER/MANAGER.

### 6.3 Gợi ý nhập (2, `M`)
| Endpoint | Tham số | Trả về |
|---|---|---|
| `GET /api/replenishment/suggestions` | `needsOrder, supplierId, category, q, page, size`; cần đặt trước, rồi ít ngày còn lại | `Page<Suggestion>` (chỉ SKU hoạt động) |
| `GET /api/replenishment/suggestions/{skuId}` | | `{suggestion, lots[], days[]}`; SKU vô hiệu: 422 `SKU_INACTIVE` |

- `Suggestion` = `{sku{id, code, name, category?, baseUnit, active, supplierId?}, asOf, windowDays, validDays, excludedDays{beforeFirstReceipt, noStock, depleted}, consumedQty, dailyUsage?, usageSource, confidence, leadTimeDays?, reviewDays, safetyDays, minStock, shelfLifeDays?, orderPackQty?, moqQty?, availableQty, usableQty, onOrderQty, safetyStock?, reorderPoint?, inventoryPosition, needsOrder, rawOrderQty?, suggestedQty?, maxOrderQty?, daysOfCover?, negativeHistoryDays, shortageQty, shortageRatio?, warnings[]}`.
- `lots[]` = `{lot, expiryDate?, qty, daysToUse?, usedQty, wasteRiskQty?, usableAfter}`; `days[]` = `{date, consumedQty, status}`.
- Ký hiệu BA: `d`=`dailyUsage`, `D`=`validDays`, `C`=`consumedQty`, `U`=`usableQty`, `O`=`onOrderQty`, `SS`=`safetyStock`, `ROP`=`reorderPoint`, `IP`=`inventoryPosition`, `Q_thô`=`rawOrderQty`, `Q`=`suggestedQty`, `Q_max`=`maxOrderQty`.
- `usageSource`: `HISTORY`, `MANUAL` hoặc `NONE`. `confidence`: `NONE`, `LOW`, `NORMAL`.
- `warnings`: `NEGATIVE_HISTORY, NO_USAGE_DATA, MANUAL_USAGE, LOW_CONFIDENCE, NO_CONSUMPTION, LEAD_TIME_MISSING, BELOW_MIN, SHELF_LIFE_MISSING, EXCEEDS_SHELF_LIFE_LIMIT, EXPIRY_RISK, ORDER_OVERDUE`.

### 6.4 Đơn đã đặt (5)
| Quyền | Endpoint | Tham số / body | Trả về |
|---|---|---|---|
| `*` | `GET /api/expected-orders` | `status` (`OPEN, CLOSED`), `skuId, overdue, page, size`; OPEN trước, theo ngày dự kiến | `Page<Order>` |
| `*` | `GET /api/expected-orders/{id}` | | `Order` |
| `M` | `POST /api/expected-orders` | `{requestId, skuId, unitId, enteredQty, expectedDate}` | 201 `Order` + `Location` |
| `M` | `POST /api/expected-orders/{id}/reschedule` | `{expectedDate}` | `Order` |
| `M` | `POST /api/expected-orders/{id}/close` | | `Order` |

`Order` = `{id, sku{id, code, name, baseUnit, active}, orderedQty, receivedQty, remainingQty, expectedDate, status, overdue, createdBy, createdAt}`. `expectedDate` không trước hôm nay. Dời sang đúng ngày cũ hoặc đóng đơn đã đóng là replay. Nhận dư được phép; đóng đơn là thủ công.
Lỗi: 422 `SKU_INACTIVE`; 409 `STATE_CONFLICT`, `IDEMPOTENCY_CONFLICT`.

## 7. Nhật ký thao tác (1, `M`)
`GET /api/audit-logs?from&to&actorId&action&entityType&entityId&page&size`, mới nhất trước → `Page<{id, actor{id, fullName}, action, entityType, entityId, detail?, createdAt}>`. `detail` là đối tượng JSON.
- `entityType` (đúng hoa thường): `USER, SUPPLIER, SKU, document, expected_order`.
- `action`: `BOOTSTRAP, CHANGE_PASSWORD, CREATE, UPDATE, CHANGE_ROLE, DEACTIVATE, ACTIVATE, RESET_PASSWORD, ADD_UNIT, POST, FEFO_OVERRIDE, REQUEST_REVERSAL, APPROVE, CANCEL, STOCKTAKE_CREATE, STOCKTAKE_COUNT, EXPECTED_ORDER_CREATE, EXPECTED_ORDER_RESCHEDULE, EXPECTED_ORDER_CLOSE`.

## 8. Import CSV (4, `M`)

| Endpoint | Trường form | Trả về |
|---|---|---|
| `POST /api/imports/skus/preview` | `file` | 200 `ImportResult` (không ghi) |
| `POST /api/imports/skus` | `file` | 201 `ImportResult` |
| `POST /api/imports/openings/preview` | `file, occurredAt?` | 200 `ImportResult` (không ghi) |
| `POST /api/imports/openings` | `file, requestId, occurredAt?, note?` | 201 `ImportResult` + `Location`; replay 200 |

- `ImportResult` = `{rows, valid, errors[{row, field, message}], created, documentId?}`. Preview có lỗi vẫn trả 200 với `valid: false`.
- Ghi thật có lỗi: không ghi gì; 409 `SKU_CODE_TAKEN` / `OPENING_EXISTS` khi mọi lỗi là trùng, còn lại 422 `VALIDATION_FAILED`.
- File: tối đa 1 MB (413 `FILE_TOO_LARGE`); UTF-8, hoặc UTF-16 có BOM ("Unicode Text" của Excel). Phân cách `,`, `;` hoặc tab.
- Cột SKU (tối đa 500 dòng): `code, name, category, baseUnit, trackExpiry, minStock, supplierName, leadTimeDays, reviewDays, safetyDays, expiryWarnDays, shelfLifeDays, manualDailyUsage, orderPackQty, moqQty, unit1Code, unit1Factor, unit2Code, unit2Factor`. Bắt buộc `code, name, baseUnit, trackExpiry`.
- Cột tồn đầu (tối đa 200 dòng): `skuCode, unitCode, quantity, lotCode, expiryDate, unitCost`. Bắt buộc 3 cột đầu.
- Ngày `yyyy-MM-dd` hoặc `dd/MM/yyyy`; số thập phân dùng dấu chấm, không dấu phân cách nghìn; ô chữ không bắt đầu bằng `= + - @`.
- Import SKU không có `requestId`: gửi lại file đã ghi sẽ nhận 409 `SKU_CODE_TAKEN`.

## 9. Bảng mã lỗi

| HTTP | `code` |
|---|---|
| 400 | `BAD_REQUEST` |
| 401 | `UNAUTHENTICATED`, `INVALID_CREDENTIALS` |
| 403 | `FORBIDDEN` (thiếu vai trò), `PERMISSION_DENIED` (quy tắc nghiệp vụ) |
| 404 | `NOT_FOUND` |
| 405 / 406 / 415 | `METHOD_NOT_ALLOWED` / `NOT_ACCEPTABLE` / `UNSUPPORTED_MEDIA_TYPE` |
| 409 | `IDEMPOTENCY_CONFLICT`, `STATE_CONFLICT`, `DUPLICATE`, `INSUFFICIENT_STOCK`, `INSUFFICIENT_STOCK_AT_TIME`, `CONFIRMATION_REQUIRED`, `LOT_CONFLICT`, `EXPECTED_ORDER_CLOSED`, `REVERSAL_PENDING`, `REVERSAL_NOT_ALLOWED`, `STOCKTAKE_CONFLICT`, `STOCKTAKE_SKU_BUSY`, `STOCKTAKE_INCOMPLETE`, `STOCKTAKE_RETROACTIVE`, `STOCKTAKE_HISTORY_NEGATIVE`, `SKU_CODE_TAKEN`, `UNIT_CODE_TAKEN`, `SUPPLIER_NAME_TAKEN`, `USERNAME_TAKEN`, `LAST_OWNER`, `OPENING_EXISTS` |
| 413 | `FILE_TOO_LARGE` |
| 422 | `VALIDATION_FAILED`, `INVALID_TIME`, `INVALID_DATA`, `CONSTRAINT_VIOLATION`, `VALUE_OUT_OF_RANGE`, `INVALID_CURRENT_PASSWORD`, `SELF_RESET_NOT_ALLOWED`, `SKU_INACTIVE`, `LOT_EXPIRED`, `UNIT_COST_NOT_ALLOWED`, `STOCK_TOTAL_OVERFLOW`, `EXPECTED_ORDER_MISMATCH`, `EMPTY_SCOPE`, `LOT_NOT_IN_SCOPE`, `NOTE_REQUIRED` |
| 429 | `LOGIN_THROTTLED` |
| 500 | `INTERNAL_ERROR` (không kèm chi tiết; dò bằng `requestId`) |
| 503 | `RETRY_LATER` (kèm `Retry-After`; gửi lại cùng `requestId`) |
