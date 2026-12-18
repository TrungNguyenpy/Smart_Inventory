import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StocktakeCreatePage } from "@/components/stocktakes/stocktake-create";
import type { Role } from "@/lib/auth";
import { loadDraft, saveDraft } from "@/lib/draft-store";
import { newIntent } from "@/lib/write-intent";
import { MAX_SKUS, type SelectedSku, type StocktakeData } from "@/lib/stocktake";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
const session = vi.hoisted(() => ({ id: 1, role: "MANAGER" as Role }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/stocktakes/new",
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ user: { id: session.id, username: "u", fullName: "U", role: session.role }, logout: vi.fn() }),
}));

// Dữ liệu dưới đây chỉ dùng trong test.
type StockRow = {
  skuId: number; code: string; name: string; category: null; baseUnit: string; active: boolean; trackExpiry: boolean; minStock: number; quantity: number;
  expiredQty: number; nearExpiryQty: number; availableQty: number; lotCount: number; belowMin: boolean; nearestExpiryDate: null; nearestDaysLeft: null;
};
const row = (index: number, prefix = "KK", extra: Partial<StockRow> = {}): StockRow => ({
  skuId: 1000 + index, code: `${prefix}${String(index).padStart(3, "0")}`, name: `Nguyên liệu ${prefix}${index}`, category: null, baseUnit: "g", active: true,
  trackExpiry: false, minStock: 0, quantity: 100, expiredQty: 0, nearExpiryQty: 0, availableQty: 100, lotCount: 1, belowMin: false, nearestExpiryDate: null,
  nearestDaysLeft: null, ...extra,
});
const selected = (index: number, extra: Partial<SelectedSku> = {}): SelectedSku => ({ skuId: 1000 + index, code: `KK${String(index).padStart(3, "0")}`, name: `Nguyên liệu KK${index}`, active: true, lotCount: 1, ...extra });

type Call = { path: string; method: string; body: string | undefined };
let calls: Call[] = [];
let stock: StockRow[] = [];
let documents: { id: number; createdAt: string }[] = [];
type Reply = () => Response | Promise<Response>;
let postReplies: Reply[] = [];
/** Chặn một trang của danh sách tồn kho cho tới khi test cho qua, hoặc đổi dữ liệu ngay trước khi trả. */
let beforeStockPage: ((page: number) => Promise<void> | void) | null = null;

const next = (replies: Reply[]) => (replies.length > 1 ? replies.shift()! : replies[0]!)();
const created = (id = 77) => (): Response => Response.json({ id, status: "DRAFT" }, { status: 201 });
const problem = (status: number, code: string, detail: string, extra: Record<string, unknown> = {}) => (): Response =>
  Response.json({ status, code, title: code, detail, ...extra }, { status, headers: { "Content-Type": "application/problem+json" } });
const rawProblem = (status: number, text: string) => (): Response => new Response(text, { status, headers: { "Content-Type": "application/problem+json" } });
const lost = (): Response => {
  throw new TypeError("Failed to fetch");
};

function stubBackend() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input, "http://localhost");
      const method = init?.method ?? "GET";
      calls.push({ path: input, method, body: init?.body as string | undefined });
      if (url.pathname === "/api/inventory/stock") {
        const q = (url.searchParams.get("q") ?? "").toLowerCase();
        const size = Number(url.searchParams.get("size") ?? 20);
        const page = Number(url.searchParams.get("page") ?? 0);
        if (beforeStockPage && size === 100) await beforeStockPage(page);
        const all = stock.filter((item) => q === "" || item.code.toLowerCase().includes(q) || item.name.toLowerCase().includes(q));
        return Response.json({ items: all.slice(page * size, page * size + size), page, size, totalItems: all.length, totalPages: Math.max(1, Math.ceil(all.length / size)) });
      }
      if (url.pathname === "/api/documents") {
        return Response.json({
          items: documents.map((doc) => ({ id: doc.id, type: "STOCKTAKE", status: "DRAFT", locationCode: "MAIN", occurredAt: doc.createdAt, createdAt: doc.createdAt, createdBy: { id: 1, fullName: "U" }, postedAt: null, reason: "x", lineCount: 0 })),
          page: 0, size: 5, totalItems: documents.length, totalPages: 1,
        });
      }
      if (url.pathname === "/api/stocktakes" && method === "POST") return next(postReplies);
      return Response.json({ code: "NOT_FOUND", detail: "Không tìm thấy." }, { status: 404 });
    }),
  );
}

let client: QueryClient;
const tree = () => (
  <QueryClientProvider client={client}>
    <StocktakeCreatePage />
  </QueryClientProvider>
);
const draw = () => render(tree());

const seed = (data: StocktakeData, intent = newIntent()) => saveDraft(session.id, "stocktake", data, intent);
const posts = () => calls.filter((call) => call.method === "POST");
const sentBody = (index = 0) => JSON.parse(posts()[index]!.body!) as { requestId: string; reason: string; skuIds: number[] };
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const rowsOf = () => within(screen.getByRole("table", { name: "SKU đã chọn" })).getAllByRole("row").slice(1);
const bulk = () => screen.getByRole("button", { name: /Thêm mọi kết quả đang lọc/ });

beforeEach(() => {
  calls = [];
  stock = [];
  documents = [];
  postReplies = [created()];
  beforeStockPage = null;
  session.id = 1;
  session.role = "MANAGER";
  sessionStorage.clear();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  stubBackend();
});
afterEach(() => {
  vi.unstubAllGlobals();
  nav.push.mockReset();
  nav.replace.mockReset();
});

describe("quyền", () => {
  it("STAFF thấy chặn quyền, không gửi request nào; OWNER và MANAGER vào được", async () => {
    session.role = "STAFF";
    const view = draw();
    expect(screen.getByRole("heading", { name: "Không có quyền truy cập" })).toBeTruthy();
    expect(calls).toHaveLength(0);
    view.unmount();
    for (const role of ["OWNER", "MANAGER"] as const) {
      session.role = role;
      const again = draw();
      expect(screen.getByRole("heading", { name: "Tạo đợt kiểm kê" })).toBeTruthy();
      again.unmount();
    }
  });
});

describe("bộ chọn: thêm từng SKU", () => {
  it("gõ, mũi tên, Enter để thêm; không thêm trùng; Bỏ để xóa; hiện nhãn ngừng hoạt động, số lô và KHÔNG hiện số tồn", async () => {
    stock = [row(1), row(2, "KK", { active: false, lotCount: 3, quantity: 987654 }), row(3)];
    draw();
    const user = userEvent.setup();
    const input = screen.getByRole("combobox");
    await user.type(input, "KK00");
    const options = await screen.findAllByRole("option");
    expect(options).toHaveLength(3);
    expect(options[1]!.textContent).toContain("ngừng hoạt động");
    expect(options[1]!.textContent).toContain("3 lô");
    expect(document.body.textContent).not.toContain("987654");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(rowsOf()).toHaveLength(1);
    expect(rowsOf()[0]!.textContent).toContain("KK002");
    expect(rowsOf()[0]!.textContent).toContain("Ngừng hoạt động");
    await user.type(input, "KK002");
    await screen.findAllByRole("option");
    await user.keyboard("{Enter}");
    expect(rowsOf()).toHaveLength(1);
    expect(screen.getByText("KK002 đã có trong danh sách.")).toBeTruthy();
    await user.click(within(rowsOf()[0]!).getByRole("button", { name: "Bỏ KK002" }));
    expect(screen.queryByRole("table", { name: "SKU đã chọn" })).toBeNull();
  });

  it("tổng lô còn tồn là tổng nguyên văn lotCount; vượt 2000 chỉ cảnh báo, vẫn gửi được", async () => {
    seed({ reason: "Kiểm kê kho lớn", skus: [selected(1, { lotCount: 1000 }), selected(2, { lotCount: 1000 }), selected(3, { lotCount: 5 })] });
    draw();
    expect(screen.getByText("2005")).toBeTruthy();
    expect(screen.getByText(/có thể vượt giới hạn 2000 dòng/)).toBeTruthy();
    await userEvent.setup().click(button("Tạo đợt kiểm kê"));
    await waitFor(() => expect(posts()).toHaveLength(1));
  });
});

describe("C6: Thêm mọi kết quả đang lọc, đọc nhiều trang (size=100)", () => {
  async function bulkReady(q: string, total: number) {
    draw();
    const user = userEvent.setup();
    await user.type(screen.getByRole("combobox"), q);
    await waitFor(() => expect(bulk().textContent).toContain(`(${total})`));
    await waitFor(() => expect((bulk() as HTMLButtonElement).disabled).toBe(false));
    return user;
  }

  it("101 SKU: đọc đủ hai trang, đúng 101 SKU không trùng, không thiếu SKU nào của trang 2", async () => {
    stock = [...Array.from({ length: 101 }, (_, i) => row(i + 1)), row(500, "ZZ")];
    const user = await bulkReady("KK", 101);
    await user.click(bulk());
    expect(await screen.findByText("Đã thêm 101 SKU.")).toBeTruthy();
    const pages = calls.filter((call) => call.path.includes("size=100")).map((call) => new URL(call.path, "http://x").searchParams.get("page"));
    expect(pages).toEqual(["0", "1"]);
    expect(rowsOf()).toHaveLength(101);
    const codes = rowsOf().map((tr) => within(tr).getAllByRole("cell")[0]!.textContent);
    expect(new Set(codes).size).toBe(101);
    expect(codes).toContain("KK101");
    expect(codes).not.toContain("ZZ500");
    expect(screen.getByText("101/200")).toBeTruthy();
  });

  it("100, 200 SKU: đúng ranh giới trang và giới hạn; 200 thêm được", async () => {
    stock = Array.from({ length: 200 }, (_, i) => row(i + 1));
    const user = await bulkReady("KK", 200);
    await user.click(bulk());
    expect(await screen.findByText("Đã thêm 200 SKU.")).toBeTruthy();
    expect(rowsOf()).toHaveLength(200);
    expect(screen.getByText("200/200")).toBeTruthy();
  });

  it("201 SKU khớp: nút bị khóa, không đọc trang size=100 nào, không thêm gì", async () => {
    stock = Array.from({ length: 201 }, (_, i) => row(i + 1));
    draw();
    await userEvent.setup().type(screen.getByRole("combobox"), "KK");
    await waitFor(() => expect(bulk().textContent).toContain("(201)"));
    expect((bulk() as HTMLButtonElement).disabled).toBe(true);
    expect(calls.some((call) => call.path.includes("size=100"))).toBe(false);
    expect(screen.queryByRole("table", { name: "SKU đã chọn" })).toBeNull();
  });

  it("SKU đã chọn từ trước không bị thêm trùng; chỉ thêm phần còn thiếu", async () => {
    stock = Array.from({ length: 101 }, (_, i) => row(i + 1));
    seed({ reason: "", skus: [selected(1), selected(2), selected(101)] });
    const user = await bulkReady("KK", 101);
    await user.click(bulk());
    expect(await screen.findByText("Đã thêm 98 SKU.")).toBeTruthy();
    const codes = rowsOf().map((tr) => within(tr).getAllByRole("cell")[0]!.textContent);
    expect(codes).toHaveLength(101);
    expect(new Set(codes).size).toBe(101);
  });

  it("tổng sau khi thêm vượt 200: không thêm gì, giữ nguyên danh sách cũ", async () => {
    stock = [...Array.from({ length: 200 }, (_, i) => row(i + 1)), ...Array.from({ length: 5 }, (_, i) => row(900 + i, "ZZ"))];
    seed({ reason: "", skus: Array.from({ length: 5 }, (_, i) => selected(900 + i, { code: `ZZ${900 + i}` })) });
    const user = await bulkReady("KK", 200);
    await user.click(bulk());
    expect(await screen.findByText(/sẽ vượt 200 SKU mỗi đợt. Chưa thêm SKU nào/)).toBeTruthy();
    expect(rowsOf()).toHaveLength(5);
    expect(screen.getByText("5/200")).toBeTruthy();
  });

  it("đủ 200 SKU thì thêm thêm từng SKU bị từ chối, vẫn 200", async () => {
    stock = [...Array.from({ length: 200 }, (_, i) => row(i + 1)), row(900, "ZZ")];
    const user = await bulkReady("KK", 200);
    await user.click(bulk());
    await screen.findByText("Đã thêm 200 SKU.");
    await user.clear(screen.getByRole("combobox"));
    await user.type(screen.getByRole("combobox"), "ZZ9");
    await screen.findAllByRole("option");
    await user.keyboard("{Enter}");
    expect(screen.getByText(/Đã đủ 200 SKU/)).toBeTruthy();
    expect(rowsOf()).toHaveLength(MAX_SKUS);
  });

  it("bộ lọc đổi giữa lúc tải trang 2: bỏ cả lượt, không thêm SKU nào của bộ lọc cũ", async () => {
    stock = Array.from({ length: 101 }, (_, i) => row(i + 1));
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    beforeStockPage = async (page) => {
      if (page === 1) await gate;
    };
    const user = await bulkReady("KK", 101);
    await user.click(bulk());
    await waitFor(() => expect(calls.filter((call) => call.path.includes("size=100")).length).toBe(2));
    await user.type(screen.getByRole("combobox"), "0");
    await act(async () => release());
    expect(await screen.findByText("Bộ lọc đã đổi trong lúc tải: chưa thêm SKU nào.")).toBeTruthy();
    expect(screen.queryByRole("table", { name: "SKU đã chọn" })).toBeNull();
    expect(screen.queryByText("Đã thêm 101 SKU.")).toBeNull();
  });

  it("dữ liệu đổi giữa hai lần đọc trang (có SKU mới xuất hiện): bỏ cả lượt, không thêm một phần", async () => {
    stock = Array.from({ length: 101 }, (_, i) => row(i + 1));
    beforeStockPage = (page) => {
      if (page === 1) stock.push(row(777));
    };
    const user = await bulkReady("KK", 101);
    await user.click(bulk());
    expect(await screen.findByText(/Dữ liệu đổi trong lúc tải nhiều trang. Chưa thêm SKU nào/)).toBeTruthy();
    expect(screen.queryByRole("table", { name: "SKU đã chọn" })).toBeNull();
  });

  it("thêm tay một SKU trong lúc đang tải nhiều trang: kết quả tải không ghi đè, không mất SKU vừa thêm, không trùng", async () => {
    stock = Array.from({ length: 101 }, (_, i) => row(i + 1));
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    beforeStockPage = async (page) => {
      if (page === 1) await gate;
    };
    const user = await bulkReady("KK", 101);
    await user.click(bulk());
    await waitFor(() => expect(calls.filter((call) => call.path.includes("size=100")).length).toBe(2));
    // Thêm tay đổi bộ lọc (ô gõ được xóa), nên lượt tải nhiều trang bị bỏ; SKU thêm tay phải còn nguyên.
    await user.keyboard("{Enter}");
    await act(async () => release());
    expect(await screen.findByText("Bộ lọc đã đổi trong lúc tải: chưa thêm SKU nào.")).toBeTruthy();
    // Chỉ còn đúng SKU vừa thêm tay: lượt tải nhiều trang bị bỏ, không ghi đè và không thêm 101 SKU.
    expect(rowsOf().map((tr) => within(tr).getAllByRole("cell")[0]!.textContent)).toEqual(["KK001"]);
  });

  it("ID SKU vượt số nguyên an toàn từ Backend: không thêm vào danh sách, không làm tròn", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(`{"items":[{"skuId":9007199254740993,"code":"BIG","name":"x","active":true,"lotCount":1}],"page":0,"size":10,"totalItems":1,"totalPages":1}`, { headers: { "Content-Type": "application/json" } })),
    );
    draw();
    await userEvent.setup().type(screen.getByRole("combobox"), "BIG");
    expect(await screen.findByText("Không tải được danh sách SKU")).toBeTruthy();
    expect(screen.queryByRole("option", { name: /BIG/ })).toBeNull();
    expect(screen.queryByRole("table", { name: "SKU đã chọn" })).toBeNull();
  });
});

describe("gửi", () => {
  it("thân đúng khóa và thứ tự chọn, lý do được cắt khoảng trắng, một request dù bấm đúp, thành công thì xóa nháp và mở phiếu", async () => {
    seed({ reason: "  Kiểm kê cuối tuần  ", skus: [selected(2), selected(1)] });
    draw();
    await userEvent.setup().dblClick(button("Tạo đợt kiểm kê"));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/documents/77"));
    expect(posts()).toHaveLength(1);
    expect(posts()[0]!.body).toMatch(/^\{"requestId":"[0-9a-f-]{36}","reason":"Kiểm kê cuối tuần","skuIds":\[1002,1001\]\}$/);
    expect(loadDraft(session.id, "stocktake")).toBeNull();
  });

  it("phản hồi 200 replay: nói rõ máy chủ đã nhận lần trước, không tạo thêm", async () => {
    postReplies = [() => Response.json({ id: 77, status: "DRAFT" }, { status: 200, headers: { "Idempotent-Replayed": "true" } })];
    seed({ reason: "Kiểm kê cuối tuần", skus: [selected(1)] });
    draw();
    await userEvent.setup().click(button("Tạo đợt kiểm kê"));
    expect(await screen.findByText(/Máy chủ đã nhận lần gửi trước: đây là đợt kiểm kê #77/)).toBeTruthy();
    expect(nav.push).toHaveBeenCalledWith("/documents/77");
  });

  it("ID đợt dài hơn 15 chữ số: không mở trang chi tiết, đưa về danh sách", async () => {
    postReplies = [() => new Response(`{"id":1234567890123456,"status":"DRAFT"}`, { status: 201, headers: { "Content-Type": "application/json" } })];
    seed({ reason: "Kiểm kê cuối tuần", skus: [selected(1)] });
    draw();
    await userEvent.setup().click(button("Tạo đợt kiểm kê"));
    expect(await screen.findByText(/dài hơn 15 chữ số/)).toBeTruthy();
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("thiếu SKU hoặc lý do ngắn: báo lỗi tại chỗ, không gửi", async () => {
    draw();
    const user = userEvent.setup();
    await user.click(button("Tạo đợt kiểm kê"));
    expect(screen.getByText("Bắt buộc nhập lý do")).toBeTruthy();
    expect(screen.getByText("Chọn ít nhất một SKU")).toBeTruthy();
    await user.type(screen.getByLabelText("Lý do kiểm kê"), "ab");
    expect(screen.getByText("Lý do tối thiểu 3 ký tự")).toBeTruthy();
    expect(posts()).toHaveLength(0);
  });

  it("lý do 201 ký tự bị chặn; 200 ký tự được gửi", async () => {
    seed({ reason: "a".repeat(201), skus: [selected(1)] });
    draw();
    const user = userEvent.setup();
    await user.click(button("Tạo đợt kiểm kê"));
    expect(screen.getByText("Lý do tối đa 200 ký tự")).toBeTruthy();
    expect(posts()).toHaveLength(0);
    const field = screen.getByLabelText("Lý do kiểm kê");
    await user.clear(field);
    await user.click(field);
    await user.paste("b".repeat(200));
    await user.click(button("Tạo đợt kiểm kê"));
    await waitFor(() => expect(posts()).toHaveLength(1));
  });

  it("ID SKU ở ngưỡng an toàn tối đa được gửi đúng từng chữ số", async () => {
    seed({ reason: "Kiểm kê cuối tuần", skus: [selected(1, { skuId: 9007199254740991 })] });
    draw();
    await userEvent.setup().click(button("Tạo đợt kiểm kê"));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]!.body).toContain('"skuIds":[9007199254740991]');
  });
});

describe("lỗi Backend", () => {
  async function submitTwo() {
    seed({ reason: "Kiểm kê cuối tuần", skus: [selected(1), selected(2)] });
    draw();
    const user = userEvent.setup();
    await user.click(button("Tạo đợt kiểm kê"));
    return user;
  }

  it("STOCKTAKE_SKU_BUSY: đánh dấu SKU, liên kết đợt đang giữ, nút Bỏ các SKU bận; gửi lại sau khi bỏ là requestId mới và không còn SKU bận", async () => {
    postReplies = [problem(409, "STOCKTAKE_SKU_BUSY", "SKU đang nằm trong đợt kiểm kê mở khác", { skuIds: [1002], stocktakeIds: [55] }), created(78)];
    const user = await submitTwo();
    const alert = await screen.findByText("SKU đang nằm trong đợt kiểm kê mở khác");
    expect(alert).toBeTruthy();
    expect(screen.getByRole("link", { name: "#55" }).getAttribute("href")).toBe("/documents/55");
    expect(rowsOf()[1]!.textContent).toContain("Đang nằm trong đợt kiểm kê khác");
    expect(rowsOf()[0]!.textContent).not.toContain("Đang nằm trong đợt kiểm kê khác");
    expect(nav.push).not.toHaveBeenCalled();
    await user.click(button("Bỏ các SKU bận khỏi danh sách"));
    expect(rowsOf()).toHaveLength(1);
    expect(screen.queryByText("SKU đang nằm trong đợt kiểm kê mở khác")).toBeNull();
    await user.click(button("Tạo đợt kiểm kê"));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/documents/78"));
    expect(sentBody(1).skuIds).toEqual([1001]);
    expect(sentBody(1).requestId).not.toBe(sentBody(0).requestId);
  });

  it("STOCKTAKE_SKU_BUSY không nêu SKU nào (phản hồi lạ): vẫn hiện lỗi nguyên văn, không đánh dấu bậy", async () => {
    postReplies = [problem(409, "STOCKTAKE_SKU_BUSY", "SKU đang nằm trong đợt kiểm kê mở khác")];
    await submitTwo();
    expect(await screen.findByText("SKU đang nằm trong đợt kiểm kê mở khác")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Bỏ các SKU bận/ })).toBeNull();
  });

  it("EMPTY_SCOPE: SKU hết tồn giữa lúc chọn và gửi được đánh dấu, nút Bỏ các SKU hết tồn hoạt động", async () => {
    postReplies = [problem(422, "EMPTY_SCOPE", "Có SKU không còn lô tồn", { skuIds: [1001] })];
    const user = await submitTwo();
    expect(await screen.findByText("Có SKU không còn lô tồn")).toBeTruthy();
    expect(rowsOf()[0]!.textContent).toContain("Không còn lô tồn");
    await user.click(button("Bỏ các SKU hết tồn khỏi danh sách"));
    expect(rowsOf()).toHaveLength(1);
    expect(rowsOf()[0]!.textContent).toContain("KK002");
  });

  it("422 theo trường: skuIds[i] vào đúng SKU (theo thân đã gửi), reason vào ô lý do, skuIds vào khối phạm vi (quá 2000 dòng)", async () => {
    postReplies = [
      problem(422, "VALIDATION_FAILED", "Dữ liệu không hợp lệ", {
        errors: [
          { field: "skuIds[1]", message: "SKU 1002 không tồn tại" },
          { field: "reason", message: "lý do quá ngắn" },
          { field: "skuIds", message: "phạm vi có 2001 dòng (lô còn tồn), tối đa 2000; chia thành nhiều đợt" },
        ],
      }),
    ];
    await submitTwo();
    expect(await screen.findByText("SKU 1002 không tồn tại")).toBeTruthy();
    expect(rowsOf()[1]!.textContent).toContain("SKU 1002 không tồn tại");
    expect(rowsOf()[0]!.textContent).not.toContain("không tồn tại");
    expect(screen.getByText("lý do quá ngắn")).toBeTruthy();
    expect(screen.getByText(/phạm vi có 2001 dòng/)).toBeTruthy();
  });

  it("số 64 bit trong lỗi (stocktakeIds vượt ngưỡng an toàn) không bị làm tròn: hiện lỗi mã định danh, không có liên kết sai", async () => {
    postReplies = [rawProblem(409, `{"status":409,"code":"STOCKTAKE_SKU_BUSY","detail":"SKU bận","skuIds":[1002],"stocktakeIds":[9007199254740993]}`)];
    await submitTwo();
    expect(await screen.findByText(/mã định danh 9007199254740993/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: /9007199254740992|9007199254740994/ })).toBeNull();
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("403: đọc lại vai trò (me), giữ nguyên nháp danh sách SKU và lý do, không xóa gì", async () => {
    postReplies = [problem(403, "PERMISSION_DENIED", "Không đủ quyền")];
    const invalidate = vi.spyOn(client, "invalidateQueries");
    await submitTwo();
    expect(await screen.findByText("Không đủ quyền")).toBeTruthy();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["me"] });
    expect(loadDraft<StocktakeData>(session.id, "stocktake")!.data.skus).toHaveLength(2);
    expect(loadDraft<StocktakeData>(session.id, "stocktake")!.data.reason).toBe("Kiểm kê cuối tuần");
  });
});

describe("chưa rõ kết quả (C10, C11)", () => {
  async function unknown() {
    postReplies = [lost, created(79)];
    seed({ reason: "Kiểm kê cuối tuần", skus: [selected(1), selected(2)] });
    const view = draw();
    const user = userEvent.setup();
    await user.click(button("Tạo đợt kiểm kê"));
    await screen.findByText("Chưa biết thao tác đã được thực hiện hay chưa");
    return { user, view };
  }

  it("mất mạng: khóa form, lưu mã yêu cầu và thân đã gửi; Kiểm tra trung tính, không khẳng định do bạn tạo; Gửi lại đúng thân và requestId cũ", async () => {
    documents = [{ id: 60, createdAt: "2026-12-19T00:00:00Z" }];
    const { user } = await unknown();
    expect(screen.queryByLabelText("Lý do kiểm kê")).toBeNull();
    expect(screen.queryByRole("table", { name: "SKU đã chọn" })).toBeNull();
    const stored = loadDraft<StocktakeData>(session.id, "stocktake")!;
    expect(stored.intent.unresolved).toBe(true);
    expect(stored.sent!.body).toBe(posts()[0]!.body);
    expect(screen.queryByRole("button", { name: "Gửi lại đúng nội dung cũ" })).toBeNull(); // phải Kiểm tra trước
    await user.click(button("Kiểm tra"));
    const status = await screen.findByRole("status");
    expect(status.textContent).toContain("#60");
    expect(status.textContent).toContain("Chưa có bằng chứng đợt nào là kết quả của lần gửi");
    expect(status.textContent).not.toMatch(/do bạn|bạn đã tạo/i);
    expect(calls.some((call) => call.path.startsWith("/api/documents?") && call.path.includes("type=STOCKTAKE") && call.path.includes("status=DRAFT") && call.path.includes("createdBy=1"))).toBe(true);
    await user.click(button("Gửi lại đúng nội dung cũ"));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/documents/79"));
    expect(posts()).toHaveLength(2);
    expect(posts()[1]!.body).toBe(posts()[0]!.body);
    expect(loadDraft(session.id, "stocktake")).toBeNull();
  });

  it("Kiểm tra khi chưa thấy đợt nào: nói chưa có bằng chứng, vẫn cho gửi lại an toàn", async () => {
    const { user } = await unknown();
    await user.click(button("Kiểm tra"));
    const status = await screen.findByRole("status");
    expect(status.textContent).toContain("Chưa thấy đợt kiểm kê nào");
    expect(status.textContent).toContain("Chưa có bằng chứng máy chủ đã nhận");
    expect(screen.getByRole("button", { name: "Gửi lại đúng nội dung cũ" })).toBeTruthy();
  });

  it("tải lại trang: giữ nguyên requestId, thân đã gửi, danh sách SKU và lý do; vẫn ở trạng thái chưa rõ, chưa tự gửi gì", async () => {
    const { view } = await unknown();
    const before = loadDraft<StocktakeData>(session.id, "stocktake")!;
    view.unmount();
    calls = [];
    draw();
    expect(await screen.findByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeTruthy();
    expect(screen.getByText(before.intent.requestId)).toBeTruthy();
    expect(screen.getByText(/2 SKU: KK001, KK002/)).toBeTruthy();
    expect(screen.getByText("Lý do: Kiểm kê cuối tuần")).toBeTruthy();
    expect(posts()).toHaveLength(0);
    const after = loadDraft<StocktakeData>(session.id, "stocktake")!;
    expect(after.intent).toEqual(before.intent);
    expect(after.sent).toEqual(before.sent);
    const user = userEvent.setup();
    await user.click(button("Kiểm tra"));
    await user.click(await screen.findByRole("button", { name: "Gửi lại đúng nội dung cũ" }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]!.body).toBe(before.sent!.body);
    expect(sentBody().requestId).toBe(before.intent.requestId);
  });

  it("hạ quyền xuống STAFF khi đang chưa rõ: chặn quyền, không gửi lại được, KHÔNG xóa thông tin đối soát; khôi phục quyền thì đối soát còn nguyên", async () => {
    const { view } = await unknown();
    const before = loadDraft<StocktakeData>(session.id, "stocktake")!;
    calls = [];
    session.role = "STAFF";
    view.rerender(tree());
    expect(screen.getByRole("heading", { name: "Không có quyền truy cập" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Gửi lại/ })).toBeNull();
    expect(calls).toHaveLength(0);
    expect(loadDraft(session.id, "stocktake")).toEqual(before);
    session.role = "OWNER";
    view.rerender(tree());
    expect(await screen.findByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeTruthy();
    expect(screen.getByText(before.intent.requestId)).toBeTruthy();
    expect(loadDraft(session.id, "stocktake")).toEqual(before);
  });

  it("Backend từ chối gửi lại bằng 403 (quyền đã đổi): vẫn chưa rõ, requestId và thân giữ nguyên, nháp không bị xóa", async () => {
    const { user } = await unknown();
    const before = loadDraft<StocktakeData>(session.id, "stocktake")!;
    postReplies = [problem(403, "PERMISSION_DENIED", "Không đủ quyền")];
    const invalidate = vi.spyOn(client, "invalidateQueries");
    await user.click(button("Kiểm tra"));
    await user.click(await screen.findByRole("button", { name: "Gửi lại đúng nội dung cũ" }));
    expect(await screen.findByText("Không đủ quyền")).toBeTruthy();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["me"] });
    const after = loadDraft<StocktakeData>(session.id, "stocktake")!;
    expect(after.intent.requestId).toBe(before.intent.requestId);
    expect(after.intent.unresolved).toBe(true);
    expect(after.sent!.body).toBe(before.sent!.body);
  });

  it("5xx cũng là chưa rõ; 200 replay sau khi gửi lại nói rõ máy chủ đã nhận lần trước", async () => {
    postReplies = [problem(503, "UNAVAILABLE", "Máy chủ bận"), () => Response.json({ id: 80, status: "DRAFT" }, { status: 200, headers: { "Idempotent-Replayed": "true" } })];
    seed({ reason: "Kiểm kê cuối tuần", skus: [selected(1)] });
    draw();
    const user = userEvent.setup();
    await user.click(button("Tạo đợt kiểm kê"));
    await screen.findByText("Chưa biết thao tác đã được thực hiện hay chưa");
    await user.click(button("Kiểm tra"));
    await user.click(await screen.findByRole("button", { name: "Gửi lại đúng nội dung cũ" }));
    expect(await screen.findByText(/Máy chủ đã nhận lần gửi trước: đây là đợt kiểm kê #80/)).toBeTruthy();
    expect(posts()[1]!.body).toBe(posts()[0]!.body);
  });

  it("bỏ yêu cầu cũ cần tích xác nhận; sau đó là requestId mới và danh sách SKU còn nguyên", async () => {
    const { user } = await unknown();
    const old = loadDraft<StocktakeData>(session.id, "stocktake")!.intent.requestId;
    const discard = button("Bỏ yêu cầu cũ, tạo yêu cầu mới");
    expect((discard as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole("checkbox"));
    await user.click(discard);
    expect(await screen.findByLabelText("Lý do kiểm kê")).toBeTruthy();
    const fresh = loadDraft<StocktakeData>(session.id, "stocktake")!;
    expect(fresh.intent.requestId).not.toBe(old);
    expect(fresh.data.skus).toHaveLength(2);
  });
});
