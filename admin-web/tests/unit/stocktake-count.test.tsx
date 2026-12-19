import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CountScreen } from "@/components/stocktakes/count-screen";
import { breadcrumbsFor } from "@/components/shell/nav";
import type { Role } from "@/lib/auth";
import { loadLine, listLines } from "@/lib/count-drafts";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), search: "" }));
const session = vi.hoisted(() => ({ id: 1, role: "STAFF" as Role }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/stocktakes/7",
  useSearchParams: () => new URLSearchParams(nav.search),
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ user: { id: session.id, username: "u", fullName: "U", role: session.role }, logout: vi.fn() }),
}));

const DECOYS = ["987654", "424242", "777777", "555555", "31.75"];
const ID = 7;

type Row = { n: number; qty: number | null; at: string | null; by: { id: number; fullName: string } | null; times: number; note: string | null };
const pad = (n: number) => String(n).padStart(3, "0");
const makeRows = (count: number): Row[] => Array.from({ length: count }, (_, i) => ({ n: i + 1, qty: null, at: null, by: null, times: 0, note: null }));

/** Đúng hình dạng Backend trả, kể cả các số hệ thống mà màn đếm không được hiện. */
const lineJson = (r: Row) => ({
  id: 5000 + r.n, sku: { id: 100 + r.n, code: `KK${pad(r.n)}`, name: `Nguyên liệu ${r.n}`, baseUnit: "g" }, lot: { id: 9000 + r.n, code: `L${r.n}`, expiryDate: null },
  systemQty: 987654, countedQty: r.qty, variance: r.qty === null ? null : 424242, variancePercent: r.qty === null ? null : 31.75,
  countedAt: r.at, countedBy: r.by, note: r.note, countCount: r.times, currentQty: 777777,
});

let rows: Row[];
let status: string;
let unlisted: { n: number }[];
let unlistedTotal: number;
let history: { id: number; qty: number; at: string; by: number; superseded: boolean; note: string | null }[];
type Call = { path: string; method: string; body: string | undefined };
let calls: Call[];
type Reply = () => Response | Promise<Response>;
let postReplies: Reply[];
let afterPost: (() => void) | null;
let clock: number;

const problem = (code: string, detail: string, extra: Record<string, unknown> = {}, httpStatus = 422) => (): Response =>
  Response.json({ status: httpStatus, code, title: code, detail, ...extra }, { status: httpStatus, headers: { "Content-Type": "application/problem+json" } });
const lost = (): Response => {
  throw new TypeError("Failed to fetch");
};

const countJson = (r: Row, qty: number, by = 1) => ({
  id: 800 + r.n + clock, lineId: 5000 + r.n, stocktakeId: ID, sku: { id: 100 + r.n, code: `KK${pad(r.n)}`, name: `Nguyên liệu ${r.n}`, baseUnit: "g" }, lot: { id: 9000 + r.n, code: `L${r.n}`, expiryDate: null },
  countedQty: qty, systemQty: 987654, variance: 424242, variancePercent: 31.75, countedAt: new Date(Date.UTC(2026, 11, 19, 3, 0, clock)).toISOString(), countedBy: { id: by, fullName: "U" }, note: null, source: "UI", superseded: false,
});

/** Backend giả ghi số đếm vào dữ liệu thật của test, rồi trả bản chụp lần đếm. */
function record(body: string, by = 1): Response {
  const parsed = JSON.parse(body) as { lotId: number; enteredQty: number };
  const target = rows.find((r) => 9000 + r.n === parsed.lotId)!;
  clock += 1;
  const snapshot = countJson(target, parsed.enteredQty, by);
  target.qty = parsed.enteredQty;
  target.at = snapshot.countedAt;
  target.by = { id: by, fullName: "U" };
  target.times += 1;
  afterPost?.();
  return Response.json(snapshot, { status: 201 });
}

function viewResponse(url: URL): Response {
  const counted = url.searchParams.get("counted");
  const skuId = url.searchParams.get("skuId");
  const page = Number(url.searchParams.get("page") ?? 0);
  const size = Number(url.searchParams.get("size") ?? 50);
  const visible = rows.filter((r) => !unlisted.some((u) => u.n === r.n));
  let list = visible;
  if (counted === "true") list = list.filter((r) => r.qty !== null);
  if (counted === "false") list = list.filter((r) => r.qty === null);
  if (skuId) list = list.filter((r) => String(100 + r.n) === skuId);
  const done = visible.filter((r) => r.qty !== null).length;
  return Response.json({
    id: ID, status, reason: "Kiểm kê cuối tuần", locationCode: "MAIN", createdAt: "2026-12-19T01:00:00Z", createdBy: { id: 1, fullName: "Chủ" },
    summary: { lines: visible.length, counted: done, uncounted: visible.length - done, withVariance: 555555 },
    lines: { items: list.slice(page * size, page * size + size).map(lineJson), page, size, totalItems: list.length, totalPages: Math.ceil(list.length / size) },
    unlistedLots: unlisted.map((u) => ({ sku: { id: 100 + u.n, code: `KK${pad(u.n)}`, name: `Nguyên liệu ${u.n}`, baseUnit: "g" }, lot: { id: 9000 + u.n, code: `L${u.n}`, expiryDate: null }, currentQty: 777777 })),
    unlistedTotal, unlistedLimit: 100,
  });
}

function stubBackend() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input, "http://localhost");
      const method = init?.method ?? "GET";
      calls.push({ path: input, method, body: init?.body as string | undefined });
      if (url.pathname === `/api/stocktakes/${ID}` && method === "GET") return viewResponse(url);
      if (url.pathname === `/api/stocktakes/${ID}/counts` && method === "POST") {
        const reply = postReplies.length > 1 ? postReplies.shift()! : postReplies[0]!;
        return reply();
      }
      if (url.pathname === `/api/stocktakes/${ID}/counts`) {
        return Response.json({
          items: history.map((h) => ({ ...countJson(rows[0]!, h.qty, h.by), id: h.id, countedAt: h.at, superseded: h.superseded, note: h.note })),
          page: Number(url.searchParams.get("page") ?? 0), size: 20, totalItems: history.length, totalPages: 1,
        });
      }
      const units = /^\/api\/skus\/(\d+)\/units$/.exec(url.pathname);
      if (units) return Response.json([{ id: Number(units[1]) * 10 + 1, code: "g", factor: 1 }, { id: Number(units[1]) * 10 + 2, code: "kg", factor: 1000 }]);
      if (url.pathname === "/api/skus") {
        const q = (url.searchParams.get("q") ?? "").toUpperCase();
        const found = rows.filter((r) => `KK${pad(r.n)}`.includes(q)).map((r) => ({ id: 100 + r.n, code: `KK${pad(r.n)}`, name: `Nguyên liệu ${r.n}` }));
        return Response.json({ items: found, page: 0, size: 100, totalItems: found.length, totalPages: 1 });
      }
      return Response.json({ code: "NOT_FOUND", detail: "Không tìm thấy." }, { status: 404 });
    }),
  );
}

let client: QueryClient;
const tree = () => (
  <QueryClientProvider client={client}>
    <CountScreen id={ID} />
  </QueryClientProvider>
);
const draw = () => render(tree());
const posts = () => calls.filter((call) => call.method === "POST");
const bodyAt = (index = 0) => JSON.parse(posts()[index]!.body!) as Record<string, unknown>;
const qtyInput = (n: number) => screen.getByLabelText(`Số đếm KK${pad(n)} lô L${n}`) as HTMLInputElement;
const save = (n: number) => screen.getByRole("button", { name: `Lưu KK${pad(n)} lô L${n}` });
const pageLabel = () => screen.getByLabelText("Vị trí trang").textContent;

beforeEach(() => {
  rows = makeRows(3);
  status = "DRAFT";
  unlisted = [];
  unlistedTotal = 0;
  history = [];
  calls = [];
  postReplies = [() => lost()];
  afterPost = null;
  clock = 0;
  nav.search = "";
  session.id = 1;
  session.role = "STAFF";
  sessionStorage.clear();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  stubBackend();
  postReplies = [(): Response => record(JSON.stringify({ lotId: 0 }))];
});
afterEach(() => {
  vi.unstubAllGlobals();
  nav.push.mockReset();
  nav.replace.mockReset();
});

/** Mặc định: ghi thành công theo thân thật được gửi. */
function recordFromBody() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input, "http://localhost");
      const method = init?.method ?? "GET";
      if (method === "POST" && url.pathname === `/api/stocktakes/${ID}/counts`) {
        calls.push({ path: input, method, body: init?.body as string | undefined });
        const reply = postReplies.length > 1 ? postReplies.shift()! : postReplies[0]!;
        return reply === recordMarker ? record(init!.body as string) : reply();
      }
      return passthrough(input, init);
    }),
  );
}
const recordMarker: Reply = () => Response.json({});
const original = (): ((input: string, init?: RequestInit) => Promise<Response>) => globalThis.fetch as never;
let passthrough: (input: string, init?: RequestInit) => Promise<Response | Response>;

function install(replies: Reply[] = [recordMarker]) {
  stubBackend();
  passthrough = original();
  postReplies = replies;
  recordFromBody();
}

describe("đếm mù (QĐ-B1)", () => {
  it("bảng đếm không có số hệ thống, tồn hiện tại, chênh lệch hay lọc chênh lệch; không gửi hasVariance", async () => {
    install();
    rows[0]!.qty = 10;
    rows[0]!.times = 1;
    rows[0]!.by = { id: 2, fullName: "Lan" };
    rows[0]!.at = "2026-12-19T02:00:00Z";
    unlisted = [{ n: 3 }];
    unlistedTotal = 1;
    const { container } = draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    for (const decoy of DECOYS) expect(container.textContent).not.toContain(decoy);
    expect(container.textContent).not.toMatch(/chênh lệch|Có chênh lệch|tồn hiện tại|tồn hệ thống/i);
    expect(screen.queryByRole("option", { name: /chênh lệch/i })).toBeNull();
    expect(calls.every((call) => !call.path.includes("hasVariance"))).toBe(true);
    // Cache React Query cũng không giữ các số đó.
    const cached = JSON.stringify(client.getQueryCache().getAll().map((query) => query.state.data));
    for (const decoy of DECOYS) expect(cached).not.toContain(decoy);
    for (const key of ["systemQty", "currentQty", "variance", "withVariance"]) expect(cached).not.toContain(key);
  });

  it("NOTE_REQUIRED: không số hệ thống ở DOM, thông báo, kho nháp hay cache; ô ghi chú mở sẵn, số vừa nhập giữ nguyên", async () => {
    install([problem("NOTE_REQUIRED", "Lệch trên 10% so với tồn hệ thống 987654", { field: "note", systemQty: 987654, countedQty: 5, variance: 424242 })]);
    const user = userEvent.setup();
    const { container } = draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    await user.type(qtyInput(1), "5{Enter}");
    expect(await screen.findByText(/Số đếm chênh lệch đáng kể so với hệ thống, cần ghi chú 3-200 ký tự/)).toBeTruthy();
    expect(screen.getByLabelText("Nội dung ghi chú KK001 lô L1")).toBeTruthy();
    expect(qtyInput(1).value).toBe("5");
    for (const decoy of DECOYS) expect(container.textContent).not.toContain(decoy);
    expect(JSON.stringify({ ...sessionStorage })).not.toMatch(/987654|424242/);
    const cached = JSON.stringify(client.getQueryCache().getAll().map((query) => query.state.data));
    expect(cached).not.toMatch(/987654|424242/);
    expect(client.getMutationCache().getAll()).toHaveLength(0);
  });

  it("phản hồi 201 của lần đếm (có systemQty/variance) không để lại dấu vết trong DOM, cache và kho nháp", async () => {
    install();
    const user = userEvent.setup();
    const { container } = draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    await user.type(qtyInput(1), "4{Enter}");
    await screen.findByText("Vừa lưu");
    for (const decoy of DECOYS) expect(container.textContent).not.toContain(decoy);
    expect(JSON.stringify({ ...sessionStorage })).not.toMatch(/987654|424242|systemQty/);
  });

  it("lịch sử đếm: có nhãn đã bị thay thế, không số hệ thống", async () => {
    install();
    history = [
      { id: 12, qty: 9, at: "2026-12-19T03:05:00Z", by: 2, superseded: false, note: "đếm lại" },
      { id: 11, qty: 5, at: "2026-12-19T03:00:00Z", by: 1, superseded: true, note: null },
    ];
    const user = userEvent.setup();
    draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    await user.click(screen.getByRole("button", { name: "Lịch sử KK001 lô L1" }));
    const table = await screen.findByRole("table", { name: "Lịch sử đếm" });
    const text = table.textContent ?? "";
    expect(text).toContain("Đã bị thay thế");
    expect(text).toContain("Hiện hành");
    expect(text).toContain("đếm lại");
    for (const decoy of DECOYS) expect(document.body.textContent).not.toContain(decoy);
    expect(calls.some((call) => call.path.includes("/counts?lotId=9001"))).toBe(true);
  });

  it("đợt đã đóng: không hiện bảng dòng và không số hệ thống", async () => {
    install();
    status = "POSTED";
    const { container } = draw();
    await screen.findByText(/không còn ở trạng thái đang kiểm/);
    expect(screen.queryByRole("table", { name: "Bảng đếm kiểm kê" })).toBeNull();
    for (const decoy of DECOYS) expect(container.textContent).not.toContain(decoy);
  });
});

describe("tiến độ và phân trang", () => {
  it("tiến độ lấy từ summary toàn đợt", async () => {
    install();
    rows[0]!.qty = 3;
    draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    const progress = screen.getByRole("region", { name: "Tiến độ đếm" });
    expect(progress.textContent).toContain("Tổng dòng: 3");
    expect(progress.textContent).toContain("Đã đếm: 1");
    expect(progress.textContent).toContain("Chưa đếm: 2");
    expect(screen.getByRole("progressbar", { name: "Tiến độ đếm" }).getAttribute("aria-valuenow")).toBe("1");
  });

  it("120 dòng: trang 1/3 rồi trang 3 (dòng 101-120); đối chiếu totalItems, không báo lệch", async () => {
    install();
    rows = makeRows(120);
    const view = draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    expect(pageLabel()).toContain("Dòng 1-50 / 120");
    expect(pageLabel()).toContain("trang 1/3");
    expect(within(screen.getByRole("table", { name: "Bảng đếm kiểm kê" })).getAllByRole("row")).toHaveLength(51);
    view.unmount();
    nav.search = "page=2";
    draw();
    await waitFor(() => expect(pageLabel()).toContain("Dòng 101-120 / 120"));
    expect(pageLabel()).toContain("trang 3/3");
    expect(screen.queryByText(/Số dòng không khớp/)).toBeNull();
    expect(calls.some((call) => call.path.includes("page=2") && call.path.includes("size=50"))).toBe(true);
  });

  it("đợt 2000 dòng: trang cuối là 40/40, dòng 1951-2000, nút Sau bị khóa; nút Trang cuối ghi page=39 lên URL", async () => {
    install();
    rows = makeRows(2000);
    nav.search = "page=39";
    const user = userEvent.setup();
    draw();
    await waitFor(() => expect(pageLabel()).toContain("Dòng 1951-2000 / 2000"));
    expect(pageLabel()).toContain("trang 40/40");
    expect((screen.getByRole("button", { name: "Sau" }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: "Trước" }));
    expect(nav.replace).toHaveBeenCalledWith("/stocktakes/7?page=38", { scroll: false });
  });

  it("trang vượt số trang hiện có: báo và cho về trang cuối", async () => {
    install();
    rows = makeRows(120);
    nav.search = "page=9";
    const user = userEvent.setup();
    draw();
    await screen.findByText(/vượt quá số trang hiện có/);
    await user.click(screen.getByRole("button", { name: "Về trang cuối" }));
    expect(nav.replace).toHaveBeenCalledWith("/stocktakes/7?page=2", { scroll: false });
  });

  it("totalItems lệch summary toàn đợt (không lọc): cảnh báo, không nói đã xong", async () => {
    install();
    const real = viewResponse;
    void real;
    rows = makeRows(3);
    const base = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, init?: RequestInit) => {
        const response = await base(input, init);
        if (!input.startsWith(`/api/stocktakes/${ID}?`)) return response;
        const body = (await response.json()) as { summary: { lines: number }; lines: { totalItems: number } };
        body.summary.lines = 4; // tóm tắt nói 4 dòng, bảng chỉ có 3
        return Response.json(body);
      }),
    );
    draw();
    expect((await screen.findByRole("alert")).textContent).toContain("bảng báo 3 dòng nhưng tóm tắt toàn đợt là 4");
  });

  it("lọc theo SKU (2 dòng khớp) KHÔNG bị báo lệch so với tổng toàn đợt", async () => {
    install();
    rows = makeRows(10);
    nav.search = "sku=KK002";
    draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    expect(within(screen.getByRole("table", { name: "Bảng đếm kiểm kê" })).getAllByRole("row")).toHaveLength(2);
    expect(screen.queryByText(/Số dòng không khớp/)).toBeNull();
    expect(calls.some((call) => call.path.includes("skuId=102"))).toBe(true);
  });

  it("mã SKU không có: báo rõ, không gọi đợt với skuId", async () => {
    install();
    nav.search = "sku=ZZZ999";
    draw();
    await screen.findByText("Không có SKU mã ZZZ999.");
    expect(calls.some((call) => call.path.includes("skuId="))).toBe(false);
  });

  it("lọc Chưa đếm: totalItems so với summary.uncounted", async () => {
    install();
    rows[0]!.qty = 1;
    nav.search = "counted=no";
    draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    expect(screen.queryByText(/Số dòng không khớp/)).toBeNull();
    expect(calls.some((call) => call.path.includes("counted=false"))).toBe(true);
    expect(within(screen.getByRole("table", { name: "Bảng đếm kiểm kê" })).getAllByRole("row")).toHaveLength(3);
  });
});

describe("lô chưa có dòng", () => {
  it("hiện tổng thật và số đang hiện khi bị cắt; không có tồn hiện tại; đếm từng lô gửi đúng lotId", async () => {
    install();
    unlisted = [{ n: 11 }, { n: 12 }];
    unlistedTotal = 101;
    rows = [...makeRows(3), { n: 11, qty: null, at: null, by: null, times: 0, note: null }, { n: 12, qty: null, at: null, by: null, times: 0, note: null }];
    const user = userEvent.setup();
    const { container } = draw();
    await screen.findByRole("table", { name: "Lô chưa có dòng" });
    expect(screen.getByRole("heading", { name: "Lô chưa có dòng (101)" })).toBeTruthy();
    expect(container.textContent).toContain("Đang hiện 2 trong 101 lô");
    for (const decoy of DECOYS) expect(container.textContent).not.toContain(decoy);
    await user.type(qtyInput(11), "7{Enter}");
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(bodyAt().lotId).toBe(9011);
  });

  it("hết dòng chưa đếm nhưng còn lô chưa có dòng: chưa phải đã xong", async () => {
    install();
    rows.forEach((r) => (r.qty = 1));
    unlisted = [{ n: 11 }];
    unlistedTotal = 1;
    draw();
    await screen.findByText(/còn 1 lô chưa có dòng: chưa đếm xong/);
    expect(screen.queryByText(/Mọi dòng đã có số đếm và không còn/)).toBeNull();
  });

  it("hết cả dòng lẫn lô chưa có dòng: báo đã đếm xong, việc duyệt do máy chủ quyết định", async () => {
    install();
    rows.forEach((r) => (r.qty = 1));
    draw();
    await screen.findByText(/Mọi dòng đã có số đếm và không còn lô chưa có dòng/);
  });
});

describe("đếm một dòng", () => {
  it("Enter lưu: một POST đúng thân, tải lại từ Backend, nhảy tới dòng chưa đếm kế tiếp; STAFF đếm được", async () => {
    install();
    const user = userEvent.setup();
    draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    await user.type(qtyInput(1), "12{Enter}");
    await screen.findByText("Vừa lưu");
    expect(posts()).toHaveLength(1);
    const body = bodyAt();
    expect(Object.keys(body)).toEqual(["requestId", "lotId", "unitId", "enteredQty"]);
    expect(body).toMatchObject({ lotId: 9001, unitId: 1011, enteredQty: 12 });
    expect(qtyInput(1).value).toBe("");
    await waitFor(() => expect(document.activeElement).toBe(qtyInput(2)));
    expect(screen.getByRole("region", { name: "Tiến độ đếm" }).textContent).toContain("Đã đếm: 1");
    expect(listLines(1, ID)).toEqual([]);
  });

  it("0 là số đếm hợp lệ và được gửi; dấu chấm bị chặn, không POST", async () => {
    install();
    const user = userEvent.setup();
    draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    await user.type(qtyInput(1), "1.5{Enter}");
    expect(await screen.findByText(/Dùng dấu phẩy làm dấu thập phân/)).toBeTruthy();
    expect(posts()).toHaveLength(0);
    await user.clear(qtyInput(1));
    await user.type(qtyInput(1), "0{Enter}");
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(bodyAt().enteredQty).toBe(0);
  });

  it("số thập phân đúng từng chữ số trong thân gửi", async () => {
    install();
    const user = userEvent.setup();
    draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    await user.type(qtyInput(1), "123456789012,123456");
    await user.click(save(1));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]!.body).toContain('"enteredQty":123456789012.123456');
  });

  it("bấm đúp Lưu: một POST", async () => {
    let release!: () => void;
    install([() => new Promise<Response>((resolve) => (release = () => resolve(record(JSON.stringify({ lotId: 9001, enteredQty: 4 })))))]);
    const user = userEvent.setup();
    draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    await user.type(qtyInput(1), "4");
    await user.dblClick(save(1));
    expect(posts()).toHaveLength(1);
    release();
    await screen.findByText("Vừa lưu");
  });

  it("NOTE_REQUIRED rồi nhập ghi chú: ghi chú trống bị chặn tại chỗ; có ghi chú thì requestId mới và thân có ghi chú", async () => {
    install([problem("NOTE_REQUIRED", "x", { field: "note", systemQty: 987654 }), recordMarker]);
    const user = userEvent.setup();
    draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    await user.type(qtyInput(1), "5{Enter}");
    await screen.findByLabelText("Nội dung ghi chú KK001 lô L1");
    await user.click(save(1));
    expect(posts()).toHaveLength(1); // ghi chú còn trống: chặn tại chỗ, không gửi
    await user.type(screen.getByLabelText("Nội dung ghi chú KK001 lô L1"), "kệ bị đổ");
    await user.click(save(1));
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(bodyAt(1).note).toBe("kệ bị đổ");
    expect(bodyAt(1).requestId).not.toBe(bodyAt(0).requestId);
  });

  it("422 VALIDATION_FAILED theo trường: hiện dưới ô số, lần gửi sau cùng nội dung giữ requestId", async () => {
    install([
      () =>
        Response.json({ status: 422, code: "VALIDATION_FAILED", title: "t", detail: "Dữ liệu không hợp lệ", errors: [{ field: "enteredQty", message: "quy đổi ra đơn vị gốc không phải số nguyên" }] }, { status: 422, headers: { "Content-Type": "application/problem+json" } }),
    ]);
    const user = userEvent.setup();
    draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    await user.type(qtyInput(1), "1,5{Enter}");
    expect(await screen.findByText("quy đổi ra đơn vị gốc không phải số nguyên")).toBeTruthy();
    await user.click(save(1));
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(bodyAt(1).requestId).toBe(bodyAt(0).requestId);
  });

  it("đơn vị khác: chỉ nạp đơn vị của SKU đang nhập, chọn thùng thì gửi unitId đó", async () => {
    install();
    const user = userEvent.setup();
    draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    expect(calls.some((call) => call.path.includes("/units"))).toBe(false);
    await user.click(qtyInput(2));
    const select = await screen.findByLabelText("Đơn vị KK002 lô L2");
    expect(calls.filter((call) => call.path.includes("/units")).map((c) => c.path)).toEqual(["/api/skus/102/units"]);
    expect(calls.find((call) => call.path.includes("/units"))!.path).toBe("/api/skus/102/units");
    await user.selectOptions(select, "kg");
    await user.type(qtyInput(2), "2");
    await user.click(save(2));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(bodyAt()).toMatchObject({ lotId: 9002, unitId: 1022, enteredQty: 2 });
  });

  it("phím: ↓ và ↑ đổi dòng, Esc hủy sửa, Alt+H mở lịch sử", async () => {
    install();
    const user = userEvent.setup();
    draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    await user.click(qtyInput(1));
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(qtyInput(2));
    await user.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(qtyInput(1));
    await user.keyboard("9{Escape}");
    expect(qtyInput(1).value).toBe("");
    await user.keyboard("{Alt>}h{/Alt}");
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(posts()).toHaveLength(0);
  });

  it("nháp đang gõ sống qua tải lại, và không tự gửi", async () => {
    install();
    const user = userEvent.setup();
    const view = draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    await user.type(qtyInput(1), "33");
    view.unmount();
    draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    expect(qtyInput(1).value).toBe("33");
    expect(posts()).toHaveLength(0);
  });

  it("khi lọc Chưa đếm, dòng vừa lưu vẫn nằm đó, đánh dấu đã rời bộ lọc; tiến độ chỉ theo Backend", async () => {
    install();
    nav.search = "counted=no";
    const user = userEvent.setup();
    draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    await user.type(qtyInput(1), "8{Enter}");
    await screen.findByText("Vừa lưu (đã rời bộ lọc)");
    expect(screen.getByRole("region", { name: "Tiến độ đếm" }).textContent).toContain("Đã đếm: 1");
    expect(pageLabel()).toContain("Dòng 1-2 / 2"); // chỉ dòng của Backend; dòng giữ lại không cộng vào tổng
    expect(screen.queryByText(/Số dòng không khớp/)).toBeNull();
    expect(within(screen.getByRole("table", { name: "Bảng đếm kiểm kê" })).getAllByRole("row")).toHaveLength(4); // tiêu đề + 2 dòng + 1 dòng giữ lại
  });
});

describe("tranh chấp và replay", () => {
  it("bản chụp replay cũ không ghi đè số hiện hành mới hơn: bảng vẫn hiện số của Backend và có thông báo", async () => {
    install([
      () => {
        // lần đếm của mình lúc 03:00:01 (bản chụp), nhưng Backend đã có lần đếm mới hơn của người khác (9)
        const snapshot = countJson(rows[0]!, 5);
        rows[0]!.qty = 9;
        rows[0]!.at = "2026-12-19T09:00:00.000Z";
        rows[0]!.by = { id: 2, fullName: "Lan" };
        rows[0]!.times = 2;
        return Response.json(snapshot, { status: 200, headers: { "Idempotent-Replayed": "true" } });
      },
    ]);
    const user = userEvent.setup();
    draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    await user.type(qtyInput(1), "5{Enter}");
    expect(await screen.findByText(/đã có lần đếm mới hơn; số hiện hành là số của lần ghi sau cùng/)).toBeTruthy();
    const row = screen.getByRole("table", { name: "Bảng đếm kiểm kê" }).querySelector('[data-lot-id="9001"]')!;
    expect(row.textContent).toContain("9 g");
    expect(row.textContent).toContain("Lan");
    expect(screen.getByText("Máy chủ đã nhận lần gửi trước, không ghi thêm.")).toBeTruthy();
  });

  it("người khác cùng đếm lúc mình nhập: số lần đếm tăng quá 1 thì có thông báo trung tính, không chặn", async () => {
    install();
    afterPost = () => {
      rows[0]!.times += 1; // người khác chen một lần đếm giữa lúc mình mở dòng và lúc lưu
    };
    const user = userEvent.setup();
    draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    await user.type(qtyInput(1), "5{Enter}");
    expect(await screen.findByText(/Có người khác cũng đếm dòng này trong lúc bạn nhập/)).toBeTruthy();
    expect(posts()).toHaveLength(1);
  });

  it("không có người khác: không có thông báo tranh chấp", async () => {
    install();
    const user = userEvent.setup();
    draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    await user.type(qtyInput(1), "5{Enter}");
    await screen.findByText("Vừa lưu");
    expect(screen.queryByText(/Có người khác cũng đếm/)).toBeNull();
    expect(screen.queryByText(/đã có lần đếm mới hơn/)).toBeNull();
  });
});

describe("chưa rõ kết quả", () => {
  async function unknownOutcome(user: ReturnType<typeof userEvent.setup>) {
    install([lost, recordMarker]);
    draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    await user.type(qtyInput(1), "6{Enter}");
    await screen.findByRole("region", { name: "Đối soát lần đếm chưa rõ kết quả" });
  }

  it("mất mạng: khóa đúng dòng đó, hiện khung đối soát, dòng khác vẫn nhập được; Gửi lại chỉ sau Kiểm tra, đúng thân và requestId", async () => {
    const user = userEvent.setup();
    await unknownOutcome(user);
    const panel = screen.getByRole("region", { name: "Đối soát lần đếm chưa rõ kết quả" });
    expect(panel.textContent).toContain("1 lần đếm chưa rõ kết quả");
    expect(screen.queryByLabelText("Số đếm KK001 lô L1")).toBeNull();
    expect(screen.getByText(/Chưa rõ kết quả lần gửi trước \(số 6\)/)).toBeTruthy();
    expect(qtyInput(2).disabled).toBe(false);
    const sent = loadLine(1, ID, 9001)!;
    expect(sent.intent.unresolved).toBe(true);
    expect(within(panel).queryByRole("button", { name: /Gửi lại đúng nội dung cũ/ })).toBeNull();
    await user.click(within(panel).getByRole("button", { name: /^Kiểm tra / }));
    expect(await within(panel).findByText(/Chưa thấy lần đếm nào của tài khoản này/)).toBeTruthy();
    await user.click(within(panel).getByRole("button", { name: /Gửi lại đúng nội dung cũ/ }));
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(posts()[1]!.body).toBe(posts()[0]!.body);
    await waitFor(() => expect(screen.queryByRole("region", { name: "Đối soát lần đếm chưa rõ kết quả" })).toBeNull());
    expect(loadLine(1, ID, 9001)).toBeNull();
  });

  it("tải lại trang: khung đối soát, requestId và thân còn nguyên, không tự gửi lại", async () => {
    const user = userEvent.setup();
    await unknownOutcome(user);
    const before = loadLine(1, ID, 9001)!;
    document.body.innerHTML = "";
    calls = [];
    install([lost]);
    draw();
    await screen.findByRole("region", { name: "Đối soát lần đếm chưa rõ kết quả" });
    expect(loadLine(1, ID, 9001)).toEqual(before);
    expect(posts()).toHaveLength(0);
  });

  it("gửi lại bị 503: vẫn chưa rõ, cùng requestId; lần sau replay 200 thì xong", async () => {
    const user = userEvent.setup();
    install([lost, problem("UNAVAILABLE", "bận", {}, 503), () => Response.json(countJson(rows[0]!, 6), { status: 200, headers: { "Idempotent-Replayed": "true" } })]);
    draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    await user.type(qtyInput(1), "6{Enter}");
    const panel = await screen.findByRole("region", { name: "Đối soát lần đếm chưa rõ kết quả" });
    await user.click(within(panel).getByRole("button", { name: /^Kiểm tra / }));
    await user.click(await within(panel).findByRole("button", { name: /Gửi lại đúng nội dung cũ/ }));
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(loadLine(1, ID, 9001)!.intent.unresolved).toBe(true);
    await user.click(within(screen.getByRole("region", { name: "Đối soát lần đếm chưa rõ kết quả" })).getByRole("button", { name: /Gửi lại đúng nội dung cũ/ }));
    await waitFor(() => expect(posts()).toHaveLength(3));
    expect(new Set(posts().map((call) => call.body)).size).toBe(1);
    await waitFor(() => expect(loadLine(1, ID, 9001)).toBeNull());
  });

  it("Gửi lại tất cả chạy lần lượt và chỉ sau khi đã kiểm tra tất cả", async () => {
    const user = userEvent.setup();
    install([lost, lost, recordMarker]);
    draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    await user.type(qtyInput(1), "6{Enter}");
    await screen.findByRole("region", { name: "Đối soát lần đếm chưa rõ kết quả" });
    await user.type(qtyInput(2), "7");
    await user.click(save(2));
    await waitFor(() => expect(screen.getByText("2 lần đếm chưa rõ kết quả")).toBeTruthy());
    const panel = screen.getByRole("region", { name: "Đối soát lần đếm chưa rõ kết quả" });
    expect((within(panel).getByRole("button", { name: /Gửi lại tất cả/ }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(within(panel).getByRole("button", { name: "Kiểm tra tất cả" }));
    await waitFor(() => expect((within(panel).getByRole("button", { name: /Gửi lại tất cả/ }) as HTMLButtonElement).disabled).toBe(false));
    await user.click(within(panel).getByRole("button", { name: /Gửi lại tất cả/ }));
    await waitFor(() => expect(posts()).toHaveLength(4));
    expect(posts()[2]!.body).toBe(posts()[0]!.body);
    expect(posts()[3]!.body).toBe(posts()[1]!.body);
  });

  it("bỏ yêu cầu cũ cần tích xác nhận, giữ số đã nhập và dùng requestId mới", async () => {
    const user = userEvent.setup();
    await unknownOutcome(user);
    const oldId = loadLine(1, ID, 9001)!.intent.requestId;
    const panel = screen.getByRole("region", { name: "Đối soát lần đếm chưa rõ kết quả" });
    await user.click(within(panel).getByRole("button", { name: "Bỏ yêu cầu cũ" }));
    const confirm = within(panel).getByRole("button", { name: "Bỏ yêu cầu cũ, nhập lại số đếm" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    await user.click(within(panel).getByRole("checkbox"));
    await user.click(confirm);
    await waitFor(() => expect(screen.queryByRole("region", { name: "Đối soát lần đếm chưa rõ kết quả" })).toBeNull());
    expect(loadLine(1, ID, 9001)!.intent.requestId).not.toBe(oldId);
    await waitFor(() => expect(qtyInput(1).value).toBe("6"));
    expect(qtyInput(1).disabled).toBe(false);
  });
});

describe("đợt đã đóng", () => {
  it("STATE_CONFLICT khi đang đếm: khóa mọi ô, ẩn bảng, nhưng khung đối soát của lần chưa rõ vẫn hiện và gửi lại được", async () => {
    const user = userEvent.setup();
    install([lost, problem("STATE_CONFLICT", "Đợt đã đóng", {}, 409)]);
    draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    await user.type(qtyInput(1), "6{Enter}");
    await screen.findByRole("region", { name: "Đối soát lần đếm chưa rõ kết quả" });
    await user.type(qtyInput(2), "3");
    status = "POSTED"; // đợt vừa được duyệt ở nơi khác
    await user.click(save(2));
    await screen.findByText(/không còn ở trạng thái đang kiểm/);
    expect(screen.queryByRole("table", { name: "Bảng đếm kiểm kê" })).toBeNull();
    const panel = screen.getByRole("region", { name: "Đối soát lần đếm chưa rõ kết quả" });
    expect(panel.textContent).toContain("1 lần đếm chưa rõ kết quả");
    await user.click(within(panel).getByRole("button", { name: /^Kiểm tra / }));
    await user.click(await within(panel).findByRole("button", { name: /Gửi lại đúng nội dung cũ/ }));
    // Backend: đợt đóng, lần cũ chưa ghi => bỏ trạng thái chưa rõ nhưng GIỮ nội dung (không xóa thông tin đối soát âm thầm)
    await waitFor(() => expect(loadLine(1, ID, 9001)!.intent.unresolved).toBe(false));
    expect(loadLine(1, ID, 9001)!.data.qty).toBe("6");
  });

  it("đợt không còn DRAFT khi vào: ẩn bảng nhưng khung đối soát hiện từ kho nháp", async () => {
    const user = userEvent.setup();
    await (async () => {
      install([lost]);
      draw();
      await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
      await user.type(qtyInput(1), "6{Enter}");
      await screen.findByRole("region", { name: "Đối soát lần đếm chưa rõ kết quả" });
    })();
    document.body.innerHTML = "";
    status = "CANCELLED";
    install([lost]);
    draw();
    await screen.findByText(/không còn ở trạng thái đang kiểm/);
    expect(screen.queryByRole("table", { name: "Bảng đếm kiểm kê" })).toBeNull();
    expect(screen.getByRole("region", { name: "Đối soát lần đếm chưa rõ kết quả" })).toBeTruthy();
  });

  it("lỗi tải đợt vẫn không làm mất khung đối soát", async () => {
    const user = userEvent.setup();
    install([lost]);
    draw();
    await screen.findByRole("table", { name: "Bảng đếm kiểm kê" });
    await user.type(qtyInput(1), "6{Enter}");
    await screen.findByRole("region", { name: "Đối soát lần đếm chưa rõ kết quả" });
    document.body.innerHTML = "";
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ code: "INTERNAL", detail: "Lỗi máy chủ" }, { status: 500 })));
    draw();
    await screen.findByRole("region", { name: "Đối soát lần đếm chưa rõ kết quả" });
  });
});

describe("điều hướng", () => {
  it("đường dẫn /stocktakes/{id} có breadcrumb riêng", () => {
    expect(breadcrumbsFor("/stocktakes/7")).toEqual(["Ghi kho", "Kiểm kê", "Đếm"]);
  });
});
