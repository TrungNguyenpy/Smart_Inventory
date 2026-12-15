import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DateFilter, SearchInput } from "@/components/data/filter-bar";
import { LotList } from "@/components/inventory/lot-list";
import { MovementList } from "@/components/inventory/movement-list";
import { daysLeftText, RefreshButton } from "@/components/inventory/parts";
import { SkuDetail } from "@/components/inventory/sku-detail";
import { StockList } from "@/components/inventory/stock-list";
import type { Role } from "@/lib/auth";
import { fetchSkuStock, withQuery } from "@/lib/inventory";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), query: "" }));
const session = vi.hoisted(() => ({ role: "OWNER" as Role }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/inventory",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ user: { id: 1, username: "u", fullName: "U", role: session.role }, logout: vi.fn() }),
}));

// Dữ liệu dưới đây chỉ dùng trong test.
const stockRow = {
  skuId: 7, code: "SUA", name: "Sữa tươi", category: "Sữa", baseUnit: "ml", active: true, trackExpiry: true, minStock: 5000,
  quantity: 12500, expiredQty: 500, nearExpiryQty: 2000, availableQty: 12000, lotCount: 2, belowMin: false,
  nearestExpiryDate: "2026-12-20", nearestDaysLeft: 6,
};
const lot = {
  lotId: 3, lotCode: "L-01", skuId: 7, skuCode: "SUA", skuName: "Sữa tươi", active: true, baseUnit: "ml",
  expiryDate: "2026-12-20", daysLeft: 6, expiryStatus: "NEAR", quantity: 2000, unitCost: 31.5,
};
const movement = {
  id: 9, documentId: 41, docType: "ISSUE", skuId: 7, lotId: 3, lotCode: "L-01", qtyDelta: -1500,
  occurredAt: "2026-12-14T03:05:00Z", createdAt: "2026-12-14T03:05:00Z", createdBy: { id: 2, fullName: "Trần Kho" },
};
const sku = {
  id: 7, code: "SUA", name: "Sữa tươi", category: "Sữa", baseUnit: "ml", trackExpiry: true, minStock: 5000, expiryWarnDays: 7,
  active: true, units: [{ id: 1, code: "ml", factor: 1 }, { id: 2, code: "thung", factor: 12000 }],
};
const paged = <T,>(items: T[], totalPages = items.length ? 1 : 0) => ({ items, page: 0, size: 20, totalItems: items.length, totalPages });

let requests: string[] = [];
function backend(routes: Record<string, unknown>) {
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    requests.push(input);
    const body = routes[input.split("?")[0]!];
    return body
      ? Response.json(body)
      : Response.json({ code: "NOT_FOUND", detail: "Không tìm thấy." }, { status: 404 });
  }));
}

function show(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

beforeEach(() => {
  requests = [];
  nav.query = "";
  session.role = "OWNER";
});
afterEach(() => {
  nav.push.mockReset();
  nav.replace.mockReset();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("tiện ích tồn kho", () => {
  it("không gửi tham số rỗng", () => {
    expect(withQuery("/api/x", { q: "", skuId: undefined, page: 0 })).toBe("/api/x?page=0");
    expect(withQuery("/api/x", { q: "" })).toBe("/api/x");
  });

  it("số ngày còn lại: ngày hạn chưa tính là hết hạn", () => {
    expect([daysLeftText(3), daysLeftText(0), daysLeftText(-2), daysLeftText(null)]).toEqual(["Còn 3 ngày", "Hết hạn hôm nay", "Quá 2 ngày", "—"]);
  });

  it("tìm số tổng của SKU qua nhiều trang khi mã là chuỗi con của mã khác", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: string) => {
      requests.push(input);
      const second = input.includes("page=1");
      return Response.json(paged([second ? stockRow : { ...stockRow, skuId: 1, code: "ASUA" }], 2));
    }));
    expect((await fetchSkuStock({ id: 7, code: "SUA" }))?.availableQty).toBe(12000);
    expect(requests).toEqual([
      "/api/inventory/stock?q=SUA&hasStock=false&page=0&size=100",
      "/api/inventory/stock?q=SUA&hasStock=false&page=1&size=100",
    ]);
    backend({ "/api/inventory/stock": paged([]) });
    expect(await fetchSkuStock({ id: 7, code: "SUA" })).toBeNull();
  });
});

describe("tồn theo SKU", () => {
  it("gửi bộ lọc trên URL, định dạng vi-VN, Enter mở chi tiết", async () => {
    nav.query = "q=su&belowMin=true&hasStock=false&page=1";
    backend({ "/api/inventory/stock": paged([stockRow]) });
    show(<StockList />);
    const row = (await screen.findByText("Sữa tươi")).closest("tr")!;
    expect(requests[0]).toBe("/api/inventory/stock?q=su&belowMin=true&hasStock=false&page=1");
    expect(within(row).getByText("12.500")).toBeTruthy();
    expect(within(row).getByText("20/12/2026 · Còn 6 ngày")).toBeTruthy();
    fireEvent.keyDown(row, { key: "Enter" });
    expect(nav.push).toHaveBeenCalledWith("/inventory/7");
  });

  it("chỉ một ô tìm nhận phím /", async () => {
    backend({ "/api/inventory/stock": paged([]) });
    show(<StockList />);
    await screen.findByText("Chưa có SKU nào còn tồn");
    fireEvent.keyDown(window, { key: "/" });
    expect(document.activeElement).toBe(screen.getByLabelText("Tìm mã hoặc tên"));
  });

  it("lỗi của Backend hiện thông báo và nút thử lại", async () => {
    backend({});
    show(<StockList />);
    expect((await screen.findByRole("alert")).textContent).toContain("Không tìm thấy.");
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeTruthy();
  });

  it("Làm mới tải lại dữ liệu", async () => {
    backend({ "/api/inventory/stock": paged([stockRow]) });
    show(<><RefreshButton /><StockList /></>);
    await screen.findByText("Sữa tươi");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Làm mới" })));
    expect(requests).toHaveLength(2);
  });
});

describe("lô", () => {
  it("chủ sở hữu thấy giá nhập; lô toàn kho mở được SKU", async () => {
    nav.query = "status=NEAR&from=2026-12-01";
    backend({ "/api/inventory/lots": paged([lot]) });
    show(<LotList />);
    const row = (await screen.findByText("L-01")).closest("tr")!;
    expect(requests[0]).toBe("/api/inventory/lots?status=NEAR&from=2026-12-01&page=0");
    expect(screen.getByRole("columnheader", { name: "Giá nhập / ĐVT" })).toBeTruthy();
    expect(within(row).getByText("31,5")).toBeTruthy();
    fireEvent.click(row);
    expect(nav.push).toHaveBeenCalledWith("/inventory/7");
  });

  it("nhân viên không có cột giá nhập, kể cả khi dữ liệu lỡ có giá", async () => {
    session.role = "STAFF";
    backend({ "/api/inventory/lots": paged([lot]) });
    show(<LotList skuId={7} />);
    await screen.findByText("L-01");
    expect(requests[0]).toBe("/api/inventory/lots?skuId=7&page=0");
    expect(screen.queryByRole("columnheader", { name: "Giá nhập / ĐVT" })).toBeNull();
    expect(screen.queryByText("31,5")).toBeNull();
  });
});

describe("sổ cái và chi tiết SKU", () => {
  it("sổ cái lọc theo SKU, giữ dấu âm và giờ Việt Nam", async () => {
    nav.query = "view=ledger&type=ISSUE";
    backend({ "/api/inventory/movements": paged([movement]) });
    show(<MovementList skuId={7} baseUnit="ml" />);
    const row = (await screen.findByText("-1.500")).closest("tr")!;
    expect(requests[0]).toBe("/api/inventory/movements?skuId=7&type=ISSUE&page=0");
    expect(within(row).getByText("-1.500")).toBeTruthy();
    expect(within(row).getAllByText("14/12/2026 10:05")).toHaveLength(2);
    expect(within(row).getByRole("link", { name: "#41" }).getAttribute("href")).toBe("/documents/41");
  });

  it("số tổng lấy từ Backend, đơn vị quy đổi chỉ để tham khảo", async () => {
    backend({ "/api/skus/7": sku, "/api/inventory/stock": paged([stockRow]), "/api/inventory/lots": paged([lot]) });
    show(<SkuDetail skuId={7} />);
    expect(await screen.findByRole("heading", { name: "SUA · Sữa tươi" })).toBeTruthy();
    expect(await screen.findByText("12.500 ml")).toBeTruthy();
    expect(screen.getByText("1 thung = 12.000 ml")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Lô (FEFO)" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Sổ cái" }).getAttribute("href")).toBe("/inventory/7?view=ledger");
    expect(screen.getByRole("link", { name: "Chứng từ của SKU này" }).getAttribute("href")).toBe("/documents?skuId=7");
  });

  it("SKU không tồn tại hiện lỗi", async () => {
    backend({});
    show(<SkuDetail skuId={99} />);
    expect((await screen.findByRole("alert")).textContent).toContain("Không tìm thấy.");
    expect(requests).toEqual(["/api/skus/99"]);
  });
});

describe("ô lọc", () => {
  it("ngày gõ dở (năm chưa đủ 4 số) không được gửi đi", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    render(<DateFilter label="Từ ngày" value="" onChange={onChange} />);
    const input = screen.getByLabelText("Từ ngày");
    fireEvent.change(input, { target: { value: "0002-12-01" } });
    act(() => vi.advanceTimersByTime(1000));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "2026-12-01" } });
    act(() => vi.advanceTimersByTime(400));
    expect(onChange).toHaveBeenCalledWith("2026-12-01");
  });

  it("ô không có phím tắt không giành phím /", () => {
    render(<SearchInput label="Nhóm" shortcut={false} value="" onChange={vi.fn()} />);
    fireEvent.keyDown(window, { key: "/" });
    expect(document.activeElement).toBe(document.body);
  });
});
