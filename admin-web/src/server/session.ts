export const SESSION_COOKIE = "si_session";

export function readSessionToken(request: Request): string | null {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0 || part.slice(0, separator).trim() !== SESSION_COOKIE) continue;
    const value = part.slice(separator + 1).trim();
    // Chỉ nhận đúng dạng JWT để giá trị lạ không đi vào header Authorization.
    return /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value) ? value : null;
  }
  return null;
}

/**
 * ID người dùng trong token, KHÔNG xác minh chữ ký. Chỉ dùng để phát hiện tab cũ sau khi đổi tài khoản;
 * việc xác thực và phân quyền vẫn do Backend làm.
 */
export function tokenSubject(token: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { sub?: unknown };
    return typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

function cookie(value: string, secure: boolean, attributes: string): string {
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; ${attributes}${secure ? "; Secure" : ""}`;
}

export function sessionCookie(token: string, expiresAt: Date, secure: boolean): string {
  return cookie(token, secure, `Expires=${expiresAt.toUTCString()}`);
}

export function clearedSessionCookie(secure: boolean): string {
  return cookie("", secure, "Max-Age=0");
}
