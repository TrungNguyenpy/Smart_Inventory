// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { handleProxy } from "@/server/proxy-handler";
import { APP, fakeToken, startFakeBackend } from "./fake-backend";

let backend: Awaited<ReturnType<typeof startFakeBackend>>;
const token = fakeToken("7");

beforeAll(async () => {
  backend = await startFakeBackend();
});
afterAll(() => backend.close());
beforeEach(() => {
  backend.seen.length = 0;
  backend.respond((_, response) => response.writeHead(200, { "Content-Type": "application/json" }).end('{"ok":true}'));
});

const config = () => ({ backendUrl: backend.url, appOrigins: [APP] });

type Init = { method?: string; headers?: Record<string, string>; body?: BodyInit; signedIn?: boolean };

function call(path: string, { method = "GET", headers = {}, body, signedIn = true }: Init = {}, limits = {}) {
  const base: Record<string, string> = signedIn ? { cookie: `other=1; si_session=${token}` } : {};
  if (method !== "GET") Object.assign(base, { origin: APP, "x-si-user": "7" });
  return handleProxy(new Request(`${APP}${path}`, { method, headers: { ...base, ...headers }, body }), config(), limits);
}

const code = async (response: Response) => ((await response.json()) as { code: string }).code;
const json = { "content-type": "application/json" };

describe("chuyển tiếp", () => {
  it("gắn token từ cookie, không chuyển cookie và Authorization của client", async () => {
    await call("/api/skus?q=s%E1%BB%AFa&page=0", { headers: { authorization: "Bearer gia-mao", "x-forwarded-for": "1.2.3.4" } });
    const [seen] = backend.seen;
    expect(seen!.url).toBe("/api/skus?q=s%E1%BB%AFa&page=0");
    expect(seen!.headers.authorization).toBe(`Bearer ${token}`);
    expect(seen!.headers.cookie).toBeUndefined();
    expect(seen!.headers["x-forwarded-for"]).toBeUndefined();
    expect(seen!.headers["x-si-user"]).toBeUndefined();
  });

  it("giữ status và header cần thiết, bỏ header khác, không cho cache", async () => {
    backend.respond((_, response) =>
      response
        .writeHead(201, {
          "Content-Type": "application/json",
          Location: `${backend.url}/api/documents/5`,
          "Idempotent-Replayed": "true",
          "Retry-After": "3",
          "Set-Cookie": "x=1",
          "X-Internal": "bi-mat",
        })
        .end('{"id":5}'),
    );
    const response = await call("/api/receipts", { method: "POST", headers: json, body: "{}" });
    expect(response.status).toBe(201);
    expect(response.headers.get("location")).toBe("/api/documents/5");
    expect(response.headers.get("idempotent-replayed")).toBe("true");
    expect(response.headers.get("retry-after")).toBe("3");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("x-internal")).toBeNull();
    expect(await response.json()).toEqual({ id: 5 });
  });

  it("chuyển multipart nguyên từng byte và giữ boundary", async () => {
    const bytes = Buffer.concat([
      Buffer.from('--XyZ\r\nContent-Disposition: form-data; name="file"; filename="a.csv"\r\n\r\n'),
      Buffer.from([0xff, 0xfe, 0x41, 0x00, 0x00, 0xd8]),
      Buffer.from("\r\n--XyZ--\r\n"),
    ]);
    await call("/api/imports/skus/preview", {
      method: "POST",
      headers: { "content-type": "multipart/form-data; boundary=XyZ" },
      body: new Uint8Array(bytes),
    });
    expect(backend.seen[0]!.headers["content-type"]).toBe("multipart/form-data; boundary=XyZ");
    expect(backend.seen[0]!.body.equals(bytes)).toBe(true);
  });

  it("không đổi nội dung JSON, kể cả số thập phân dài", async () => {
    const body = '{"requestId":"a","lines":[{"enteredQty":"0.100000000000000001"}]}';
    await call("/api/receipts", { method: "POST", headers: json, body });
    expect(backend.seen[0]!.body.toString()).toBe(body);
  });

  it("dùng lại mã dò log hợp lệ, tự sinh khi sai dạng", async () => {
    await call("/api/auth/me", { headers: { "x-request-id": "abc-12345678" } });
    await call("/api/auth/me", { headers: { "x-request-id": "x y" } });
    expect(backend.seen[0]!.headers["x-request-id"]).toBe("abc-12345678");
    expect(backend.seen[1]!.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("chặn trước khi tới Backend", () => {
  it.each([
    ["POST", "/api/auth/login"],
    ["GET", "/api/actuator/health"],
    ["GET", "/api/users/abc"],
    ["GET", "/api/users/1%2F2"],
    ["GET", "/api/users/"],
    ["POST", "/api/alerts"],
  ])("%s %s trả 404", async (method, path) => {
    const response = await call(path, { method, headers: json, body: method === "GET" ? undefined : "{}" });
    expect(response.status).toBe(404);
    expect(backend.seen).toHaveLength(0);
  });

  it.each([undefined, "http://evil.example", "http://127.0.0.1:3000", "null"])("từ chối request ghi có Origin %s", async (origin) => {
    const headers: Record<string, string> = { cookie: `si_session=${token}`, "x-si-user": "7", ...json };
    if (origin) headers.origin = origin;
    const response = await handleProxy(new Request(`${APP}/api/suppliers`, { method: "POST", headers, body: "{}" }), config());
    expect(response.status).toBe(403);
    expect(await code(response)).toBe("ORIGIN_NOT_ALLOWED");
    expect(backend.seen).toHaveLength(0);
  });

  it("chưa có cookie thì 401", async () => {
    const response = await call("/api/auth/me", { signedIn: false });
    expect(response.status).toBe(401);
    expect(await code(response)).toBe("UNAUTHENTICATED");
    expect(backend.seen).toHaveLength(0);
  });

  it("tab của tài khoản khác bị 409 SESSION_CHANGED", async () => {
    const response = await call("/api/suppliers", { method: "POST", headers: { ...json, "x-si-user": "8" }, body: "{}" });
    expect(response.status).toBe(409);
    expect(await code(response)).toBe("SESSION_CHANGED");
    expect(backend.seen).toHaveLength(0);
  });

  it("body quá lớn thì 413", async () => {
    const response = await call("/api/suppliers", { method: "POST", headers: json, body: "x".repeat(20) }, { jsonBytes: 10 });
    expect(response.status).toBe(413);
    expect(backend.seen).toHaveLength(0);
  });

  it("sai Content-Type thì 415", async () => {
    const response = await call("/api/suppliers", { method: "POST", headers: { "content-type": "text/plain" }, body: "{}" });
    expect(response.status).toBe(415);
    expect(backend.seen).toHaveLength(0);
  });
});

describe("lỗi từ Backend", () => {
  it("giữ nguyên RFC 9457 và xóa cookie khi 401", async () => {
    const problem = '{"status":401,"code":"UNAUTHENTICATED"}';
    backend.respond((_, response) => response.writeHead(401, { "Content-Type": "application/problem+json" }).end(problem));
    const response = await call("/api/auth/me");
    expect(response.headers.get("content-type")).toBe("application/problem+json");
    expect(response.headers.get("set-cookie")).toContain("si_session=; ");
    expect(await response.text()).toBe(problem);
  });

  it("quá thời gian thì 504", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    backend.respond(() => {});
    const response = await call("/api/auth/me", {}, { timeoutMs: 50 });
    expect(response.status).toBe(504);
  });

  it("không kết nối được thì 502, log không chứa token hay query", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const request = new Request(`${APP}/api/skus?q=bi-mat`, { headers: { cookie: `si_session=${token}` } });
    const response = await handleProxy(request, { backendUrl: "http://127.0.0.1:1", appOrigins: [APP] });
    expect(response.status).toBe(502);
    const written = log.mock.calls.flat().join(" ");
    expect(written).not.toContain(token);
    expect(written).not.toContain("bi-mat");
  });
});
