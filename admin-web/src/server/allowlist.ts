/**
 * Endpoint Backend được phép đi qua proxy, theo `docs/28`. Test `allowlist.test.ts` đối chiếu danh sách này với tài liệu.
 * `POST /api/auth/login` cố ý KHÔNG có: phản hồi của nó chứa token, chỉ được gọi từ route đăng nhập của web.
 */
export const ALLOWED_ENDPOINTS = [
  "GET /api/auth/me",
  "POST /api/auth/change-password",

  "GET /api/users",
  "GET /api/users/{id}",
  "POST /api/users",
  "PATCH /api/users/{id}",
  "PUT /api/users/{id}/role",
  "POST /api/users/{id}/activate",
  "POST /api/users/{id}/deactivate",
  "POST /api/users/{id}/reset-password",

  "GET /api/locations",
  "GET /api/locations/{id}",

  "GET /api/suppliers",
  "GET /api/suppliers/{id}",
  "POST /api/suppliers",
  "PUT /api/suppliers/{id}",
  "POST /api/suppliers/{id}/activate",
  "POST /api/suppliers/{id}/deactivate",

  "GET /api/skus",
  "GET /api/skus/{id}",
  "GET /api/skus/{id}/units",
  "POST /api/skus",
  "PUT /api/skus/{id}",
  "POST /api/skus/{id}/activate",
  "POST /api/skus/{id}/deactivate",
  "POST /api/skus/{id}/units",

  "POST /api/receipts/preview",
  "POST /api/receipts",
  "POST /api/openings",
  "POST /api/issues/preview",
  "POST /api/issues",
  "POST /api/wastes/preview",
  "POST /api/wastes",

  "GET /api/documents",
  "GET /api/documents/{id}",
  "POST /api/documents/{id}/cancel",
  "POST /api/reversals",
  "POST /api/reversals/{id}/approve",

  "POST /api/stocktakes",
  "GET /api/stocktakes/{id}",
  "POST /api/stocktakes/{id}/counts",
  "GET /api/stocktakes/{id}/counts",
  "POST /api/stocktakes/{id}/approve",

  "GET /api/inventory/stock",
  "GET /api/inventory/lots",
  "GET /api/inventory/movements",
  "GET /api/alerts",
  "GET /api/replenishment/suggestions",
  "GET /api/replenishment/suggestions/{skuId}",

  "GET /api/expected-orders",
  "GET /api/expected-orders/{id}",
  "POST /api/expected-orders",
  "POST /api/expected-orders/{id}/reschedule",
  "POST /api/expected-orders/{id}/close",

  "GET /api/audit-logs",

  "POST /api/imports/skus/preview",
  "POST /api/imports/skus",
  "POST /api/imports/openings/preview",
  "POST /api/imports/openings",
] as const;

const rules = ALLOWED_ENDPOINTS.map((entry) => {
  const [method, template] = entry.split(" ") as [string, string];
  return { method, pattern: new RegExp(`^${template.replace(/\{[A-Za-z]+\}/g, "\\d{1,19}")}$`) };
});

/** `pathname` phải là đường dẫn thô của URL: mọi ký tự mã hóa hay đoạn lạ đều không khớp. */
export function isAllowed(method: string, pathname: string): boolean {
  return rules.some((rule) => rule.method === method && rule.pattern.test(pathname));
}
