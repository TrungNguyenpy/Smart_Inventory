import { assertSafeIds } from "./exact-decode";
import { ApiError, toApiError } from "./problem";
import { emitSessionSignal, sessionEpoch, StaleSessionError } from "./session-events";

type Options = {
  method?: "GET" | "POST" | "PUT" | "PATCH";
  json?: unknown;
  /** Bắt buộc với request ghi qua proxy: ID người đang thao tác, để phát hiện phiên đã đổi. */
  userId?: number;
  signal?: AbortSignal;
};

/** Chỉ gọi cùng origin. Cookie phiên do trình duyệt gửi; mã này không bao giờ thấy token. */
export async function apiFetch<T>(path: string, { method = "GET", json, userId, signal }: Options = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (json !== undefined) headers["Content-Type"] = "application/json";
  if (userId !== undefined) headers["X-SI-User"] = String(userId);

  const startedIn = sessionEpoch();
  const discardIfStale = () => {
    if (startedIn !== sessionEpoch()) throw new StaleSessionError();
  };

  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body: json === undefined ? undefined : JSON.stringify(json),
      cache: "no-store",
      credentials: "same-origin",
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(0, "NETWORK_ERROR", "Mất kết nối tới máy chủ web.");
  }
  discardIfStale();

  // Đợt 4.4b (Q2): mọi ID được kiểm trên chữ gốc, trước khi `JSON.parse` làm tròn.
  const text = response.status === 204 ? "" : await response.text();
  if (!response.ok) {
    const failure = await toApiError(new Response(text, { status: response.status, headers: response.headers }));
    discardIfStale();
    if (failure.status === 401 && failure.code === "UNAUTHENTICATED") emitSessionSignal("unauthenticated");
    if (failure.code === "SESSION_CHANGED") emitSessionSignal("changed");
    assertSafeIds(text, response.status);
    throw failure;
  }
  discardIfStale();
  if (response.status === 204) return undefined as T;
  assertSafeIds(text, response.status);
  return JSON.parse(text) as T;
}

export function asApiError(error: unknown): ApiError {
  return error instanceof ApiError ? error : new ApiError(0, "UNKNOWN", "Đã xảy ra lỗi không mong đợi.");
}
