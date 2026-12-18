import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/api";
import { fetchJsonText, sendBody } from "@/lib/raw-fetch";
import { classifyFailure } from "@/lib/form/failure";
import { handleLogin } from "@/server/session-handlers";

const json = (body: string, status = 200) => new Response(body, { status, headers: { "Content-Type": "application/json" } });
const stub = (response: () => Response) => vi.stubGlobal("fetch", vi.fn(async () => response()));
const UNSAFE = "9007199254740992"; // 2^53

afterEach(() => vi.unstubAllGlobals());

describe("chốt ID không an toàn (Q2)", () => {
  it("MAX_SAFE_INTEGER qua, 2^53 và lớn hơn bị chặn ở apiFetch", async () => {
    stub(() => json('{"id":9007199254740991}'));
    await expect(apiFetch("/api/x")).resolves.toEqual({ id: Number.MAX_SAFE_INTEGER });
    for (const literal of [UNSAFE, "9223372036854775807"]) {
      stub(() => json(`{"items":[{"skuId":${literal}}]}`));
      await expect(apiFetch("/api/x")).rejects.toMatchObject({ code: "UNSAFE_ID" });
    }
  });

  it("ID trả về sau khi ghi (2xx) không an toàn là chưa rõ kết quả", async () => {
    stub(() => json(`{"id":${UNSAFE}}`, 201));
    const error = await apiFetch("/api/x", { method: "POST", json: {}, userId: 1 }).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: "UNSAFE_ID", status: 201 });
    expect(classifyFailure(error)).toBe("unknown");
    const exact = await sendBody("/api/x", "{}", { userId: 1 }).catch((caught: unknown) => caught);
    expect(exact).toMatchObject({ code: "UNSAFE_ID", status: 201 });
    expect(classifyFailure(exact)).toBe("unknown");
  });

  it("thân lỗi chứa ID không an toàn cũng bị chặn", async () => {
    stub(() => json(`{"code":"X","items":[{"skuId":${UNSAFE}}]}`, 409));
    await expect(apiFetch("/api/x")).rejects.toMatchObject({ code: "UNSAFE_ID", status: 409 });
    await expect(fetchJsonText("/api/x")).rejects.toMatchObject({ code: "UNSAFE_ID", status: 409 });
  });

  it("đăng nhập qua BFF: ID người dùng không an toàn thì không cấp cookie", async () => {
    stub(() => json(`{"accessToken":"a.b.c","expiresAt":"2030-01-01T00:00:00Z","user":{"id":${UNSAFE},"username":"u","fullName":"U","role":"STAFF"}}`));
    const request = new Request("http://web.test/bff/session/login", {
      method: "POST",
      headers: { Origin: "http://web.test", "Content-Type": "application/json" },
      body: "{}",
    });
    const response = await handleLogin(request, { backendUrl: "http://backend.test", appOrigins: ["http://web.test"] } as never);
    expect(response.status).toBe(502);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(await response.json()).toMatchObject({ code: "UNSAFE_ID" });
  });
});

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? sources(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : []));
const code = (file: string) => readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
const matching = (pattern: RegExp) => sources("src").filter((file) => pattern.test(code(file))).map((file) => file.replaceAll("\\", "/")).sort();

describe("không còn đường đọc ID chưa kiểm", () => {
  it("chỉ các tầng đã chốt được gọi fetch hoặc đọc JSON của phản hồi", () => {
    expect(matching(/(?<![.\w])fetch\(/)).toEqual(["src/lib/api.ts", "src/lib/raw-fetch.ts", "src/server/proxy-handler.ts", "src/server/session-handlers.ts"]);
    // `problem.ts` chỉ nhận thân đã đọc bằng `text()` rồi dựng lại; `apiFetch`, `fetchJsonText`, `sendBody` kiểm ID.
    expect(matching(/\.json\(\)/)).toEqual(["src/lib/problem.ts"]);
  });

  it("tham số URL đổi sang Number đều giới hạn 15 chữ số", () => {
    for (const file of ["src/components/documents/document-list.tsx", "src/components/alerts/alert-list.tsx", "src/components/skus/sku-list.tsx"]) {
      expect(code(file)).not.toContain("[1-9]\\d*$");
      expect(code(file)).toContain("[1-9]\\d{0,14}$");
    }
  });
});
