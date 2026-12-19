// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { ALLOWED_ENDPOINTS } from "../../src/server/allowlist";

/**
 * Kiểm toán tĩnh Phase 4.5 (đợt 4.5f). Lớp bảo vệ phụ, KHÔNG thay test hành vi và E2E: chỉ bắt các lỗi dễ quên về số lớn, đếm mù,
 * kho nháp và phạm vi gọi Backend của các màn kiểm kê/đảo phiếu.
 */
const SRC = new URL("../../src", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? files(path) : /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}
const sources = files(SRC).map((path) => ({ file: relative(SRC, path).replaceAll("\\", "/"), text: readFileSync(path, "utf8") }));
const stocktakeFiles = sources.filter(({ file }) => /stocktake|count-|review-|approve-|stocktakes\//.test(file));
const QUANTITY = /\b(systemQty|countedQty|variance|currentQty|preQty|driftQty|qtyDelta|running|baseQty|quantity|delta)\b/;

describe("kiểm toán 4.5: số lượng và mã định danh", () => {
  it("không ép Number/parseFloat/parseInt trên trường số lượng trong mã kiểm kê", () => {
    const offenders: string[] = [];
    for (const { file, text } of stocktakeFiles) {
      text.split("\n").forEach((line, index) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
        for (const call of line.matchAll(/\b(Number|parseFloat|parseInt)\(([^)]*)\)/g)) {
          if (QUANTITY.test(call[2] ?? "")) offenders.push(`${file}:${index + 1}: ${call[0]}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });

  it("màn đếm không đọc hay hiển thị trường số hệ thống", () => {
    const countFiles = sources.filter(({ file }) => file === "lib/stocktake-count.ts" || file === "lib/count-drafts.ts" || /^components\/stocktakes\/count-/.test(file));
    expect(countFiles.length).toBeGreaterThanOrEqual(6);
    // Chỉ xét mã, bỏ dòng chú thích: chú thích được phép nhắc tên trường để giải thích vì sao bị bỏ.
    const code = (text: string) => text.split("\n").filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line)).join("\n");
    for (const { file, text } of countFiles) {
      expect(code(text), file).not.toMatch(/\bsystemQty\s*:|\bvariancePercent\s*:|\bpreQty\b|\bdriftQty\b/);
      expect(text, file).not.toMatch(/stocktake-review|stocktake-approve/);
    }
  });
});

describe("kiểm toán 4.5: kho nháp và phạm vi gọi Backend", () => {
  it("không tồn tại khóa nháp lưu phản hồi duyệt đầy đủ: bản `approved:` chỉ giữ lý do và requestId", () => {
    const approve = sources.find(({ file }) => file === "lib/stocktake-approve.ts")!.text;
    expect(approve).toContain("approved:");
    expect(approve).not.toMatch(/keepApproved[\s\S]{0,400}(adjustments|preQty|driftQty|bySku|postedBy)/);
  });

  it("chỉ kho nháp được chạm vào sessionStorage; không dùng localStorage", () => {
    for (const { file, text } of sources) {
      if (file === "lib/draft-store.ts" || file === "lib/use-form-draft.ts") continue;
      expect(text, file).not.toMatch(/sessionStorage|localStorage/);
    }
  });

  it("các endpoint ghi/đọc của 4.5 đều nằm trong allowlist đã khóa", () => {
    const needed = [
      "POST /api/stocktakes",
      "POST /api/stocktakes/{id}/counts",
      "POST /api/stocktakes/{id}/approve",
      "GET /api/inventory/lots",
      "GET /api/inventory/movements",
      "GET /api/audit-logs",
    ];
    const allowed = new Set<string>(ALLOWED_ENDPOINTS);
    expect(needed.filter((entry) => !allowed.has(entry))).toEqual([]);
  });

  it("nút ghi của hộp duyệt bị khóa khi đang gửi hoặc còn yêu cầu chưa rõ", () => {
    const text = sources.filter(({ file }) => /approve/.test(file) && file.startsWith("components/")).map((s) => s.text).join("\n");
    expect(text).toMatch(/disabled=\{[^}]*(sending|busy|pending|unresolved)/);
  });

  it("hộp duyệt làm mới trạng thái đợt khi gặp STATE_CONFLICT và mọi hộp thoại dùng chung trả tiêu điểm", () => {
    const dialog = sources.find(({ file }) => file === "components/stocktakes/approve-dialog.tsx")!.text;
    expect(dialog).toMatch(/failure\.code === "STATE_CONFLICT"\) void refreshStatusAfterConflict\(client, stocktakeId\)/);
    for (const file of ["components/ui/dialog.tsx", "components/ui/confirm-dialog.tsx"]) {
      expect(sources.find((s) => s.file === file)!.text, file).toMatch(/onCloseAutoFocus=\{returnFocus\.onCloseAutoFocus\}/);
    }
  });
});
