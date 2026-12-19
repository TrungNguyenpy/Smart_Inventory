import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UserActions } from "@/components/shell/user-actions";
import { StocktakeList } from "@/components/stocktakes/stocktake-list";
import { submitCount, type Post } from "@/lib/count-drafts";
import { ApiError } from "@/lib/problem";
import type { DocumentListItem } from "@/lib/documents";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
const logout = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/stocktakes",
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ user: { id: 1, username: "u", fullName: "U", role: "MANAGER" }, logout }),
}));

const item = (id: number, status: DocumentListItem["status"]): DocumentListItem => ({
  id, type: "STOCKTAKE", status, locationCode: "MAIN", occurredAt: "2026-12-18T03:00:00Z", createdAt: "2026-12-18T03:00:00Z",
  createdBy: { id: 2, fullName: "Trần Quản Lý" }, postedAt: null, reason: `Đợt ${id}`, lineCount: 0,
});

beforeEach(() => {
  sessionStorage.clear();
  logout.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe("danh sách kiểm kê: cột Thao tác", () => {
  it("chỉ đợt DRAFT có liên kết Đếm tới /stocktakes/{id}", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ items: [item(1, "DRAFT"), item(2, "POSTED"), item(3, "CANCELLED")], page: 0, size: 20, totalItems: 3, totalPages: 1 })));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <StocktakeList />
      </QueryClientProvider>,
    );
    const link = await screen.findByRole("link", { name: "Đếm đợt kiểm kê #1" });
    expect(link.getAttribute("href")).toBe("/stocktakes/1");
    expect(screen.queryByRole("link", { name: "Đếm đợt kiểm kê #2" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Đếm đợt kiểm kê #3" })).toBeNull();
    expect(screen.getByRole("columnheader", { name: "Thao tác" })).toBeTruthy();
  });
});

describe("đăng xuất khi còn lần đếm chưa rõ kết quả", () => {
  const down: Post = async () => {
    throw new ApiError(0, "NETWORK_ERROR", "Mất kết nối");
  };

  it("cảnh báo nêu số lần đếm, nút Ở lại; không đăng xuất cho tới khi xác nhận; không mất nháp khi ở lại", async () => {
    await expect(submitCount({ userId: 1, stocktakeId: 60, lotId: 9001, data: { qty: "5", unitId: "11", note: "", noteOpen: false, seen: 0, label: "KK001 · lô L1" }, post: down })).rejects.toBeDefined();
    const user = userEvent.setup();
    render(<UserActions />);
    await user.click(screen.getByRole("button", { name: "Đăng xuất" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("Còn 1 lần đếm kiểm kê chưa rõ kết quả");
    expect(logout).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Ở lại" }));
    expect(logout).not.toHaveBeenCalled();
    expect(Object.keys(sessionStorage).some((key) => key.includes("count:60:9001"))).toBe(true);
  });

  it("không có lần đếm chưa rõ: không có câu cảnh báo kiểm kê", async () => {
    sessionStorage.setItem("si:draft:1:product-create", JSON.stringify({ v: 1 }));
    const user = userEvent.setup();
    render(<UserActions />);
    await user.click(screen.getByRole("button", { name: "Đăng xuất" }));
    expect((await screen.findByRole("alertdialog")).textContent).not.toContain("lần đếm kiểm kê");
  });
});
