import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { breadcrumbsFor } from "@/components/shell/nav";
import { StocktakeList } from "@/components/stocktakes/stocktake-list";
import type { DocumentListItem } from "@/lib/documents";

const holder = vi.hoisted(() => ({ role: "MANAGER" as "OWNER" | "MANAGER" | "STAFF" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/stocktakes",
  useSearchParams: () => new URLSearchParams("status=ALL"),
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ user: { id: 1, username: "u", fullName: "U", role: holder.role } }),
}));

const item = (id: number, status: DocumentListItem["status"]): DocumentListItem => ({
  id, type: "STOCKTAKE", status, locationCode: "MAIN", occurredAt: "2026-12-18T03:00:00Z", createdAt: "2026-12-18T03:00:00Z",
  createdBy: { id: 2, fullName: "Trần Quản Lý" }, postedAt: null, reason: `Đợt ${id}`, lineCount: 0,
});

afterEach(() => vi.unstubAllGlobals());

async function renderList(role: typeof holder.role) {
  holder.role = role;
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ items: [item(1, "DRAFT"), item(2, "POSTED"), item(3, "CANCELLED")], page: 0, size: 20, totalItems: 3, totalPages: 1 })));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <StocktakeList />
    </QueryClientProvider>,
  );
  await screen.findByRole("link", { name: "Đếm đợt kiểm kê #1" });
}

describe("N12: liên kết từ danh sách kiểm kê", () => {
  it("OWNER/MANAGER: Đếm và Duyệt cho đợt đang kiểm, Kết quả cho đợt đã ghi sổ, không có gì cho đợt đã hủy", async () => {
    await renderList("MANAGER");
    expect(screen.getByRole("link", { name: "Duyệt đợt kiểm kê #1" }).getAttribute("href")).toBe("/stocktakes/1/review");
    expect(screen.getByRole("link", { name: "Kết quả đợt kiểm kê #2" }).getAttribute("href")).toBe("/stocktakes/2");
    expect(screen.queryByRole("link", { name: /đợt kiểm kê #3/ })).toBeNull();
  });

  it("STAFF không thấy liên kết Duyệt (máy chủ vẫn là nơi quyết định quyền)", async () => {
    await renderList("STAFF");
    expect(screen.queryByRole("link", { name: "Duyệt đợt kiểm kê #1" })).toBeNull();
    expect(screen.getByRole("link", { name: "Kết quả đợt kiểm kê #2" })).toBeTruthy();
  });
});

describe("đường dẫn và breadcrumb", () => {
  it("màn duyệt có breadcrumb riêng; màn đếm giữ nguyên", () => {
    expect(breadcrumbsFor("/stocktakes/12/review")).toEqual(["Ghi kho", "Kiểm kê", "Duyệt"]);
    expect(breadcrumbsFor("/stocktakes/12")).toEqual(["Ghi kho", "Kiểm kê", "Đếm"]);
  });
});
