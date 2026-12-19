import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AlertList } from "@/components/alerts/alert-list";
import { SkuDetail } from "@/components/inventory/sku-detail";
import { Overview } from "@/components/shell/overview";
import { breadcrumbsFor } from "@/components/shell/nav";
import {
  ALERT_TYPES,
  ALERT_UNITS,
  alertTypesFor,
  canSeeAlertType,
  fetchAlertCount,
  isAlertType,
  type Alert,
  type AlertType,
} from "@/lib/alerts";
import type { Role } from "@/lib/auth";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), query: "" }));
const session = vi.hoisted(() => ({ role: "OWNER" as Role }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/alerts",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ user: { id: 1, username: "u", fullName: "U", role: session.role }, logout: vi.fn() }),
}));

// Dữ liệu dưới đây chỉ dùng trong test.
const sku = { id: 7, code: "SUA", name: "Sữa tươi", baseUnit: "ml" as const, active: true };
const alert = (over: Partial<Alert>): Alert => ({
  type: "NEAR_EXPIRY", sku, availableQty: 12000, minStock: 5000, lot: { id: 3, code: "L-01" }, qty: 2000,
  expiryDate: "2026-12-20", daysLeft: 6, wasteRiskQty: null, ...over,
});
const page = <T,>(items: T[], totalItems = items.length) => ({ items, page: 0, size: 20, totalItems, totalPages: items.length ? 1 : 0 });

let requests: string[] = [];
/** `counts`: số trả về theo từng loại cho `size=1`; số âm nghĩa là trả lỗi 500 cho loại đó. */
function backend(counts: Partial<Record<AlertType, number>>, list: Alert[] = []) {
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    requests.push(input);
    const url = new URL(input, "http://x");
    if (url.pathname === "/api/skus/7") return Response.json({ id: 7, code: "SUA", name: "Sữa tươi", category: "Sữa", baseUnit: "ml", trackExpiry: true, minStock: 5000, expiryWarnDays: 7, active: true, units: [] });
    if (url.pathname !== "/api/alerts") return Response.json({ code: "NOT_FOUND", detail: "Không tìm thấy." }, { status: 404 });
    if (url.searchParams.get("size") === "1") {
      const count = counts[url.searchParams.get("type") as AlertType] ?? 0;
      if (count < 0) return Response.json({ code: "INTERNAL", detail: "Lỗi máy chủ." }, { status: 500 });
      return Response.json({ items: [], page: 0, size: 1, totalItems: count, totalPages: count });
    }
    return Response.json(page(list));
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
});

describe("quy tắc cảnh báo", () => {
  it("STAFF không có REORDER; OWNER và MANAGER có đủ 6 loại", () => {
    expect(alertTypesFor("STAFF")).toEqual(ALERT_TYPES.filter((t) => t !== "REORDER"));
    expect(alertTypesFor("OWNER")).toEqual([...ALERT_TYPES]);
    expect(alertTypesFor("MANAGER")).toHaveLength(6);
    expect([canSeeAlertType("STAFF", "REORDER"), canSeeAlertType("MANAGER", "REORDER"), canSeeAlertType("STAFF", "LOW_STOCK")]).toEqual([false, true, true]);
  });

  it("đơn vị đếm: SKU hoặc lô, nhận biết loại hợp lệ", () => {
    expect(ALERT_UNITS).toEqual({ OUT_OF_STOCK: "SKU", EXPIRED: "lô", LOW_STOCK: "SKU", NEAR_EXPIRY: "lô", EXPIRY_RISK: "lô", REORDER: "SKU" });
    expect([isAlertType("EXPIRED"), isAlertType("expired"), isAlertType("")]).toEqual([true, false, false]);
  });

  it("đếm bằng totalItems của size=1, không cộng ở trình duyệt", async () => {
    backend({ LOW_STOCK: 42 });
    expect(await fetchAlertCount("LOW_STOCK")).toBe(42);
    expect(requests).toEqual(["/api/alerts?type=LOW_STOCK&size=1"]);
  });

  it("breadcrumb của trang Cảnh báo", () => {
    expect(breadcrumbsFor("/alerts")).toEqual(["Tra cứu", "Cảnh báo"]);
  });
});

describe("Tổng quan", () => {
  it("hiện số theo loại kèm đơn vị, không có dòng tổng, số 0 vẫn là 0 và vẫn bấm được", async () => {
    backend({ OUT_OF_STOCK: 3, NEAR_EXPIRY: 1200, EXPIRY_RISK: 0 });
    show(<Overview />);
    const table = await screen.findByRole("table", { name: "Số cảnh báo theo loại" });
    await waitFor(() => expect(within(table).getByText("1.200")).toBeTruthy());
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(6);
    expect(rows[0]!.textContent).toContain("3 SKU");
    expect(rows[3]!.textContent).toContain("1.200 lô");
    expect(rows[4]!.textContent).toContain("0 lô");
    expect(within(table).queryByText(/tổng/i)).toBeNull();
    expect(within(table).getByRole("link", { name: "Cần đặt hàng" }).getAttribute("href")).toBe("/alerts?type=REORDER");
    expect(within(table).getByRole("link", { name: "Nguy cơ hết hạn" }).getAttribute("href")).toBe("/alerts?type=EXPIRY_RISK");
  });

  it.each(["OWNER", "MANAGER", "STAFF"] as const)("thao tác nhanh theo đúng quyền %s và chỉ liên kết đến trang có sẵn", async (role) => {
    session.role = role;
    backend({});
    show(<Overview />);
    const actions = screen.getByRole("region", { name: "Thao tác nhanh" });
    for (const [label, href] of [
      ["Tạo phiếu nhập", "/receipts/new"], ["Tạo phiếu xuất", "/issues/new"],
      ["Tra cứu số tồn", "/inventory"], ["Mở đợt kiểm kê", "/stocktakes"],
    ]) {
      expect(within(actions).getByRole("link", { name: new RegExp(label!) }).getAttribute("href")).toBe(href);
    }
    const purchase = within(actions).queryByRole("link", { name: /Xem đề xuất nhập/ });
    if (role === "STAFF") expect(purchase).toBeNull();
    else expect(purchase?.getAttribute("href")).toBe("/replenishment");
    await waitFor(() => expect(requests).toHaveLength(role === "STAFF" ? 5 : 6));
    expect(requests.every((request) => request.startsWith("/api/alerts?"))).toBe(true);
  });

  it("gọi từng loại một lần (độc lập, không trùng) và đều kèm size=1", async () => {
    backend({});
    show(<Overview />);
    await waitFor(() => expect(requests).toHaveLength(6));
    expect([...requests].sort()).toEqual(ALERT_TYPES.map((t) => `/api/alerts?type=${t}&size=1`).sort());
  });

  it("STAFF không thấy và không gọi REORDER", async () => {
    session.role = "STAFF";
    backend({ LOW_STOCK: 2 });
    show(<Overview />);
    await waitFor(() => expect(requests).toHaveLength(5));
    expect(screen.queryByText("Cần đặt hàng")).toBeNull();
    expect(requests.some((r) => r.includes("REORDER"))).toBe(false);
  });

  it("lỗi một loại không ảnh hưởng loại khác, phân biệt với 0; thử lại chỉ tải loại đó", async () => {
    backend({ OUT_OF_STOCK: 5, EXPIRED: -1 });
    show(<Overview />);
    const table = await screen.findByRole("table", { name: "Số cảnh báo theo loại" });
    await waitFor(() => expect(within(table).getByText("Không tải được")).toBeTruthy());
    expect(within(table).getByText("5")).toBeTruthy();
    expect(within(table).getAllByText("Không tải được")).toHaveLength(1);
    expect(within(table).getAllByText("0")).toHaveLength(4);
    const before = requests.length;
    fireEvent.click(within(table).getByRole("button", { name: "Thử lại Hết hạn" }));
    await waitFor(() => expect(requests.length).toBe(before + 1));
    expect(requests.at(-1)).toBe("/api/alerts?type=EXPIRED&size=1");
  });

  it("đang tải hiện trạng thái tải riêng từng ô, chưa hiện 0", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    show(<Overview />);
    expect(await screen.findAllByRole("status", { name: /Đang tải/ })).toHaveLength(6);
    expect(screen.queryByText("0")).toBeNull();
  });

  it("không tự tải lại khi cửa sổ lấy lại focus hoặc có mạng lại", async () => {
    backend({});
    show(<Overview />);
    await waitFor(() => expect(requests).toHaveLength(6));
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("online"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(requests).toHaveLength(6);
  });
});

describe("danh sách cảnh báo", () => {
  it("lọc trên URL, hiện lô và SL, Enter mở chi tiết SKU", async () => {
    nav.query = "type=NEAR_EXPIRY&category=S%C3%BAa&page=2";
    backend({}, [alert({})]);
    show(<AlertList />);
    const row = (await screen.findByText("Sữa tươi")).closest("tr")!;
    expect(requests.find((r) => !r.includes("size=1"))).toBe("/api/alerts?type=NEAR_EXPIRY&category=S%C3%BAa&page=2");
    for (const text of ["Cận hạn", "L-01", "20/12/2026", "Còn 6 ngày", "2.000", "12.000", "5.000"]) expect(within(row).getByText(text)).toBeTruthy();
    fireEvent.keyDown(row, { key: "Enter" });
    expect(nav.push).toHaveBeenCalledWith("/inventory/7");
  });

  it("cột SL có nguy cơ hết hạn chỉ có số ở loại EXPIRY_RISK", async () => {
    backend({}, [alert({ type: "EXPIRY_RISK", wasteRiskQty: 1500.5 }), alert({ type: "LOW_STOCK", lot: null, qty: null, expiryDate: null, daysLeft: null, sku: { ...sku, id: 8 } })]);
    show(<AlertList />);
    await screen.findAllByText("Sữa tươi");
    expect(screen.getByRole("columnheader", { name: "SL có nguy cơ hết hạn" })).toBeTruthy();
    expect(screen.queryByText("Có thể hủy")).toBeNull();
    const rows = screen.getAllByRole("row").slice(1);
    expect(within(rows[0]!).getByText("1.500,5")).toBeTruthy();
    expect(within(rows[1]!).queryByText("1.500,5")).toBeNull();
    expect(within(rows[1]!).getAllByText("—").length).toBeGreaterThanOrEqual(4);
  });

  it("SKU ngừng dùng có nhãn; lô quá hạn hiện số ngày quá hạn", async () => {
    backend({}, [alert({ type: "EXPIRED", daysLeft: -3, sku: { ...sku, active: false } })]);
    show(<AlertList />);
    expect(await screen.findByText("Ngừng dùng")).toBeTruthy();
    expect(screen.getByText("Quá 3 ngày")).toBeTruthy();
  });

  it("trạng thái rỗng, lỗi (thử lại), và đang tải", async () => {
    backend({}, []);
    const first = show(<AlertList />);
    expect(await screen.findByText("Không có cảnh báo nào")).toBeTruthy();
    first.unmount();

    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ code: "INTERNAL", detail: "Lỗi máy chủ." }, { status: 500 })));
    show(<AlertList />);
    expect(await screen.findByRole("button", { name: "Thử lại" })).toBeTruthy();
  });

  it("OWNER chọn được REORDER; mô tả loại được hiện", async () => {
    nav.query = "type=REORDER";
    backend({}, []);
    show(<AlertList />);
    await screen.findByText("Không có cảnh báo khớp bộ lọc");
    expect(screen.getByRole("option", { name: "Cần đặt hàng" })).toBeTruthy();
    expect(screen.getByText(/công thức chi tiết ở Gợi ý nhập/)).toBeTruthy();
    expect(requests).toEqual(["/api/alerts?type=REORDER&page=0"]);
  });

  it("STAFF mở thẳng URL REORDER: thông báo, không gọi API, không có lựa chọn REORDER", () => {
    session.role = "STAFF";
    nav.query = "type=REORDER";
    backend({}, []);
    show(<AlertList />);
    expect(screen.getByText("Loại cảnh báo này chỉ dành cho Chủ kho và Quản lý")).toBeTruthy();
    expect(screen.queryByRole("option", { name: "Cần đặt hàng" })).toBeNull();
    expect(requests).toEqual([]);
  });

  it("loại không hợp lệ trên URL: thông báo, không gọi API", () => {
    nav.query = "type=BOGUS";
    backend({}, []);
    show(<AlertList />);
    expect(screen.getByText("Loại cảnh báo không hợp lệ")).toBeTruthy();
    expect(requests).toEqual([]);
  });

  it("chip SKU từ liên kết, bấm để bỏ lọc", async () => {
    nav.query = "skuId=7";
    backend({}, [alert({})]);
    show(<AlertList />);
    fireEvent.click(await screen.findByRole("button", { name: "Bỏ lọc SKU" }));
    expect(nav.replace).toHaveBeenCalledWith("/alerts", { scroll: false });
    expect(requests.find((r) => r.startsWith("/api/alerts"))).toBe("/api/alerts?skuId=7&page=0");
  });

  it("chỉ có nút Làm mới và phân trang, không có nút ghi dữ liệu", async () => {
    backend({}, [alert({})]);
    show(<AlertList />);
    await screen.findByText("Sữa tươi");
    const labels = screen.getAllByRole("button").map((b) => b.textContent);
    expect(labels).toEqual(["Làm mới", "Trước", "Sau"]);
  });
});

describe("chi tiết SKU", () => {
  it("có liên kết sang cảnh báo của SKU", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: string) => {
      if (input.startsWith("/api/skus/7")) return Response.json({ id: 7, code: "SUA", name: "Sữa tươi", category: null, baseUnit: "ml", trackExpiry: true, minStock: 0, expiryWarnDays: 7, active: true, units: [{ id: 1, code: "ml", factor: 1 }] });
      return Response.json(page([]));
    }));
    show(<SkuDetail skuId={7} />);
    const link = await screen.findByRole("link", { name: "Cảnh báo của SKU này" });
    expect(link.getAttribute("href")).toBe("/alerts?skuId=7");
  });
});
