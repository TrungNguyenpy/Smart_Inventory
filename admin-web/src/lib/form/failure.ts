import type { QueryClient } from "@tanstack/react-query";
import { asApiError } from "@/lib/api";
import { ApiError } from "@/lib/problem";
import { StaleSessionError } from "@/lib/session-events";
import { isDefinitiveRejection } from "@/lib/write-intent";

/**
 * Kết quả của một lần gửi thất bại:
 * - `silent`: phiên hết hạn hoặc đã đổi. Hộp đăng nhập lại hoặc màn đổi tài khoản đã hiện; request chưa ghi gì, form giữ nguyên.
 * - `rejected`: Backend từ chối rõ ràng (4xx), không ghi gì. Hiện lỗi và cho sửa.
 * - `unknown`: mất mạng, hết giờ, 5xx. Chưa biết đã ghi hay chưa: phải kiểm tra bằng cách đọc lại (docs/43 mục 6).
 */
export type Outcome = "silent" | "rejected" | "unknown";

export function classifyFailure(error: unknown): Outcome {
  if (error instanceof StaleSessionError) return "silent";
  if (error instanceof ApiError && (error.code === "UNAUTHENTICATED" || error.code === "SESSION_CHANGED")) return "silent";
  return isDefinitiveRejection(error) ? "rejected" : "unknown";
}

export type SplitErrors = { byField: Record<string, string>; general: ApiError | null };

/**
 * Chia lỗi của Backend: lỗi 422 theo trường vào đúng ô, mã trùng khóa (`taken`) vào ô khóa, còn lại là lỗi chung.
 * Lỗi có `field` không có ô tương ứng được giữ làm lỗi chung để không mất thông tin.
 */
export function splitErrors(error: unknown, fields: readonly string[], taken?: { code: string; field: string; message: string }): SplitErrors {
  const failure = asApiError(error);
  if (taken && failure.code === taken.code) return { byField: { [taken.field]: taken.message }, general: null };
  const byField: Record<string, string> = {};
  let unmapped = failure.errors.length === 0;
  for (const item of failure.errors) {
    if (fields.includes(item.field)) byField[item.field] = byField[item.field] ? `${byField[item.field]}; ${item.message}` : item.message;
    else unmapped = true;
  }
  return { byField, general: unmapped ? failure : null };
}

/**
 * Vai trò đọc lại ở mỗi request. `QueryCache.onError` chỉ thấy lỗi của query, không thấy request ghi gọi thẳng `apiFetch`,
 * nên form phải tự làm mới `me` khi bị 403: menu, nút và quyền trên trang khớp với vai trò hiện tại.
 */
export function refreshRoleOnForbidden(client: QueryClient, error: unknown): void {
  if (error instanceof ApiError && error.code === "FORBIDDEN") void client.invalidateQueries({ queryKey: ["me"] });
}
