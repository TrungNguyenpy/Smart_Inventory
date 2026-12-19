import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UserActions } from "@/components/shell/user-actions";
import { ApproveReconcile } from "@/components/stocktakes/approve-reconcile";
import { ResultSection } from "@/components/stocktakes/result-section";
import { ReviewScreen } from "@/components/stocktakes/review-screen";
import { StocktakeEntry } from "@/components/stocktakes/stocktake-entry";
import { INVENTORY_KEY } from "@/lib/inventory";
import { approvedForm, forgetResults, submitApprove } from "@/lib/stocktake-approve";
import { ApiError } from "@/lib/problem";

const ID = 60;
const holder = vi.hoisted(() => ({ role: "MANAGER" as "OWNER" | "MANAGER" | "STAFF", id: 7 }));
const logout = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => `/stocktakes/${ID}/review`,
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ user: { id: holder.id, username: "u", fullName: "Quản lý", role: holder.role }, logout }),
}));

const sku = (id: number, code: string) => ({ id, code, name: `Tên ${code}`, baseUnit: "g" });
const lot = (id: number, code: string) => ({ id, code, expiryDate: null });
const line = (id: number, skuId: number, lotId: number, extra: Record<string, unknown> = {}) => ({
  id, sku: sku(skuId, `SKU${skuId}`), lot: lot(lotId, `LOT${lotId}`), systemQty: 123456, countedQty: 7, variance: -123449, variancePercent: 99.9,
  countedAt: "2026-12-18T04:00:00Z", countedBy: { id: 3, fullName: "Người đếm" }, note: "Mất hàng", countCount: 1, currentQty: 1000, ...extra,
});
const stocktake = (status: string, extra: Record<string, unknown> = {}) => ({
  id: ID, status, reason: "Kiểm kê", locationCode: "MAIN", createdAt: "2026-12-18T03:00:00Z", createdBy: { id: 2, fullName: "A" },
  summary: { lines: 2, counted: 2, uncounted: 0, withVariance: 1 },
  lines: { items: [line(1, 1, 100)], page: 0, size: 100, totalItems: 1, totalPages: 1 },
  unlistedLots: [], unlistedTotal: 0, unlistedLimit: 100, ...extra,
});
const approval = (extra: Record<string, unknown> = {}) => ({
  postedAt: "2026-12-19T05:00:00Z", postedBy: { id: 7, fullName: "Quản lý" }, reason: "Kiểm kê cuối tháng",
  summary: { lines: 2, adjusted: 1, unchanged: 1, increasedLines: 0, decreasedLines: 1 },
  bySku: [{ sku: sku(1, "SKU1"), adjustedLines: 1, increasedLines: 0, decreasedLines: 1, increaseBaseQty: 0, decreaseBaseQty: 3 }], ...extra,
});
const approveResponse = {
  id: ID, status: "POSTED", approval: approval(),
  adjustments: [{ sku: sku(1, "SKU1"), lot: lot(100, "LOT100"), systemQty: 10, countedQty: 7, delta: -3, occurredAt: "2026-12-18T04:00:00Z", preQty: 12, driftQty: 2 }],
};

type Call = { url: string; method: string; body: string | null; signal: AbortSignal | null | undefined };
type Handler = (call: Call) => Response | Promise<Response> | undefined;
let calls: Call[] = [];

function stub(handler: Handler) {
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const call: Call = { url: String(url), method: init?.method ?? "GET", body: typeof init?.body === "string" ? init.body : null, signal: init?.signal };
    calls.push(call);
    return (await handler(call)) ?? Response.json({ items: [], page: 0, size: 50, totalItems: 0, totalPages: 0 });
  }));
}
const problem = (status: number, code: string, detail: string, extra: Record<string, unknown> = {}) =>
  Response.json({ type: "about:blank", title: code, status, code, detail, ...extra }, { status });
const posts = () => calls.filter((call) => call.method === "POST");

let client: QueryClient;
const wrap = (node: ReactNode) => (
  <QueryClientProvider client={client}>{node}</QueryClientProvider>
);

beforeEach(() => {
  sessionStorage.clear();
  forgetResults();
  holder.role = "MANAGER";
  holder.id = 7;
  logout.mockClear();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Đợt DRAFT: bản tóm tắt đếm mù (size=1), bảng đối chiếu (hasVariance), chỉ mục theo trang. */
const draftServer: Handler = (call) => {
  if (call.method === "GET" && call.url.startsWith(`/api/stocktakes/${ID}`)) return Response.json(stocktake("DRAFT"));
  return undefined;
};

async function openTable(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Xem số liệu đối chiếu" }));
  await screen.findByRole("table", { name: "Bảng đối chiếu kiểm kê" });
}

describe("N2: xác nhận trước khi tải số liệu đối chiếu", () => {
  it("trước khi xác nhận chỉ có yêu cầu tóm tắt đếm mù; không có số hệ thống trong DOM; sau xác nhận mới gọi hasVariance=true&size=100", async () => {
    stub(draftServer);
    const user = userEvent.setup();
    render(wrap(<ReviewScreen id={ID} />));
    await screen.findByRole("button", { name: "Xem số liệu đối chiếu" });
    expect(calls.every((call) => !call.url.includes("hasVariance") && !call.url.includes("size=100"))).toBe(true);
    expect(document.body.textContent).not.toMatch(/123\.?456|99,9/);
    expect(screen.getByText(/không phải cơ chế bảo mật của máy chủ/)).toBeTruthy();
    await openTable(user);
    expect(calls.some((call) => call.url.includes("hasVariance=true") && call.url.includes("size=100"))).toBe(true);
    const table = screen.getByRole("table", { name: "Bảng đối chiếu kiểm kê" });
    expect(table.textContent).toContain("123.456");
    expect(table.textContent).toContain("Mất hàng");
  });

  it("STAFF không vào được màn: không có yêu cầu nào tới đợt", async () => {
    holder.role = "STAFF";
    stub(draftServer);
    render(wrap(<ReviewScreen id={ID} />));
    await waitFor(() => expect(document.body.textContent).toMatch(/quyền/i));
    expect(calls).toEqual([]);
  });

  it("rời màn: số liệu đối chiếu bị gỡ khỏi cache, không có trong khóa của màn đếm", async () => {
    stub(draftServer);
    const user = userEvent.setup();
    const view = render(wrap(<ReviewScreen id={ID} />));
    await openTable(user);
    const reviewQueries = () => client.getQueryCache().findAll({ queryKey: [INVENTORY_KEY, "stocktake-review"] });
    expect(reviewQueries().length).toBeGreaterThan(0);
    expect(client.getQueryCache().findAll({ queryKey: [INVENTORY_KEY, "stocktake-count"] })).toHaveLength(0);
    view.unmount();
    expect(reviewQueries()).toHaveLength(0);
    const serialized = JSON.stringify(client.getQueryCache().getAll().map((query) => query.state.data ?? null));
    expect(serialized).not.toContain("123456");
  });

  it("rời màn khi truy vấn còn chạy: hủy request đang bay", async () => {
    let signal: AbortSignal | null | undefined;
    stub((call) => {
      if (call.url.includes("hasVariance")) {
        signal = call.signal;
        return new Promise<Response>(() => {});
      }
      return draftServer(call);
    });
    const user = userEvent.setup();
    const view = render(wrap(<ReviewScreen id={ID} />));
    await user.click(await screen.findByRole("button", { name: "Xem số liệu đối chiếu" }));
    await waitFor(() => expect(signal).toBeDefined());
    expect(signal?.aborted).toBe(false);
    view.unmount();
    await waitFor(() => expect(signal?.aborted).toBe(true));
  });

  it("hạ quyền khi đang xem: màn bị gỡ và cache đối chiếu bị xóa", async () => {
    stub(draftServer);
    const user = userEvent.setup();
    const view = render(wrap(<ReviewScreen id={ID} />));
    await openTable(user);
    holder.role = "STAFF";
    view.rerender(wrap(<ReviewScreen id={ID} />));
    await waitFor(() => expect(screen.queryByRole("table", { name: "Bảng đối chiếu kiểm kê" })).toBeNull());
    expect(client.getQueryCache().findAll({ queryKey: [INVENTORY_KEY, "stocktake-review"] })).toHaveLength(0);
  });
});

describe("duyệt: thành công", () => {
  it("lý do 3-200 ký tự; thành công hiện kết quả với tồn lúc đếm, tồn trước duyệt, biến động và điều chỉnh; không lưu phản hồi vào kho nháp", async () => {
    stub((call) => (call.method === "POST" ? Response.json(approveResponse) : draftServer(call)));
    const user = userEvent.setup();
    render(wrap(<ReviewScreen id={ID} />));
    await openTable(user);
    await user.click(screen.getByRole("button", { name: "Duyệt và ghi sổ" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("không được duyệt đợt đó");
    await user.type(within(dialog).getByLabelText("Lý do duyệt"), "ab");
    await user.click(within(dialog).getByRole("button", { name: "Duyệt và ghi sổ" }));
    expect(await within(dialog).findByText("Lý do tối thiểu 3 ký tự")).toBeTruthy();
    expect(posts()).toHaveLength(0);
    await user.clear(within(dialog).getByLabelText("Lý do duyệt"));
    await user.type(within(dialog).getByLabelText("Lý do duyệt"), "Kiểm kê cuối tháng");
    await user.click(within(dialog).getByRole("button", { name: "Duyệt và ghi sổ" }));
    const table = await screen.findByRole("table", { name: "Các dòng đã điều chỉnh" });
    const cells = within(table).getAllByRole("cell").map((cell) => cell.textContent);
    // SKU, lô, tồn lúc đếm (10), tồn trước duyệt (12), biến động (2), đã đếm (7), điều chỉnh (-3)
    expect(cells.slice(2)).toEqual(["10 g", "12 g", "2 g", "7 g", "-3 g"]);
    expect(JSON.parse(posts()[0]!.body!)).toMatchObject({ reason: "Kiểm kê cuối tháng" });
    expect(Object.values(sessionStorage).join("\n")).not.toMatch(/adjustments|preQty|driftQty/);
    expect(client.getQueryCache().findAll({ queryKey: [INVENTORY_KEY, "stocktake-review"] })).toHaveLength(0);
  });
});

describe("duyệt: bị từ chối", () => {
  async function submitWith(handler: Handler, reason = "Kiểm kê cuối tháng") {
    stub((call) => (call.method === "POST" ? handler(call) : draftServer(call)));
    const user = userEvent.setup();
    render(wrap(<ReviewScreen id={ID} />));
    await openTable(user);
    await user.click(screen.getByRole("button", { name: "Duyệt và ghi sổ" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Lý do duyệt"), reason);
    await user.click(within(dialog).getByRole("button", { name: "Duyệt và ghi sổ" }));
    return { user, dialog };
  }

  it("STOCKTAKE_INCOMPLETE: giữ lý do, hiện danh sách tối đa 50 + 'và n mục khác'; tên tra từ toàn đợt, ID khi không khớp", async () => {
    const uncountedLines = Array.from({ length: 50 }, (_, index) => ({ lineId: 500 + index, skuId: 1, lotId: 100 + (index === 1 ? 0 : index) }));
    // dòng đầu: lô 100 đúng SKU 1 (tra được tên). dòng thứ hai: lô 100 nhưng SKU 99 (không khớp skuId nên phải hiện ID).
    uncountedLines[1] = { lineId: 501, skuId: 99, lotId: 100 };
    const { dialog } = await submitWith(() =>
      problem(409, "STOCKTAKE_INCOMPLETE", "Đợt kiểm kê chưa đầy đủ", { uncountedTotal: 120, uncountedLines, unlistedTotal: 0, unlistedLots: [], limit: 50 }),
    );
    expect(await within(dialog).findByText("Đợt kiểm kê chưa đầy đủ", { selector: "[data-code]" })).toBeTruthy();
    expect(within(dialog).getByText(/và 70 mục khác/)).toBeTruthy();
    expect((within(dialog).getByLabelText("Lý do duyệt") as HTMLInputElement).value).toBe("Kiểm kê cuối tháng");
    await waitFor(() => expect(within(dialog).getAllByText("SKU1 · lô LOT100").length).toBeGreaterThan(0));
    expect(within(dialog).getByText("Lô #100 (SKU #99)")).toBeTruthy();
    expect(within(dialog).getByText("Lô #102 (SKU #1)")).toBeTruthy(); // lô không có trong chỉ mục: ID chính xác, không ghép theo vị trí
    // chỉ mục dựng từ toàn đợt, không kế thừa bộ lọc hasVariance của bảng đang xem
    const indexCalls = calls.filter((call) => call.method === "GET" && call.url.includes("size=100") && !call.url.includes("hasVariance"));
    expect(indexCalls.length).toBeGreaterThan(0);
  });

  it("STOCKTAKE_RETROACTIVE và STOCKTAKE_HISTORY_NEGATIVE dùng đúng mã lỗi đầy đủ", async () => {
    const first = await submitWith(() => problem(409, "STOCKTAKE_RETROACTIVE", "Có biến động hồi tố", { total: 1, lines: [{ lineId: 1, skuId: 1, lotId: 100 }], limit: 50 }));
    expect(await within(first.dialog).findByText("Có biến động hồi tố sau khi đếm", { selector: "[data-code=STOCKTAKE_RETROACTIVE]" })).toBeTruthy();
    cleanup();
    const second = await submitWith(() =>
      problem(409, "STOCKTAKE_HISTORY_NEGATIVE", "Tồn lịch sử âm", { total: 1, items: [{ skuId: 1, lotId: 100, at: "2026-12-18T04:00:00Z", running: -5 }], limit: 50 }),
    );
    expect(await within(second.dialog).findByText("Điều chỉnh làm tồn lịch sử âm", { selector: "[data-code=STOCKTAKE_HISTORY_NEGATIVE]" })).toBeTruthy();
    expect(second.dialog.textContent).toContain("-5");
  });

  it("PERMISSION_DENIED: hiện nguyên văn detail của Backend, không tự suy ra nguyên nhân", async () => {
    const { dialog } = await submitWith(() => problem(403, "PERMISSION_DENIED", "Bạn đã đếm đợt này nên không được duyệt"));
    expect(await within(dialog).findByText("Bạn đã đếm đợt này nên không được duyệt")).toBeTruthy();
  });

  it("STATE_CONFLICT và STOCKTAKE_CONFLICT có hướng dẫn riêng", async () => {
    const state = await submitWith(() => problem(409, "STATE_CONFLICT", "Đợt không còn DRAFT"));
    expect(await within(state.dialog).findByRole("link", { name: "Xem trạng thái và kết quả" })).toBeTruthy();
    cleanup();
    const conflict = await submitWith(() => problem(409, "STOCKTAKE_CONFLICT", "Đợt mở trước V2"));
    expect(await within(conflict.dialog).findByRole("link", { name: "chi tiết chứng từ" })).toBeTruthy();
  });
});

describe("duyệt: chưa rõ kết quả", () => {
  const down: Handler = () => {
    throw new TypeError("network");
  };

  async function reachUnknown() {
    stub((call) => (call.method === "POST" ? down(call) : draftServer(call)));
    const user = userEvent.setup();
    const view = render(wrap(<ReviewScreen id={ID} />));
    await openTable(user);
    await user.click(screen.getByRole("button", { name: "Duyệt và ghi sổ" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Lý do duyệt"), "Kiểm kê cuối tháng");
    await user.click(within(dialog).getByRole("button", { name: "Duyệt và ghi sổ" }));
    const panel = await screen.findByRole("region", { name: "Đối soát lần duyệt chưa rõ kết quả" });
    return { user, panel, view };
  }

  it("đóng hộp thoại, hiện khung đối soát, khóa nút duyệt, không tự gửi lại; tải lại trang vẫn còn và không tự gửi", async () => {
    const { panel, view } = await reachUnknown();
    expect(panel.textContent).toContain("Kiểm kê cuối tháng");
    expect(panel.textContent).toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    expect(posts()).toHaveLength(1);
    view.unmount();
    cleanup();
    stub(draftServer);
    render(wrap(<ReviewScreen id={ID} />));
    await screen.findByRole("region", { name: "Đối soát lần duyệt chưa rõ kết quả" });
    expect(posts()).toHaveLength(0);
  });

  it("đợt đã POSTED không được coi là thành công: Kiểm tra chỉ giải thích, Gửi lại đúng thân cũ mới quyết định", async () => {
    const { user, panel } = await reachUnknown();
    const sentBody = posts()[0]!.body;
    stub((call) => {
      if (call.method === "POST") return Response.json(approveResponse);
      return Response.json(stocktake("POSTED", { approval: approval() }));
    });
    await user.click(within(panel).getByRole("button", { name: "Kiểm tra" }));
    expect(await within(panel).findByText(/không cho biết lần gửi này hay một người khác đã duyệt/)).toBeTruthy();
    expect(posts()).toHaveLength(0);
    await user.click(within(panel).getByRole("button", { name: "Gửi lại đúng nội dung cũ" }));
    await screen.findByRole("table", { name: "Các dòng đã điều chỉnh" });
    expect(posts()).toHaveLength(1);
    expect(posts()[0]!.body).toBe(sentBody);
  });

  it("IDEMPOTENCY_CONFLICT khi gửi lại: nói rõ nguyên nhân, requestId giữ nguyên, không tự đổi", async () => {
    const { user, panel } = await reachUnknown();
    const before = JSON.parse(posts()[0]!.body!) as { requestId: string };
    stub((call) => (call.method === "POST" ? problem(409, "IDEMPOTENCY_CONFLICT", "Trùng mã yêu cầu") : draftServer(call)));
    await user.click(within(panel).getByRole("button", { name: "Kiểm tra" }));
    await user.click(await within(panel).findByRole("button", { name: "Gửi lại đúng nội dung cũ" }));
    expect(await screen.findAllByText(/Ứng dụng không tự đổi mã yêu cầu/)).not.toHaveLength(0);
    expect(panel.textContent).toContain(before.requestId);
    expect(posts()).toHaveLength(1);
    expect((JSON.parse(posts()[0]!.body!) as { requestId: string }).requestId).toBe(before.requestId);
  });
});

describe("đăng xuất", () => {
  it("lần duyệt chưa rõ kết quả: cảnh báo nêu rõ; thông tin replay của lần duyệt thành công thì không cảnh báo", async () => {
    await expect(
      submitApprove({ userId: 7, stocktakeId: ID, reason: "Kiểm kê cuối tháng", post: async () => { throw new ApiError(0, "NETWORK_ERROR", "Mất kết nối"); } }),
    ).rejects.toBeDefined();
    const user = userEvent.setup();
    const view = render(<UserActions />);
    await user.click(screen.getByRole("button", { name: "Đăng xuất" }));
    expect((await screen.findByRole("alertdialog")).textContent).toContain("Còn 1 lần duyệt kiểm kê chưa rõ kết quả");
    view.unmount();
    cleanup();

    sessionStorage.clear();
    await submitApprove({ userId: 7, stocktakeId: ID, reason: "Kiểm kê cuối tháng", post: async () => ({ result: { id: ID, status: "POSTED", approval: { postedAt: "x", postedBy: null, reason: "Kiểm kê cuối tháng", summary: { lines: 0, adjusted: 0, unchanged: 0, increasedLines: 0, decreasedLines: 0 }, bySku: [] }, adjustments: [] }, status: 200 }) });
    expect(Object.keys(sessionStorage).some((key) => key.endsWith(approvedForm(ID)))).toBe(true);
    render(<UserActions />);
    await user.click(screen.getByRole("button", { name: "Đăng xuất" }));
    await waitFor(() => expect(logout).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});

describe("kết quả khi mở lại bằng GET", () => {
  const posted = () => Response.json(stocktake("POSTED", { approval: approval(), lines: { items: [line(1, 1, 100, { systemQty: 10, countedQty: 7, variance: -3 })], page: 0, size: 100, totalItems: 1, totalPages: 1 } }));

  it("tồn trước duyệt và biến động hiện '—' (không phải 0); không có nút tải lại khi không có thông tin replay", async () => {
    stub(() => posted());
    render(wrap(<ResultSection id={ID} />));
    const table = await screen.findByRole("table", { name: "Các dòng đã điều chỉnh" });
    expect(within(table).getAllByRole("cell").map((cell) => cell.textContent).slice(2)).toEqual(["10 g", "—", "—", "7 g", "-3 g"]);
    expect(screen.queryByRole("button", { name: "Tải lại chi tiết điều chỉnh" })).toBeNull();
    expect(posts()).toHaveLength(0);
    expect(calls.every((call) => call.url.includes("hasVariance=true"))).toBe(true);
  });

  it("nút Tải lại chi tiết chỉ khi đúng tài khoản, đúng đợt và đúng lý do; bấm mới gửi, rồi hiện đủ số", async () => {
    await submitApprove({ userId: 7, stocktakeId: ID, reason: "Kiểm kê cuối tháng", post: async () => ({ result: { id: ID, status: "POSTED", approval: { postedAt: "x", postedBy: null, reason: null, summary: { lines: 0, adjusted: 0, unchanged: 0, increasedLines: 0, decreasedLines: 0 }, bySku: [] }, adjustments: [] }, status: 200 }) });
    forgetResults(); // mô phỏng tải lại trang
    stub((call) => (call.method === "POST" ? Response.json(approveResponse) : posted()));
    const user = userEvent.setup();
    render(wrap(<ResultSection id={ID} />));
    const button = await screen.findByRole("button", { name: "Tải lại chi tiết điều chỉnh" });
    expect(posts()).toHaveLength(0); // không tự gửi khi tải lại
    await user.click(button);
    const table = await screen.findByRole("table", { name: "Các dòng đã điều chỉnh" });
    await waitFor(() => expect(within(table).getAllByRole("cell").map((cell) => cell.textContent).slice(2)).toEqual(["10 g", "12 g", "2 g", "7 g", "-3 g"]));
    expect(posts()).toHaveLength(1);
    expect(JSON.parse(posts()[0]!.body!)).toMatchObject({ reason: "Kiểm kê cuối tháng" });
  });

  it("khác lý do hoặc khác người duyệt thì không có nút", async () => {
    await submitApprove({ userId: 7, stocktakeId: ID, reason: "Lý do khác", post: async () => ({ result: { id: ID, status: "POSTED", approval: { postedAt: "x", postedBy: null, reason: null, summary: { lines: 0, adjusted: 0, unchanged: 0, increasedLines: 0, decreasedLines: 0 }, bySku: [] }, adjustments: [] }, status: 200 }) });
    forgetResults();
    stub(() => posted());
    render(wrap(<ResultSection id={ID} />));
    await screen.findByRole("table", { name: "Các dòng đã điều chỉnh" });
    expect(screen.queryByRole("button", { name: "Tải lại chi tiết điều chỉnh" })).toBeNull();
  });
});

describe("N12: màn /stocktakes/{id}", () => {
  it("đợt POSTED: giữ nguyên thông báo không đếm thêm được, có kết quả, không có ô đếm hay nút duyệt", async () => {
    stub(() => Response.json(stocktake("POSTED", { approval: approval() })));
    render(wrap(<StocktakeEntry id={ID} />));
    expect(await screen.findByText("Đợt kiểm kê không còn ở trạng thái đang kiểm, không đếm thêm được.")).toBeTruthy();
    expect(await screen.findByRole("region", { name: "Kết quả duyệt" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Duyệt/ })).toBeNull();
    expect(screen.queryByRole("textbox", { name: /Nhập số đếm|Số đếm/ })).toBeNull();
    expect(screen.getByText(/tạo một đợt kiểm kê điều chỉnh mới/)).toBeTruthy();
    expect(screen.getByText(/Không dùng chức năng đảo phiếu/)).toBeTruthy();
    expect(calls.every((call) => call.method === "GET")).toBe(true);
  });

  it("đợt DRAFT: chỉ màn đếm, không có phần kết quả và không có số hệ thống", async () => {
    stub(() => Response.json(stocktake("DRAFT")));
    render(wrap(<StocktakeEntry id={ID} />));
    await screen.findByRole("heading", { name: /Đếm kiểm kê/ });
    expect(screen.queryByRole("region", { name: "Kết quả duyệt" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/123\.?456/);
  });
});

describe("khung đối soát độc lập", () => {
  it("không có lần duyệt chưa rõ thì không hiện gì", () => {
    stub(() => undefined);
    const { container } = render(wrap(<ApproveReconcile stocktakeId={ID} onResolved={() => {}} />));
    expect(container.textContent).toBe("");
  });
});
