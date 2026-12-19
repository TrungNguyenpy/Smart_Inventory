import { assertSafeIds, decodeExact } from "./exact-decode";
import { stringifyExact } from "./exact-json";
import { ApiError, toApiError } from "./problem";
import { emitSessionSignal, sessionEpoch, StaleSessionError } from "./session-events";

/**
 * GET trả về văn bản JSON gốc, để đọc số mà `response.json()` làm tròn (số nguyên vượt 2^53).
 * Xử lý phiên và lỗi giống `apiFetch` (không sửa `apiFetch` dùng chung): 401 `UNAUTHENTICATED` và `SESSION_CHANGED`
 * phát tín hiệu; phiên đã đổi thì bỏ kết quả.
 * Đợt 4.4a: mọi ID trong phản hồi được kiểm trên chữ gốc (`UNSAFE_ID`).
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
    const errorText = await response.text();
    const failure = await toApiError(new Response(errorText, { status: response.status, headers: response.headers }));
    discardIfStale();
    if (failure.status === 401 && failure.code === "UNAUTHENTICATED") emitSessionSignal("unauthenticated");
    if (failure.code === "SESSION_CHANGED") emitSessionSignal("changed");
    assertSafeIds(errorText, response.status);
    throw failure;
  }
  const text = await response.text();
  discardIfStale();
  assertSafeIds(text, response.status);
  return text;
}

/** GET rồi `JSON.parse` sau khi đã kiểm ID. Dùng cho dữ liệu không có số lượng cần giữ nguyên văn. */
export async function fetchGuarded<T>(path: string, signal?: AbortSignal): Promise<T> {
  return JSON.parse(await fetchJsonText(path, signal)) as T;
}

/** GET giữ số lượng/giá đúng từng chữ số (xem `exact-decode.ts`). */
export async function fetchExact<T>(path: string, signal?: AbortSignal): Promise<T> {
  return decodeExact<T>(await fetchJsonText(path, signal));
}

export type ExactResponse<T> = { data: T; status: number; replayed: boolean };

/**
 * POST giữ nguyên chữ số cả hai chiều: số lượng/giá truyền bằng `JsonNumber`.
 * Lỗi là `ApiError` như `apiFetch`, riêng trường mở rộng (`items`...) giữ số lượng nguyên văn.
 */
export async function sendExact<T>(path: string, { json, userId, signal }: { json: unknown; userId: number; signal?: AbortSignal }): Promise<ExactResponse<T>> {
  return sendBody<T>(path, stringifyExact(json), { userId, signal }); // lỗi định dạng lộ ra trước khi gửi
}

/** Gửi đúng chuỗi thân request đã có: dùng khi gửi lại một lần ghi chưa rõ kết quả (đợt 4.4b). */
export async function sendBody<T>(path: string, body: string, options: { userId: number; signal?: AbortSignal }): Promise<ExactResponse<T>> {
  return sendRequest<T>(path, body, options);
}

/** Import CSV: cùng chính sách phiên/ID với JSON; trình duyệt tự đặt multipart boundary. */
export async function sendMultipart<T>(path: string, body: FormData, options: { userId: number; signal?: AbortSignal }): Promise<ExactResponse<T>> {
  return sendRequest<T>(path, body, options);
}

async function sendRequest<T>(path: string, body: string | FormData, { userId, signal }: { userId: number; signal?: AbortSignal }): Promise<ExactResponse<T>> {
  const startedIn = sessionEpoch();
  const discardIfStale = () => {
    if (startedIn !== sessionEpoch()) throw new StaleSessionError();
  };
  let response: Response;
  let text: string;
  try {
    response = await fetch(path, {
      method: "POST",
      headers: { Accept: "application/json", ...(typeof body === "string" ? { "Content-Type": "application/json" } : {}), "X-SI-User": String(userId) },
      body,
      cache: "no-store",
      credentials: "same-origin",
      signal,
    });
    text = await response.text(); // mất kết nối giữa chừng cũng là "chưa rõ kết quả"
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(0, "NETWORK_ERROR", "Mất kết nối tới máy chủ web.");
  }
  discardIfStale();

  if (!response.ok) {
    const failure = await toApiError(new Response(text, { status: response.status, headers: response.headers }));
    discardIfStale();
    if (failure.status === 401 && failure.code === "UNAUTHENTICATED") emitSessionSignal("unauthenticated");
    if (failure.code === "SESSION_CHANGED") emitSessionSignal("changed");
    let exact: Record<string, unknown> = {};
    try {
      exact = decodeExact<Record<string, unknown>>(text, response.status);
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
    const extensions = Object.fromEntries(Object.keys(failure.extensions).map((key) => [key, exact[key]]));
    throw new ApiError(failure.status, failure.code, failure.detail, failure.correlationId, failure.errors, failure.retryAfterSeconds, extensions);
  }

  let data: T;
  try {
    data = decodeExact<T>(text, response.status);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new ApiError(response.status, "BAD_RESPONSE", "Phản hồi của máy chủ không đọc được.");
  }
  return { data, status: response.status, replayed: response.headers.get("idempotent-replayed") === "true" };
}
