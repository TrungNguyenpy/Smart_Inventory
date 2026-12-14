// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { handleLogin, handleLogout } from "@/server/session-handlers";
import { APP, fakeToken, startFakeBackend } from "./fake-backend";

let backend: Awaited<ReturnType<typeof startFakeBackend>>;
const token = fakeToken("7");
const user = { id: 7, username: "owner", fullName: "Chủ kho", role: "OWNER" };
const success = { accessToken: token, tokenType: "Bearer", expiresAt: "2026-12-14T17:00:00Z", user };

beforeAll(async () => {
  backend = await startFakeBackend();
});
afterAll(() => backend.close());
beforeEach(() => {
  backend.seen.length = 0;
  backend.respond((_, response) => response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(success)));
});

function login(origin: string, appOrigins = [APP]) {
  return handleLogin(
    new Request(`${origin}/bff/session/login`, {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ username: "owner", password: "mat-khau-du-dai" }),
    }),
    { backendUrl: backend.url, appOrigins },
  );
}

describe("đăng nhập", () => {
  it("đặt cookie httpOnly và không trả token về trình duyệt", async () => {
    const response = await login(APP);
    const cookie = response.headers.get("set-cookie")!;
    expect(cookie).toContain(`si_session=${token}`);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Expires=Mon, 14 Dec 2026 17:00:00 GMT");
    expect(cookie).not.toContain("Secure");
    const text = await response.text();
    expect(text).not.toContain(token);
    expect(text).not.toContain("accessToken");
    expect(JSON.parse(text)).toEqual({ user, expiresAt: success.expiresAt });
  });

  it("thêm Secure khi origin là HTTPS", async () => {
    const response = await login("https://kho.example", ["https://kho.example"]);
    expect(response.headers.get("set-cookie")).toContain("; Secure");
  });

  it("từ chối origin lạ, không gọi Backend", async () => {
    const response = await login("http://evil.example");
    expect(response.status).toBe(403);
    expect(backend.seen).toHaveLength(0);
  });

  it("giữ nguyên 429 và Retry-After, không đặt cookie", async () => {
    backend.respond((_, response) =>
      response.writeHead(429, { "Content-Type": "application/problem+json", "Retry-After": "900" }).end('{"code":"LOGIN_THROTTLED"}'),
    );
    const response = await login(APP);
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("900");
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("phản hồi sai hợp đồng thì 502", async () => {
    backend.respond((_, response) => response.writeHead(200).end("không phải JSON"));
    expect((await login(APP)).status).toBe(502);
  });
});

describe("đăng xuất", () => {
  const config = { backendUrl: "http://127.0.0.1:1", appOrigins: [APP] };

  it("xóa cookie", () => {
    const response = handleLogout(new Request(`${APP}/bff/session/logout`, { method: "POST", headers: { origin: APP } }), config);
    expect(response.status).toBe(204);
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
  });

  it("cần đúng origin", () => {
    const response = handleLogout(new Request(`${APP}/bff/session/logout`, { method: "POST" }), config);
    expect(response.status).toBe(403);
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});
