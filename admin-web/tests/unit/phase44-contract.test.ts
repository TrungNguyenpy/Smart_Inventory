import { existsSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { navFor } from "@/components/shell/nav";
import { clearDrafts, listDraftForms, loadDraft, saveDraft } from "@/lib/draft-store";
import { newIntent } from "@/lib/write-intent";
import { ALLOWED_ENDPOINTS, isAllowed } from "@/server/allowlist";

/**
 * Hợp đồng giữ bốn phiếu kho (đợt 4.4f; docs/64) không lệch nhau: menu theo vai trò, trang, allowlist, khóa nháp.
 * Không thay test của từng form; chỉ canh những chỗ mà một đợt sau có thể vô tình làm lệch.
 */

const FORMS = [
  { label: "Nhập kho", href: "/receipts/new", form: "receipt", write: "POST /api/receipts", preview: "POST /api/receipts/preview", manage: false },
  { label: "Tồn đầu", href: "/openings/new", form: "opening", write: "POST /api/openings", preview: "POST /api/receipts/preview", manage: true },
  { label: "Xuất kho", href: "/issues/new", form: "issue", write: "POST /api/issues", preview: "POST /api/issues/preview", manage: false },
  { label: "Hủy hàng", href: "/wastes/new", form: "waste", write: "POST /api/wastes", preview: "POST /api/wastes/preview", manage: false },
] as const;

const items = (role: "OWNER" | "MANAGER" | "STAFF") => navFor(role).flatMap((group) => group.items);

describe("bốn phiếu kho: menu theo vai trò", () => {
  it.each(["OWNER", "MANAGER"] as const)("%s thấy đủ bốn link, đúng đường dẫn, đã bật", (role) => {
    for (const { label, href } of FORMS) {
      const item = items(role).find((entry) => entry.label === label);
      expect(item, label).toBeTruthy();
      expect(item!.href).toBe(href);
      expect(item!.batch).toBeUndefined();
    }
  });

  it("nhân viên thấy Nhập, Xuất, Hủy; không thấy Tồn đầu", () => {
    const labels = items("STAFF").map((entry) => entry.label);
    for (const { label, manage } of FORMS) expect(labels.includes(label), label).toBe(!manage);
  });
});

describe("bốn phiếu kho: trang và allowlist", () => {
  it.each(FORMS)("$label: có trang và đường ghi nằm trong allowlist", ({ href, write, preview }) => {
    expect(existsSync(join(process.cwd(), "src", "app", "(app)", ...href.split("/").filter(Boolean), "page.tsx"))).toBe(true);
    expect(ALLOWED_ENDPOINTS).toContain(write);
    expect(ALLOWED_ENDPOINTS).toContain(preview);
    const [method, path] = write.split(" ") as [string, string];
    expect(isAllowed(method, path)).toBe(true);
  });

  it("không có đường ghi phiếu kho nào ngoài bốn đường này, và không mở thêm đường xóa/sửa phiếu", () => {
    const writes = ALLOWED_ENDPOINTS.filter((entry) => /^(POST|PUT|PATCH|DELETE) \/api\/(receipts|openings|issues|wastes)/.test(entry));
    expect(writes.sort()).toEqual(
      ["POST /api/issues", "POST /api/issues/preview", "POST /api/openings", "POST /api/receipts", "POST /api/receipts/preview", "POST /api/wastes", "POST /api/wastes/preview"].sort(),
    );
    expect(isAllowed("DELETE", "/api/wastes/1")).toBe(false);
    expect(isAllowed("PUT", "/api/issues/1")).toBe(false);
    // Tồn đầu dùng xem trước của phiếu nhập (Q6); không có endpoint xem trước riêng.
    expect(isAllowed("POST", "/api/openings/preview")).toBe(false);
  });
});

describe("bốn phiếu kho: khóa nháp tách nhau theo tài khoản", () => {
  beforeEach(() => sessionStorage.clear());

  it("mỗi phiếu một khóa; đăng xuất xóa cả bốn; không đụng nháp của tài khoản khác", () => {
    for (const { form } of FORMS) expect(saveDraft(7, form, { lines: [] }, newIntent())).toBe(true);
    saveDraft(8, "waste", { lines: [] }, newIntent());
    expect(listDraftForms(7).sort()).toEqual(["issue", "opening", "receipt", "waste"]);
    const ids = FORMS.map(({ form }) => loadDraft(7, form)!.intent.requestId);
    expect(new Set(ids).size).toBe(4);
    clearDrafts(7);
    expect(listDraftForms(7)).toEqual([]);
    expect(listDraftForms(8)).toEqual(["waste"]);
  });

  it("nháp của tài khoản này không đọc được bằng tài khoản khác", () => {
    saveDraft(7, "issue", { lines: [] }, newIntent());
    expect(loadDraft(8, "issue")).toBeNull();
    expect(loadDraft(7, "waste")).toBeNull();
  });
});
