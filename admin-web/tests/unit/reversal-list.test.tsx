import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReversalListPage } from "@/components/reversals/reversal-list";
import { navFor } from "@/components/shell/nav";
import { SidebarNav } from "@/components/shell/sidebar-nav";
import type { Role } from "@/lib/auth";
import type { DocumentListItem } from "@/lib/documents";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), search: "" }));
const session = vi.hoisted(() => ({ id: 1, role: "MANAGER" as Role }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/reversals",
  useSearchParams: () => new URLSearchParams(nav.search),
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ user: { id: session.id, username: "u", fullName: "U", role: session.role }, logout: vi.fn() }),
}));

// Dữ liệu dưới đây chỉ dùng trong test.
const item = (id: number, status: DocumentListItem["status"], reason: string): DocumentListItem => ({
  id, type: "REVERSAL", status, locationCode: "MAIN", occurredAt: "2026-12-18T03:00:00Z", createdAt: "2026-12-18T03:00:00Z",
  createdBy: { id: 2, fullName: "Trần Quản Lý" }, postedAt: status === "POSTED" ? "2026-12-18T04:00:00Z" : null, reason, lineCount: 0,
});
const rows = [item(50, "DRAFT", "Nhập nhầm phiếu"), item(51, "DRAFT", "Sai số lượng")];
let paths: string[] = [];

function render_() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      paths.push(input);
      return Response.json({ items: rows, page: 0, size: 20, totalItems: rows.length, totalPages: 1 });
    }),
  );
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ReversalListPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  paths = [];
  nav.search = "";
  session.role = "MANAGER";
});
afterEach(() => {
  vi.unstubAllGlobals();
  nav.push.mockReset();
  nav.replace.mockReset();
});

describe("danh sách /reversals", () => {
  it("mặc định lọc Chờ duyệt, chỉ phiếu đảo, liên kết sang phiếu đảo, không đọc thêm từng phiếu (không N+1)", async () => {
    render_();
    const table = await screen.findByRole("table", { name: "Danh sách phiếu đảo" });
    await within(table).findByRole("link", { name: "#50" });
    expect(within(table).getByRole("link", { name: "#50" }).getAttribute("href")).toBe("/documents/50");
    expect(within(table).getByRole("link", { name: "#51" }).getAttribute("href")).toBe("/documents/51");
    expect(table.textContent).toContain("Nhập nhầm phiếu");
    expect(table.textContent).toContain("Trần Quản Lý");
    expect(table.textContent).toContain("Chờ duyệt");
    expect(paths).toHaveLength(1);
    expect(paths[0]).toMatch(/^\/api\/documents\?/);
    expect(paths[0]).toContain("type=REVERSAL");
    expect(paths[0]).toContain("status=DRAFT");
    expect(paths.some((path) => /^\/api\/documents\/\d+/.test(path))).toBe(false);
  });

  it("chọn Tất cả trạng thái: ghi status=ALL lên URL (vì URL không có status nghĩa là mặc định Chờ duyệt)", async () => {
    render_();
    await screen.findByRole("table", { name: "Danh sách phiếu đảo" });
    const user = userEvent.setup();
    await user.selectOptions(screen.getByRole("combobox", { name: "Trạng thái" }), "ALL");
    expect(nav.replace).toHaveBeenLastCalledWith("/reversals?status=ALL", { scroll: false });
  });

  it("URL status=ALL: truy vấn không có status; status=CANCELLED: gửi CANCELLED", async () => {
    nav.search = "status=ALL";
    const view = render_();
    await screen.findByRole("table", { name: "Danh sách phiếu đảo" });
    expect(paths[0]).toContain("type=REVERSAL");
    expect(paths[0]).not.toContain("status=");
    view.unmount();
    paths = [];
    nav.search = "status=CANCELLED";
    render_();
    await waitFor(() => expect(paths).toHaveLength(1));
    expect(paths[0]).toContain("status=CANCELLED");
  });

  it("STAFF bị chặn và không gửi request nào", async () => {
    session.role = "STAFF";
    render_();
    await screen.findByText(/không có quyền/i);
    expect(paths).toHaveLength(0);
  });
});

describe("menu Đảo phiếu", () => {
  const links = (role: Role) => navFor(role).flatMap((group) => group.items).filter((entry) => entry.label === "Đảo phiếu");
  it("là link cho OWNER và MANAGER, vẫn ẩn với STAFF; Kiểm kê vẫn là mục chưa triển khai (đợt 4.5)", () => {
    for (const role of ["OWNER", "MANAGER"] as const) {
      expect(links(role)).toHaveLength(1);
      expect(links(role)[0]!.batch).toBeUndefined();
    }
    expect(links("STAFF")).toHaveLength(0);
    const entries = navFor("OWNER").flatMap((group) => group.items);
    expect(entries.find((entry) => entry.label === "Kiểm kê")?.batch).toBe("4.5");
  });

  it("đánh dấu mục hiện tại khi ở trang chi tiết phiếu đảo hoặc danh sách", () => {
    render(<SidebarNav role="MANAGER" pathname="/reversals" />);
    expect(screen.getByRole("link", { name: "Đảo phiếu" }).getAttribute("aria-current")).toBe("page");
  });
});
