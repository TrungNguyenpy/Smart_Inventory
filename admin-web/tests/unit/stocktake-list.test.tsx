import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { breadcrumbsFor, navFor } from "@/components/shell/nav";
import { SidebarNav } from "@/components/shell/sidebar-nav";
import { StocktakeList } from "@/components/stocktakes/stocktake-list";
import type { Role } from "@/lib/auth";
import type { DocumentListItem } from "@/lib/documents";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), search: "" }));
const session = vi.hoisted(() => ({ id: 1, role: "MANAGER" as Role }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/stocktakes",
  useSearchParams: () => new URLSearchParams(nav.search),
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ user: { id: session.id, username: "u", fullName: "U", role: session.role }, logout: vi.fn() }),
}));

// Dữ liệu dưới đây chỉ dùng trong test.
const item = (id: number, status: DocumentListItem["status"], reason: string): DocumentListItem => ({
  id, type: "STOCKTAKE", status, locationCode: "MAIN", occurredAt: "2026-12-18T03:00:00Z", createdAt: "2026-12-18T03:00:00Z",
  createdBy: { id: 2, fullName: "Trần Quản Lý" }, postedAt: status === "POSTED" ? "2026-12-18T04:00:00Z" : null, reason, lineCount: 0,
});
let paths: string[] = [];
let reply: () => Response;

const pageOf = (items: DocumentListItem[], totalItems = items.length) => Response.json({ items, page: 0, size: 20, totalItems, totalPages: 1 });

function draw() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      paths.push(input);
      return reply();
    }),
  );
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <StocktakeList />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  paths = [];
  nav.search = "";
  session.role = "MANAGER";
  reply = () => pageOf([item(60, "DRAFT", "Kiểm kê cuối tuần"), item(61, "DRAFT", "Kiểm kê kệ gia vị")]);
});
afterEach(() => {
  vi.unstubAllGlobals();
  nav.push.mockReset();
  nav.replace.mockReset();
});

describe("danh sách /stocktakes", () => {
  it("mặc định lọc Đang kiểm, chỉ đợt kiểm kê, liên kết sang phiếu, không đọc thêm từng đợt (không N+1), không có cột số dòng", async () => {
    draw();
    const table = await screen.findByRole("table", { name: "Danh sách đợt kiểm kê" });
    await within(table).findByRole("link", { name: "#60" });
    expect(within(table).getByRole("link", { name: "#60" }).getAttribute("href")).toBe("/documents/60");
    expect(table.textContent).toContain("Kiểm kê cuối tuần");
    expect(table.textContent).toContain("Trần Quản Lý");
    expect(table.textContent).toContain("Đang kiểm");
    expect(within(table).queryByRole("columnheader", { name: /dòng|tiến độ/i })).toBeNull();
    expect(paths).toHaveLength(1);
    expect(paths[0]).toMatch(/^\/api\/documents\?/);
    expect(paths[0]).toContain("type=STOCKTAKE");
    expect(paths[0]).toContain("status=DRAFT");
    expect(paths.some((path) => /^\/api\/(documents|stocktakes)\/\d+/.test(path))).toBe(false);
  });

  it("chọn Tất cả trạng thái ghi status=ALL lên URL; ALL không gửi tham số status", async () => {
    draw();
    await screen.findByRole("table", { name: "Danh sách đợt kiểm kê" });
    await userEvent.setup().selectOptions(screen.getByRole("combobox", { name: "Trạng thái" }), "ALL");
    expect(nav.replace).toHaveBeenLastCalledWith("/stocktakes?status=ALL", { scroll: false });
    vi.unstubAllGlobals();
    paths = [];
    nav.search = "status=ALL";
    draw();
    await screen.findAllByRole("table", { name: "Danh sách đợt kiểm kê" });
    expect(paths[0]).toContain("type=STOCKTAKE");
    expect(paths[0]).not.toContain("status=");
  });

  it("lọc Đã ghi sổ, Đã hủy và khoảng ngày được chuyển nguyên cho Backend; trang theo URL", async () => {
    nav.search = "status=CANCELLED&from=2026-12-01&to=2026-12-18&page=1";
    draw();
    await screen.findByRole("table", { name: "Danh sách đợt kiểm kê" });
    expect(paths[0]).toContain("status=CANCELLED");
    expect(paths[0]).toContain("from=2026-12-01");
    expect(paths[0]).toContain("to=2026-12-18");
    expect(paths[0]).toContain("page=1");
  });

  it("OWNER và MANAGER có nút Tạo đợt kiểm kê; STAFF xem được danh sách nhưng không có nút", async () => {
    for (const role of ["OWNER", "MANAGER"] as const) {
      session.role = role;
      const view = draw();
      await screen.findByRole("table", { name: "Danh sách đợt kiểm kê" });
      expect(screen.getByRole("link", { name: "Tạo đợt kiểm kê" }).getAttribute("href")).toBe("/stocktakes/new");
      view.unmount();
    }
    session.role = "STAFF";
    draw();
    await screen.findByRole("table", { name: "Danh sách đợt kiểm kê" });
    expect(screen.queryByRole("link", { name: /Tạo đợt kiểm kê/ })).toBeNull();
    expect(await screen.findByRole("link", { name: "#60" })).toBeTruthy();
  });

  it("trạng thái rỗng: không bộ lọc thì mời tạo đợt (người có quyền); có bộ lọc thì nói không khớp", async () => {
    reply = () => pageOf([]);
    const view = draw();
    expect(await screen.findByText("Chưa có đợt kiểm kê nào đang kiểm")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Tạo đợt kiểm kê đầu tiên" })).toBeTruthy();
    view.unmount();
    nav.search = "status=POSTED";
    draw();
    expect(await screen.findByText("Không có đợt kiểm kê khớp bộ lọc")).toBeTruthy();
  });

  it("lỗi máy chủ hiện thông báo và nút thử lại, không hiện bảng rỗng như thể không có đợt nào", async () => {
    reply = () => Response.json({ status: 500, code: "INTERNAL_ERROR", title: "x", detail: "Lỗi máy chủ." }, { status: 500, headers: { "Content-Type": "application/problem+json" } });
    draw();
    expect(await screen.findByRole("button", { name: /Thử lại/ })).toBeTruthy();
    expect(screen.queryByText("Chưa có đợt kiểm kê nào đang kiểm")).toBeNull();
  });
});

describe("menu và breadcrumb Kiểm kê", () => {
  it("là link bật cho mọi vai trò, đúng đường dẫn", () => {
    for (const role of ["OWNER", "MANAGER", "STAFF"] as const) {
      const entry = navFor(role).flatMap((group) => group.items).find((candidate) => candidate.label === "Kiểm kê");
      expect(entry, role).toBeTruthy();
      expect(entry!.href).toBe("/stocktakes");
      expect(entry!.batch).toBeUndefined();
    }
  });

  it("đánh dấu mục hiện tại ở danh sách và ở trang tạo đợt", () => {
    for (const pathname of ["/stocktakes", "/stocktakes/new"]) {
      const view = render(<SidebarNav role="STAFF" pathname={pathname} />);
      expect(screen.getByRole("link", { name: "Kiểm kê" }).getAttribute("aria-current")).toBe("page");
      view.unmount();
    }
  });

  it("breadcrumb", () => {
    expect(breadcrumbsFor("/stocktakes")).toEqual(["Ghi kho", "Kiểm kê"]);
    expect(breadcrumbsFor("/stocktakes/new")).toEqual(["Ghi kho", "Kiểm kê", "Tạo đợt"]);
  });
});
