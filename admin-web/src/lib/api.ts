import { ApiError, toApiError } from "./problem";

type Options = {
  method?: "GET" | "POST" | "PUT" | "PATCH";
  json?: unknown;
  /** Bắt buộc với request ghi qua proxy: ID người đang thao tác, để phát hiện phiên đã đổi. */
  userId?: number;
};

/** Chỉ gọi cùng origin. Cookie phiên do trình duyệt gửi; mã này không bao giờ thấy token. */
export async function apiFetch<T>(path: string, { method = "GET", json, userId }: Options = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (json !== undefined) headers["Content-Type"] = "application/json";
  if (userId !== undefined) headers["X-SI-User"] = String(userId);

  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body: json === undefined ? undefined : JSON.stringify(json),
      cache: "no-store",
      credentials: "same-origin",
    });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "Mất kết nối tới máy chủ web.");
  }
  if (!response.ok) throw await toApiError(response);
  return (response.status === 204 ? undefined : await response.json()) as T;
}

export function asApiError(error: unknown): ApiError {
  return error instanceof ApiError ? error : new ApiError(0, "UNKNOWN", "Đã xảy ra lỗi không mong đợi.");
}
