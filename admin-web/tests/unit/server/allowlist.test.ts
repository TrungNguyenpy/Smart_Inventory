// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALLOWED_ENDPOINTS, isAllowed } from "@/server/allowlist";

const contract = readFileSync(new URL("../../../../docs/28_api_contract.md", import.meta.url), "utf8");
const documented = new Set(
  [...contract.matchAll(/`(GET|POST|PUT|PATCH|DELETE) (\/api\/[A-Za-z0-9/{}-]+)/g)].map((match) => `${match[1]} ${match[2]}`),
);

describe("allowlist theo docs/28", () => {
  it("đủ 60 endpoint trong hợp đồng, trừ đăng nhập", () => {
    expect(documented.size).toBe(60);
    documented.delete("POST /api/auth/login");
    expect([...ALLOWED_ENDPOINTS].sort()).toEqual([...documented].sort());
  });

  it("chỉ khớp đúng method và id là số", () => {
    expect(isAllowed("GET", "/api/skus/12")).toBe(true);
    expect(isAllowed("DELETE", "/api/skus/12")).toBe(false);
    expect(isAllowed("GET", "/api/skus/..")).toBe(false);
    expect(isAllowed("GET", "/api/skus/12/extra")).toBe(false);
  });
});
