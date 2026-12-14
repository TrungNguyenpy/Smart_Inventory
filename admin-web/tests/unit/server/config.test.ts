// @vitest-environment node
import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "@/server/config";

describe("loadConfig", () => {
  it("chuẩn hóa và nhận nhiều origin", () => {
    expect(loadConfig({ BACKEND_URL: "http://127.0.0.1:8081/", APP_ORIGINS: "http://localhost:3000, http://192.168.1.10:3000" })).toEqual({
      backendUrl: "http://127.0.0.1:8081",
      appOrigins: ["http://localhost:3000", "http://192.168.1.10:3000"],
    });
  });

  it.each([
    {},
    { BACKEND_URL: "http://127.0.0.1:8081" },
    { BACKEND_URL: "file:///etc/passwd", APP_ORIGINS: "http://localhost:3000" },
    { BACKEND_URL: "http://u:p@127.0.0.1", APP_ORIGINS: "http://localhost:3000" },
    { BACKEND_URL: "http://127.0.0.1/api", APP_ORIGINS: "http://localhost:3000" },
    { BACKEND_URL: "http://127.0.0.1", APP_ORIGINS: "*" },
  ])("từ chối %o", (env) => {
    expect(() => loadConfig(env)).toThrow(ConfigError);
  });
});
