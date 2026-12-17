import { ApiError, toApiError } from "./problem";
import { emitSessionSignal, sessionEpoch, StaleSessionError } from "./session-events";

/**
 * GET trả về văn bản JSON gốc, để đọc số mà `response.json()` làm tròn (số nguyên vượt 2^53).
 * Xử lý phiên và lỗi giống `apiFetch` (không sửa `apiFetch` dùng chung): 401 `UNAUTHENTICATED` và `SESSION_CHANGED`
 * phát tín hiệu; phiên đã đổi thì bỏ kết quả.
 */
export async function fetchJsonText(path: string, signal?: AbortSignal): Promise<string> {
  const startedIn = sessionEpoch();
  const discardIfStale = () => {
    if (startedIn !== sessionEpoch()) throw new StaleSessionError();
  };
  let response: Response;
  try {
    response = await fetch(path, { method: "GET", headers: { Accept: "application/json" }, cache: "no-store", credentials: "same-origin", signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(0, "NETWORK_ERROR", "Mất kết nối tới máy chủ web.");
  }
  discardIfStale();
  if (!response.ok) {
    const failure = await toApiError(response);
    discardIfStale();
    if (failure.status === 401 && failure.code === "UNAUTHENTICATED") emitSessionSignal("unauthenticated");
    if (failure.code === "SESSION_CHANGED") emitSessionSignal("changed");
    throw failure;
  }
  const text = await response.text();
  discardIfStale();
  return text;
}
