import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SuggestionDetail } from "@/components/replenishment/suggestion-detail";
import { SuggestionListPage } from "@/components/replenishment/suggestion-list";
import { AlertList } from "@/components/alerts/alert-list";
import type { Role } from "@/lib/auth";
import { hasSuggestedQty, WARNING_INFO } from "@/lib/replenishment";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), query: "" }));
const session = vi.hoisted(() => ({ role: "OWNER" as Role }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/replenishment",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ user: { id: 7, username: "u", fullName: "U", role: session.role }, logout: vi.fn() }),
}));

/** Văn bản JSON thô: giữ nguyên chữ số 64 bit để kiểm tra không làm tròn. */
const suggestion = (over: Record<string, string> = {}) => {
  const fields: Record<string, string> = {
    sku: '{"id":5,"code":"SUA-01","name":"Sữa tươi","category":"Sữa","baseUnit":"ml","active":true,"supplierId":3}',
    asOf: '"2026-12-19"', windowDays: "28", validDays: "20",
    excludedDays: '{"beforeFirstReceipt":3,"noStock":4,"depleted":1}',
    consumedQty: "40000", dailyUsage: "2000.5", usageSource: '"HISTORY"', confidence: '"NORMAL"',
    leadTimeDays: "2", reviewDays: "7", safetyDays: "2", minStock: "0", shelfLifeDays: "30", orderPackQty: "12000", moqQty: "12000",
    availableQty: "9000", usableQty: "7000.25", onOrderQty: "0", safetyStock: "4001", reorderPoint: "8002", inventoryPosition: "7000.25",
    needsOrder: "true", rawOrderQty: "15000.75", suggestedQty: "24000", maxOrderQty: "57000", daysOfCover: "3.5",
    negativeHistoryDays: "0", shortageQty: "0", shortageRatio: "null", warnings: '["LOW_CONFIDENCE","ORDER_OVERDUE","SOMETHING_NEW"]', ...over,
  };
  return `{${Object.entries(fields).map(([key, value]) => `"${key}":${value}`).join(",")}}`;
};
const pageText = (items: string[]) => `{"items":[${items.join(",")}],"page":0,"size":20,"totalItems":${items.length},"totalPages":${items.length ? 1 : 0}}`;
const textResponse = (body: string, status = 200) => new Response(body, { status, headers: { "Content-Type": "application/json" } });

let paths: string[];
let respond: (path: string) => Response;
beforeEach(() => {
  paths = [];
  nav.query = "";
  session.role = "OWNER";
  respond = (path) => {
    if (path.startsWith("/api/suppliers")) return textResponse('{"items":[{"id":3,"name":"NCC Sữa","leadTimeDays":2,"active":true}],"page":0,"size":100,"totalItems":1,"totalPages":1}');
    if (path.startsWith("/api/replenishment/suggestions/5")) return textResponse(`{"suggestion":${suggestion()},"lots":[{"lot":{"id":1,"code":"L-01"},"expiryDate":"2027-01-10","qty":9000,"daysToUse":4,"usedQty":8000,"wasteRiskQty":null,"usableAfter":1000}],"days":[{"date":"2026-12-18","consumedQty":2000,"status":"COUNTED"},{"date":"2026-12-17","consumedQty":0,"status":"NO_STOCK"}]}`);
    if (path.startsWith("/api/replenishment/suggestions")) return textResponse(pageText([suggestion()]));
    return textResponse(pageText([]));
  };
  vi.stubGlobal("fetch", vi.fn(async (input: string) => (paths.push(input), respond(input))));
});
afterEach(() => {
  nav.push.mockReset();
  nav.replace.mockReset();
  vi.unstubAllGlobals();
});
const show = (node: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>);

describe("danh sách gợi ý nhập", () => {
  it("hiện số do Backend tính, nhà cung cấp theo tên, cảnh báo có nhãn; Enter mở chi tiết", async () => {
    show(<SuggestionListPage />);
    const table = await screen.findByRole("table", { name: "Gợi ý nhập" });
    expect(await within(table).findByText("SUA-01")).toBeTruthy();
    const body = within(table.querySelector("tbody")!);
    expect(body.getByText("Cần đặt")).toBeTruthy();
    expect(within(table).getByText("24.000")).toBeTruthy();
    expect(within(table).getByText("7.000,25")).toBeTruthy();
    expect(await within(table).findByText("NCC Sữa")).toBeTruthy();
    expect(within(table).getByText("Độ tin cậy thấp")).toBeTruthy();
    expect(within(table).getByText("SOMETHING_NEW")).toBeTruthy(); // mã lạ không bị bỏ
    fireEvent.keyDown(within(table).getAllByRole("row")[1]!, { key: "Enter" });
    expect(nav.push).toHaveBeenCalledWith("/replenishment/5");
  });

  it("bộ lọc trên URL đi thẳng vào truy vấn", async () => {
    nav.query = "needsOrder=true&supplierId=3&category=S%E1%BB%AFa&q=sua";
    show(<SuggestionListPage />);
    await screen.findByText("SUA-01");
    const request = paths.find((path) => path.startsWith("/api/replenishment/suggestions"))!;
    const params = new URL(request, "http://x").searchParams;
    expect([params.get("needsOrder"), params.get("supplierId"), params.get("category"), params.get("q")]).toEqual(["true", "3", "Sữa", "sua"]);
  });

  it("giá trị needsOrder lạ: thông báo, không gọi API gợi ý", async () => {
    nav.query = "needsOrder=maybe";
    show(<SuggestionListPage />);
    await screen.findByText("Giá trị lọc không hợp lệ");
    expect(paths.filter((path) => path.startsWith("/api/replenishment"))).toHaveLength(0);
  });

  it("STAFF: không có quyền, không gửi request nào", () => {
    session.role = "STAFF";
    show(<SuggestionListPage />);
    expect(screen.getByText("Không có quyền truy cập")).toBeTruthy();
    expect(paths).toHaveLength(0);
  });

  it("403 từ Backend hiện lỗi, không hiện danh sách rỗng", async () => {
    respond = () => textResponse('{"code":"FORBIDDEN","detail":"Không đủ quyền."}', 403);
    show(<SuggestionListPage />);
    await screen.findByText(/Không đủ quyền/);
    expect(screen.queryByText("Chưa có SKU hoạt động")).toBeNull();
  });
});

describe("chi tiết gợi ý nhập", () => {
  it("bảng diễn giải có ký hiệu, giá trị và công thức; số thập phân giữ nguyên", async () => {
    show(<SuggestionDetail skuId={5} />);
    const table = await screen.findByRole("table", { name: "Diễn giải công thức" });
    const row = (symbol: string) => within(table).getByText(symbol, { selector: "td" }).closest("tr")!;
    expect(row("SS").textContent).toContain("SS = max(M, d × S)");
    expect(row("ROP").textContent).toContain("ROP = d × L + SS");
    expect(row("IP").textContent).toContain("IP = U + O");
    expect(row("Q_thô").textContent).toContain("15.000,75 ml");
    expect(row("Q").textContent).toContain("24.000 ml");
    expect(row("U").textContent).toContain("7.000,25 ml");
    expect(row("U / d").textContent).toContain("3,5 ngày");
    expect(row("D").textContent).toContain("Bỏ 3 ngày trước lần nhập đầu, 4 ngày không có tồn, 1 ngày cạn hàng");
  });

  it("số 64 bit không bị làm tròn", async () => {
    respond = (path) =>
      path.startsWith("/api/replenishment/suggestions/5")
        ? textResponse(`{"suggestion":${suggestion({ usableQty: "123456789012345678.5", onOrderQty: "9223372036854775807" })},"lots":[],"days":[]}`)
        : textResponse(pageText([]));
    show(<SuggestionDetail skuId={5} />);
    const table = await screen.findByRole("table", { name: "Diễn giải công thức" });
    expect(table.textContent).toContain("123.456.789.012.345.678,5 ml");
    expect(table.textContent).toContain("9.223.372.036.854.775.807 ml");
  });

  it("lô theo FEFO và tiêu thụ theo ngày; nhãn trạng thái ngày", async () => {
    show(<SuggestionDetail skuId={5} />);
    const lots = await screen.findByRole("table", { name: "Lô hàng theo FEFO" });
    expect(lots.textContent).toContain("L-01");
    expect(lots.textContent).toContain("10/01/2027");
    const days = screen.getByRole("table", { name: "Tiêu thụ theo ngày" });
    expect(days.textContent).toContain("Hợp lệ");
    expect(days.textContent).toContain("Loại: không có tồn");
  });

  it("cảnh báo kèm giải thích; OWNER và MANAGER có nút Ghi nhận đặt hàng, mở hộp thoại có SKU sẵn", async () => {
    show(<SuggestionDetail skuId={5} />);
    expect(await screen.findByText(WARNING_INFO.ORDER_OVERDUE!.hint)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ghi nhận đặt hàng" }));
    const dialog = await screen.findByRole("dialog", { name: "Ghi nhận đặt hàng" });
    expect(within(dialog).getByText(/Lượng đề xuất: 24\.000 ml/)).toBeTruthy();
  });

  it("SKU vô hiệu: thông báo rõ, không có bảng", async () => {
    respond = () => textResponse('{"code":"SKU_INACTIVE","detail":"Không gợi ý nhập cho SKU đã bị vô hiệu."}', 422);
    show(<SuggestionDetail skuId={5} />);
    await screen.findByText(/SKU đã ngừng dùng/);
    expect(screen.queryByRole("table", { name: "Diễn giải công thức" })).toBeNull();
  });

  it("STAFF: không có quyền, không gửi request nào", () => {
    session.role = "STAFF";
    show(<SuggestionDetail skuId={5} />);
    expect(screen.getByText("Không có quyền truy cập")).toBeTruthy();
    expect(paths).toHaveLength(0);
  });

  it("không có tiêu thụ hay thiếu cấu hình: giá trị trống hiện — và cảnh báo thiếu L, không bịa số", async () => {
    respond = (path) =>
      path.startsWith("/api/replenishment/suggestions/5")
        ? textResponse(`{"suggestion":${suggestion({ dailyUsage: "null", leadTimeDays: "null", rawOrderQty: "null", suggestedQty: "null", reorderPoint: "null", safetyStock: "null", maxOrderQty: "null", daysOfCover: "null", needsOrder: "false", warnings: '["LEAD_TIME_MISSING","NO_USAGE_DATA"]' })},"lots":[],"days":[]}`)
        : textResponse(pageText([]));
    show(<SuggestionDetail skuId={5} />);
    const table = await screen.findByRole("table", { name: "Diễn giải công thức" });
    const row = (symbol: string) => within(table).getByText(symbol, { selector: "td" }).closest("tr")!;
    expect(row("Q").cells[2]!.textContent).toBe("—");
    expect(row("L").cells[2]!.textContent).toBe("—");
    expect(screen.getByText("Thiếu thời gian giao hàng")).toBeTruthy();
  });
});

describe("liên kết từ cảnh báo", () => {
  it("dòng REORDER mở màn gợi ý của SKU, loại khác vẫn mở tồn kho", async () => {
    nav.query = "type=REORDER";
    respond = (path) =>
      textResponse(
        pageText([
          '{"type":"REORDER","sku":{"id":5,"code":"SUA-01","name":"Sữa","baseUnit":"ml","active":true},"availableQty":10,"minStock":5,"lot":null,"qty":null,"expiryDate":null,"daysLeft":null,"wasteRiskQty":null}',
        ]).replace(path, path),
      );
    show(<AlertList />);
    const cell = await screen.findByText("SUA-01");
    await act(async () => void fireEvent.keyDown(cell.closest("tr")!, { key: "Enter" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/replenishment/5"));
  });
});

describe("hasSuggestedQty", () => {
  it("chỉ đúng khi có chữ số khác 0, so trên chuỗi", () => {
    expect([hasSuggestedQty(null), hasSuggestedQty(0), hasSuggestedQty("0"), hasSuggestedQty(24000), hasSuggestedQty("123456789012345678")]).toEqual([false, false, false, true, true]);
  });
});
