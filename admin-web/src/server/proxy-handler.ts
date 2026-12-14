import { isAllowed } from "./allowlist";
import type { WebConfig } from "./config";
import { correlationIdOf, hasAllowedOrigin, mediaType, readLimited } from "./http";
import { problem } from "./problem";
import { clearedSessionCookie, readSessionToken, tokenSubject } from "./session";

export const LIMITS = {
  jsonBytes: 256 * 1024,
  /** Khớp `spring.servlet.multipart.max-request-size` (1100KB) của Backend. */
  multipartBytes: 1100 * 1024,
  timeoutMs: 30_000,
  importTimeoutMs: 90_000,
} as const;

const RESPONSE_HEADERS = ["content-type", "retry-after", "idempotent-replayed", "x-request-id"];

function backendPath(location: string, backendUrl: string): string | null {
  try {
    const url = new URL(location, backendUrl);
    return url.pathname.startsWith("/api/") ? `${url.pathname}${url.search}` : null;
  } catch {
    return null;
  }
}

export async function handleProxy(request: Request, config: WebConfig, limits: Partial<typeof LIMITS> = {}): Promise<Response> {
  const limit = { ...LIMITS, ...limits };
  const { pathname, search, protocol } = new URL(request.url);
  const context = { instance: pathname, correlationId: correlationIdOf(request) };
  const method = request.method;
  const isWrite = method !== "GET";

  if (!isAllowed(method, pathname)) {
    return problem(404, "NOT_FOUND", "Không có endpoint này.", context);
  }
  if (isWrite && !hasAllowedOrigin(request, config.appOrigins)) {
    return problem(403, "ORIGIN_NOT_ALLOWED", "Yêu cầu đến từ địa chỉ không được phép. Kiểm tra APP_ORIGINS.", context);
  }

  const token = readSessionToken(request);
  if (!token) {
    return problem(401, "UNAUTHENTICATED", "Phiên đăng nhập không còn. Vui lòng đăng nhập lại.", context);
  }
  if (isWrite && request.headers.get("x-si-user") !== tokenSubject(token)) {
    return problem(409, "SESSION_CHANGED", "Bạn đã đăng nhập tài khoản khác. Tải lại trang rồi thao tác lại.", context);
  }

  const headers = new Headers({ Authorization: `Bearer ${token}`, "X-Request-Id": context.correlationId });
  for (const name of ["accept", "content-type"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  const isImport = pathname.startsWith("/api/imports/");
  let body: Uint8Array<ArrayBuffer> | undefined;
  if (isWrite) {
    const bytes = await readLimited(request, isImport ? limit.multipartBytes : limit.jsonBytes);
    if (bytes === null) {
      return problem(413, isImport ? "FILE_TOO_LARGE" : "PAYLOAD_TOO_LARGE", "Dữ liệu gửi lên quá lớn.", context);
    }
    if (bytes.byteLength > 0) {
      const expected = isImport ? "multipart/form-data" : "application/json";
      if (mediaType(request) !== expected) {
        return problem(415, "UNSUPPORTED_MEDIA_TYPE", `Endpoint này chỉ nhận ${expected}.`, context);
      }
      body = bytes;
    }
  }

  let upstream: Response;
  let payload: ArrayBuffer;
  try {
    upstream = await fetch(`${config.backendUrl}${pathname}${search}`, {
      method,
      headers,
      body,
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(isImport ? limit.importTimeoutMs : limit.timeoutMs),
    });
    payload = await upstream.arrayBuffer();
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    // Chỉ ghi mã dò log và loại lỗi: không ghi header, body hay query.
    console.error(`[proxy] ${context.correlationId} ${method} ${pathname}: ${timedOut ? "timeout" : "unreachable"}`);
    return timedOut
      ? problem(504, "BACKEND_TIMEOUT", "Máy chủ xử lý quá lâu. Chưa rõ thao tác đã được thực hiện hay chưa.", context)
      : problem(502, "BACKEND_UNAVAILABLE", "Không kết nối được máy chủ xử lý.", context);
  }

  if (upstream.status >= 300 && upstream.status < 400) {
    return problem(502, "BACKEND_UNAVAILABLE", "Máy chủ xử lý trả về chuyển hướng không được hỗ trợ.", context);
  }

  const out = new Headers({ "Cache-Control": "no-store" });
  for (const name of RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) out.set(name, value);
  }
  const location = upstream.headers.get("location");
  const path = location ? backendPath(location, config.backendUrl) : null;
  if (path) out.set("Location", path);
  if (upstream.status === 401) out.append("Set-Cookie", clearedSessionCookie(protocol === "https:"));

  const empty = upstream.status === 204 || upstream.status === 205;
  return new Response(empty ? null : payload, { status: upstream.status, headers: out });
}
