// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const manifest = JSON.parse(read("package.json")) as {
  engines: { node: string };
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
};

describe("khóa phiên bản", () => {
  it("mọi dependency ghi phiên bản chính xác", () => {
    const loose = Object.entries({ ...manifest.dependencies, ...manifest.devDependencies }).filter(
      ([, version]) => !/^\d+\.\d+\.\d+$/.test(version),
    );
    expect(loose).toEqual([]);
  });

  it(".nvmrc trùng engines.node và trùng Node đang chạy", () => {
    expect(read(".nvmrc").trim()).toBe(manifest.engines.node);
    expect(process.versions.node).toBe(manifest.engines.node);
  });
});
