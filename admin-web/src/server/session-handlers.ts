import { assertSafeIds } from "@/lib/exact-decode";
import { ApiError } from "@/lib/problem";
import type { WebConfig } from "./config";
import { correlationIdOf, hasAllowedOrigin, mediaType, readLimited } from "./http";
import { problem } from "./problem";
import { clearedSessionCookie, sessionCookie } from "./session";

const LOGIN_BODY_BYTES = 4 * 1024;
const LOGIN_TIMEOUT_MS = 15_000;

function isSecure(request: Request): boolean {
  return (request.headers.get("origin") ?? "").startsWith("https:");
}

function originProblem(context: { instance: string; correlationId: string }): Response {
  return problem(403, "ORIGIN_NOT_ALLOWED", "Yêu cầu đến từ địa chỉ không được phép. Kiểm tra APP_ORIGINS.", context);
}

type BackendLogin = {
  accessToken: string;
  expiresAt: string;
  user: { id: number; username: string; fullName: string; role: string };
};

export async function handleLogin(request: Request, config: WebConfig): Promise<Response> {
  const context = { instance: new URL(request.url).pathname, correlationId: correlationIdOf(request) };
  if (!hasAllowedOrigin(request, config.appOrigins)) return originProblem(context);

  const bytes = await readLimited(request, LOGIN_BODY_BYTES);
  if (bytes === null) return problem(413, "PAYLOAD_TOO_LARGE", "Dữ liệu gửi lên quá lớn.", context);
  if (mediaType(request) !== "application/json") {
    return problem(415, "UNSUPPORTED_MEDIA_TYPE", "Chỉ nhận application/json.", context);
  }

  let upstream: Response;
  let text: string;
  try {
    upstream = await fetch(`${config.backendUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Request-Id": context.correlationId },
      body: bytes,
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(LOGIN_TIMEOUT_MS),
    });
    text = await upstream.text();
  } catch {
    console.error(`[login] ${context.correlationId}: không gọi được Backend`);
    return problem(502, "BACKEND_UNAVAILABLE", "Không kết nối được máy chủ xử lý.", context);
  }

  if (upstream.status !== 200) {
    if (upstream.status >= 300 && upstream.status < 400) {
      return problem(502, "BACKEND_UNAVAILABLE", "Máy chủ xử lý trả về chuyển hướng không được hỗ trợ.", context);
    }
    const headers = new Headers({ "Cache-Control": "no-store" });
    for (const name of ["content-type", "retry-after", "x-request-id"]) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new Response(text, { status: upstream.status, headers });
  }

  let login: BackendLogin;
  try {
    // Kiểm ID trên chữ gốc: `JSON.parse` sẽ làm tròn trước khi trình duyệt kịp thấy (Q2).
    assertSafeIds(text, 200);
  } catch (error) {
    if (error instanceof ApiError) return problem(502, error.code, error.detail, context);
    throw error;
  }
  try {
    login = JSON.parse(text) as BackendLogin;
  } catch {
    login = {} as BackendLogin;
  }
  const expiresAt = new Date(login.expiresAt);
  if (typeof login.accessToken !== "string" || Number.isNaN(expiresAt.getTime()) || !login.user) {
    return problem(502, "BACKEND_UNAVAILABLE", "Phản hồi đăng nhập không đúng hợp đồng.", context);
  }

  const { id, username, fullName, role } = login.user;
  // Chỉ chép từng trường cho phép: token không bao giờ có trong body trả về trình duyệt.
  return Response.json(
    { user: { id, username, fullName, role }, expiresAt: login.expiresAt },
    {
      headers: {
        "Cache-Control": "no-store",
        "X-Request-Id": context.correlationId,
        "Set-Cookie": sessionCookie(login.accessToken, expiresAt, isSecure(request)),
      },
    },
  );
}

/** Backend không có API đăng xuất: xóa cookie là đủ phía web, token cũ vẫn sống đến khi hết hạn. */
export function handleLogout(request: Request, config: WebConfig): Response {
  const context = { instance: new URL(request.url).pathname, correlationId: correlationIdOf(request) };
  if (!hasAllowedOrigin(request, config.appOrigins)) return originProblem(context);
  return new Response(null, {
    status: 204,
    headers: { "Cache-Control": "no-store", "Set-Cookie": clearedSessionCookie(isSecure(request)) },
  });
}
