// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { handleProxy } from "@/server/proxy-handler";
import { APP, fakeToken, startFakeBackend } from "./fake-backend";

/** Đợt 4.3 dùng PUT và PATCH qua proxy; các test cũ chỉ phủ GET và POST. */
let backend: Awaited<ReturnType<typeof startFakeBackend>>;
const token = fakeToken("7");
const json = { "content-type": "application/json" };

beforeAll(async () => {
  backend = await startFakeBackend();
});
afterAll(() => backend.close());
beforeEach(() => {
  backend.seen.length = 0;
  backend.respond((_, response) => response.writeHead(200, { "Content-Type": "application/json" }).end('{"ok":true}'));
});

const config = () => ({ backendUrl: backend.url, appOrigins: [APP] });

function call(method: string, path: string, headers: Record<string, string> = {}, body: string | undefined = '{"name":"A"}') {
  const base = { cookie: `si_session=${token}`, origin: APP, "x-si-user": "7", ...json };
  return handleProxy(new Request(`${APP}${path}`, { method, headers: { ...base, ...headers }, body }), config());
}

describe("PUT và PATCH", () => {
  it.each([
    ["PUT", "/api/suppliers/5"],
    ["PUT", "/api/skus/5"],
    ["PUT", "/api/users/5/role"],
    ["PATCH", "/api/users/5"],
  ])("%s %s tới Backend với token, đúng method và nguyên body", async (method, path) => {
    const response = await call(method, path);
    expect(response.status).toBe(200);
    const [seen] = backend.seen;
    expect(seen!.method).toBe(method);
    expect(seen!.url).toBe(path);
    expect(seen!.body.toString()).toBe('{"name":"A"}');
    expect(seen!.headers.authorization).toBe(`Bearer ${token}`);
    expect(seen!.headers["x-si-user"]).toBeUndefined();
  });

  it("không đổi body có null: PUT xóa giá trị tùy chọn", async () => {
    await call("PUT", "/api/suppliers/5", {}, '{"name":"A","leadTimeDays":null}');
    expect(backend.seen[0]!.body.toString()).toBe('{"name":"A","leadTimeDays":null}');
  });

  it.each([
    ["PUT", "/api/suppliers/5"],
    ["PATCH", "/api/users/5"],
  ])("%s %s thiếu X-SI-User hoặc sai tài khoản thì 409 SESSION_CHANGED, không tới Backend", async (method, path) => {
    for (const headers of [{ "x-si-user": "8" }, { "x-si-user": "" }]) {
      const response = await call(method, path, headers);
      expect(response.status).toBe(409);
      expect(((await response.json()) as { code: string }).code).toBe("SESSION_CHANGED");
    }
    expect(backend.seen).toHaveLength(0);
  });

  it.each([
    ["PUT", "/api/suppliers/5"],
    ["PATCH", "/api/users/5"],
  ])("%s %s với Origin lạ thì 403 ORIGIN_NOT_ALLOWED", async (method, path) => {
    const response = await call(method, path, { origin: "http://evil.example" });
    expect(response.status).toBe(403);
    expect(backend.seen).toHaveLength(0);
  });

  it("PUT vào đường dẫn ngoài allowlist thì 404", async () => {
    const response = await call("PUT", "/api/receipts/5");
    expect(response.status).toBe(404);
    expect(backend.seen).toHaveLength(0);
  });
});
