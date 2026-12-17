// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Lớp bảo vệ phụ cho các quy tắc đã chốt ở Phase 4.1-4.3. KHÔNG thay thế test hành vi và review mã: chỉ bắt lỗi quên
 * những điều dễ quên khi thêm màn hình mới. `X-SI-User` chỉ là ngữ cảnh người thao tác ở BFF, không thay xác thực/phân quyền của Backend.
 */
const SRC = new URL("../../src", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? files(path) : /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}
const sources = files(SRC).map((path) => ({ file: relative(SRC, path).replaceAll("\\", "/"), text: readFileSync(path, "utf8") }));

/** Các lệnh ghi thuộc phiên đăng nhập/BFF, không gửi `X-SI-User` vì chưa có hoặc đang kết thúc phiên. */
const NO_ACTOR = new Set([
  "components/auth/login-form.tsx",
  "components/auth/change-password-form.tsx",
  "components/session/relogin-dialog.tsx",
  "components/session/session-provider.tsx",
  "server/session-handlers.ts",
]);

describe("quy tắc bất biến của mã nguồn", () => {
  it("mọi lệnh ghi POST/PUT/PATCH/DELETE qua apiFetch đều kèm userId (trừ phiên đăng nhập)", () => {
    const missing: string[] = [];
    for (const { file, text } of sources) {
      if (NO_ACTOR.has(file)) continue;
      for (const match of text.matchAll(/method:\s*"(POST|PUT|PATCH|DELETE)"/g)) {
        const start = text.lastIndexOf("apiFetch", match.index);
        const window = text.slice(start < 0 ? match.index : start, match.index + 300);
        if (!/userId/.test(window)) missing.push(`${file}: ${match[0]}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("không dùng useMutation: lệnh ghi đi qua apiFetch có kiểm soát kết quả chưa rõ, không tự thử lại", () => {
    expect(sources.filter(({ text }) => /\buseMutation\b/.test(text)).map(({ file }) => file)).toEqual([]);
  });

  it("không dùng localStorage; sessionStorage chỉ nằm trong kho bản nháp", () => {
    expect(sources.filter(({ text }) => /\blocalStorage\b/.test(text)).map(({ file }) => file)).toEqual([]);
    const session = sources.filter(({ text }) => /\bsessionStorage\b/.test(text)).map(({ file }) => file);
    // use-form-draft.ts chỉ nhắc trong chú thích; mã truy cập storage nằm ở draft-store.ts.
    expect(session.filter((file) => !["lib/draft-store.ts", "lib/use-form-draft.ts"].includes(file))).toEqual([]);
    expect(session).toContain("lib/draft-store.ts");
  });

  it("kho bản nháp từ chối khóa nhạy cảm (mật khẩu, token, bí mật)", () => {
    const store = sources.find(({ file }) => file === "lib/draft-store.ts")!.text;
    expect(store).toMatch(/password\|token\|secret\|authorization/i);
  });
});
