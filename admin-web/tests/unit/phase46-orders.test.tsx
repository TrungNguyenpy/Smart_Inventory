import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CloseOrderDialog, CreateOrderDialog, RescheduleOrderDialog } from "@/components/expected-orders/order-dialogs";
import { OrderList } from "@/components/expected-orders/order-list";
import type { Role } from "@/lib/auth";
import type { ExpectedOrder } from "@/lib/expected-orders";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), query: "" }));
const session = vi.hoisted(() => ({ role: "OWNER" as Role }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/expected-orders",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ user: { id: 7, username: "u", fullName: "U", role: session.role }, logout: vi.fn() }),
}));

const sku = {
  id: 5, code: "SUA-01", name: "Sữa tươi", category: null, baseUnit: "ml", trackExpiry: false, minStock: 0, supplierId: null, leadTimeDays: null,
  reviewDays: 7, safetyDays: 2, expiryWarnDays: 7, shelfLifeDays: null, manualDailyUsage: null, orderPackQty: null, moqQty: null, active: true,
  createdAt: "2026-12-01T00:00:00+07:00", units: [{ id: 1, code: "ml", factor: 1 }, { id: 2, code: "thùng", factor: 12000 }],
};
const order = (over: Partial<ExpectedOrder> = {}): ExpectedOrder => ({
  id: 9, sku: { id: 5, code: "SUA-01", name: "Sữa tươi", baseUnit: "ml", active: true }, orderedQty: 24000, receivedQty: 0, remainingQty: 24000,
  expectedDate: "2099-01-05", status: "OPEN", overdue: false, createdBy: { id: 1, fullName: "Chủ kho" }, createdAt: "2026-12-19T10:00:00+07:00", ...over,
});
const page = <T,>(items: T[]) => ({ items, page: 0, size: 20, totalItems: items.length, totalPages: items.length ? 1 : 0 });
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

type Call = { method: string; path: string; body: string };
let calls: Call[];
let handler: (call: Call) => Response | Promise<Response>;

beforeEach(() => {
  calls = [];
  nav.query = "";
  session.role = "OWNER";
  handler = (call) => {
    if (call.path === "/api/skus/5") return json(sku);
    if (call.path.startsWith("/api/expected-orders") && call.method === "GET") return json(page([order()]));
    return json(order(), call.method === "POST" && call.path === "/api/expected-orders" ? 201 : 200);
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const call = { method: init?.method ?? "GET", path: input, body: String(init?.body ?? "") };
      calls.push(call);
      return handler(call);
    }),
  );
});
afterEach(() => {
  nav.push.mockReset();
  nav.replace.mockReset();
  vi.unstubAllGlobals();
});

const show = (node: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>);
const writes = () => calls.filter((call) => call.method === "POST");
const idOfBody = (body: string) => (JSON.parse(body) as { requestId: string }).requestId;

describe("danh sách đơn đã đặt", () => {
  it("hiện số lượng, trạng thái và nhãn quá hạn; OWNER có nút ghi, dời ngày, đóng", async () => {
    handler = () => json(page([order({ overdue: true, remainingQty: "123456789012345678" }), order({ id: 10, status: "CLOSED", overdue: false })]));
    show(<OrderList />);
    const table = await screen.findByRole("table", { name: "Danh sách đơn đã đặt" });
    expect(await within(table).findByText("Quá hạn")).toBeTruthy();
    expect(within(table).getByText("123.456.789.012.345.678")).toBeTruthy();
    expect(within(table).getByText("Đã đóng")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ghi nhận đặt hàng" })).toBeTruthy();
    expect(within(table).getAllByRole("button", { name: /Dời ngày đơn/ })).toHaveLength(1);
    expect(within(table).getAllByRole("button", { name: /Đóng đơn #/ })).toHaveLength(1);
  });

  it("STAFF chỉ xem: không có nút ghi nào", async () => {
    session.role = "STAFF";
    show(<OrderList />);
    await screen.findByText("Chủ kho");
    expect(screen.queryByRole("button", { name: "Ghi nhận đặt hàng" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Dời ngày đơn/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Đóng đơn #/ })).toBeNull();
  });

  it("bộ lọc trên URL đi thẳng vào truy vấn; giá trị lạ không gọi API", async () => {
    nav.query = "status=OPEN&overdue=true&skuId=5";
    show(<OrderList />);
    await screen.findByRole("table", { name: "Danh sách đơn đã đặt" });
    expect(calls.find((call) => call.path.startsWith("/api/expected-orders"))!.path).toBe("/api/expected-orders?status=OPEN&overdue=true&skuId=5&page=0");
  });

  it("trạng thái lạ trên URL: thông báo, không gọi API đơn", async () => {
    nav.query = "status=XYZ";
    show(<OrderList />);
    await screen.findByText("Trạng thái không hợp lệ");
    expect(calls.filter((call) => call.path.startsWith("/api/expected-orders"))).toHaveLength(0);
  });

  it("lỗi Backend hiện trạng thái lỗi, không hiện danh sách rỗng", async () => {
    handler = () => json({ code: "INTERNAL_ERROR", detail: "Lỗi máy chủ." }, 500);
    show(<OrderList />);
    await screen.findByText(/Lỗi máy chủ/);
    expect(screen.queryByText("Chưa có đơn đã đặt")).toBeNull();
  });

  it("bấm Dời ngày mở hộp thoại của đúng đơn", async () => {
    show(<OrderList />);
    fireEvent.click(await screen.findByRole("button", { name: "Dời ngày đơn #9" }));
    expect(await screen.findByRole("dialog", { name: "Dời ngày dự kiến" })).toBeTruthy();
  });
});

describe("ghi nhận đặt hàng", () => {
  const onDone = vi.fn();
  const onClose = vi.fn();
  beforeEach(() => {
    onDone.mockReset();
    onClose.mockReset();
  });
  async function fill(qty = "2,5", date = "2099-06-01") {
    show(<CreateOrderDialog initialSku={{ id: 5, label: "SUA-01 — Sữa tươi" }} onClose={onClose} onDone={onDone} />);
    await screen.findByRole("option", { name: /thùng/ });
    fireEvent.change(screen.getByLabelText("Đơn vị"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Số lượng đã đặt"), { target: { value: qty } });
    fireEvent.change(screen.getByLabelText("Ngày dự kiến hàng về"), { target: { value: date } });
  }
  const submit = () => fireEvent.click(screen.getByRole("button", { name: "Ghi nhận" }));

  it("gửi đúng thân (số lượng nguyên văn, requestId UUID) và báo xong", async () => {
    await fill("2,5");
    await act(async () => void submit());
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(writes()).toHaveLength(1);
    expect(writes()[0]!.path).toBe("/api/expected-orders");
    expect(writes()[0]!.body).toContain('"enteredQty":2.5');
    expect(writes()[0]!.body).toContain('"skuId":5,"unitId":2');
    expect(writes()[0]!.body).toContain('"expectedDate":"2099-06-01"');
    expect(idOfBody(writes()[0]!.body)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("bấm đúp chỉ gửi một request", async () => {
    await fill();
    await act(async () => {
      submit();
      submit();
    });
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(writes()).toHaveLength(1);
  });

  it("thiếu đơn vị, số lượng, ngày hoặc ngày đã qua: báo lỗi từng ô, không gửi", async () => {
    await fill("", "2020-01-01");
    await act(async () => void submit());
    expect(screen.getByText("Nhập số lượng")).toBeTruthy();
    expect(screen.getByText("Không được trước hôm nay")).toBeTruthy();
    expect(writes()).toHaveLength(0);
  });

  it("chưa chọn đơn vị: báo lỗi ở ô đơn vị, không gửi", async () => {
    await fill();
    fireEvent.change(screen.getByLabelText("Đơn vị"), { target: { value: "" } });
    await act(async () => void submit());
    expect(screen.getByText("Chọn đơn vị")).toBeTruthy();
    expect(writes()).toHaveLength(0);
  });

  it("422 theo trường vào đúng ô; sửa nội dung rồi gửi lại dùng requestId mới", async () => {
    let first = true;
    handler = (call) => {
      if (call.path === "/api/skus/5") return json(sku);
      if (first) {
        first = false;
        return json({ code: "VALIDATION_FAILED", detail: "Dữ liệu không hợp lệ.", errors: [{ field: "expectedDate", message: "máy chủ: ngày không hợp lệ" }] }, 422);
      }
      return json(order(), 201);
    };
    await fill();
    await act(async () => void submit());
    await screen.findByText("máy chủ: ngày không hợp lệ");
    fireEvent.change(screen.getByLabelText("Ngày dự kiến hàng về"), { target: { value: "2099-07-01" } });
    await act(async () => void submit());
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(writes()).toHaveLength(2);
    expect(idOfBody(writes()[1]!.body)).not.toBe(idOfBody(writes()[0]!.body));
  });

  it("mất mạng: chưa rõ kết quả, phải Kiểm tra rồi mới Gửi lại; gửi lại đúng requestId và đúng thân", async () => {
    let first = true;
    handler = (call) => {
      if (call.path === "/api/skus/5") return json(sku);
      if (call.method === "GET") return json(page([]));
      if (first) {
        first = false;
        throw new TypeError("network down");
      }
      return json(order(), 200, { "Idempotent-Replayed": "true" });
    };
    await fill();
    await act(async () => void submit());
    await screen.findByText("Chưa biết thao tác đã được thực hiện hay chưa");
    expect(screen.queryByRole("button", { name: "Gửi lại" })).toBeNull();
    // Nội dung bị khóa trong lúc chưa rõ; nút Ghi nhận cũng khóa.
    expect(screen.getByRole("button", { name: "Ghi nhận" })).toHaveProperty("disabled", true);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Kiểm tra" })));
    const resend = await screen.findByRole("button", { name: "Gửi lại" });
    await act(async () => void fireEvent.click(resend));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(writes()).toHaveLength(2);
    expect(writes()[1]!.body).toBe(writes()[0]!.body);
  });

  it("kiểm tra thấy đơn của chính mình cùng SKU và ngày: nói rõ chưa chứng minh, vẫn chỉ gửi lại bằng cùng requestId", async () => {
    let first = true;
    handler = (call) => {
      if (call.path === "/api/skus/5") return json(sku);
      if (call.method === "GET") return json(page([order({ id: 31, expectedDate: "2099-06-01", createdBy: { id: 7, fullName: "U" } })]));
      if (first) {
        first = false;
        return json({ code: "INTERNAL_ERROR", detail: "Lỗi máy chủ." }, 500);
      }
      return json(order({ id: 31 }), 200, { "Idempotent-Replayed": "true" });
    };
    await fill();
    await act(async () => void submit());
    await screen.findByText("Chưa biết thao tác đã được thực hiện hay chưa");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Kiểm tra" })));
    expect(await screen.findByText(/#31/)).toBeTruthy();
    expect(screen.getByText(/không thể khẳng định do bạn thực hiện/)).toBeTruthy();
  });

  it("đổi nội dung khi lần gửi trước chưa rõ kết quả: bị chặn, không gửi", async () => {
    handler = (call) => {
      if (call.path === "/api/skus/5") return json(sku);
      throw new TypeError("network down");
    };
    await fill();
    await act(async () => void submit());
    await screen.findByText("Chưa biết thao tác đã được thực hiện hay chưa");
    expect(writes()).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Ghi nhận" })).toHaveProperty("disabled", true);
  });

  it("SKU vô hiệu (422 SKU_INACTIVE) hiện lỗi chung và cho sửa", async () => {
    handler = (call) => (call.path === "/api/skus/5" ? json(sku) : json({ code: "SKU_INACTIVE", detail: "SKU đã bị vô hiệu." }, 422));
    await fill();
    await act(async () => void submit());
    expect(await screen.findByText("SKU đã bị vô hiệu.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ghi nhận" })).toHaveProperty("disabled", false);
  });
});

describe("dời ngày và đóng đơn", () => {
  it("dời ngày: gửi đúng đường dẫn và thân, không có requestId", async () => {
    const onDone = vi.fn();
    show(<RescheduleOrderDialog order={order()} onClose={vi.fn()} onDone={onDone} />);
    fireEvent.change(screen.getByLabelText("Ngày dự kiến mới"), { target: { value: "2099-02-01" } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Dời ngày" })));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(writes()).toHaveLength(1);
    expect(writes()[0]!.path).toBe("/api/expected-orders/9/reschedule");
    expect(writes()[0]!.body).toBe('{"expectedDate":"2099-02-01"}');
  });

  it("dời về ngày đã qua: báo lỗi, không gửi", async () => {
    show(<RescheduleOrderDialog order={order()} onClose={vi.fn()} onDone={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Ngày dự kiến mới"), { target: { value: "2020-01-01" } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Dời ngày" })));
    expect(screen.getByText("Không được trước hôm nay")).toBeTruthy();
    expect(writes()).toHaveLength(0);
  });

  it("đơn quá hạn: chọn lại đúng ngày cũ vẫn gửi được (Backend trả replay)", async () => {
    const onDone = vi.fn();
    show(<RescheduleOrderDialog order={order({ expectedDate: "2020-01-01", overdue: true })} onClose={vi.fn()} onDone={onDone} />);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Dời ngày" })));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(writes()[0]!.body).toBe('{"expectedDate":"2020-01-01"}');
  });

  it("đóng đơn: một request, bấm đúp không gửi hai lần", async () => {
    const onDone = vi.fn();
    show(<CloseOrderDialog order={order()} onClose={vi.fn()} onDone={onDone} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Đóng đơn" }));
      fireEvent.click(screen.getByRole("button", { name: "Đóng đơn" }));
    });
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(writes()).toHaveLength(1);
    expect(writes()[0]!.path).toBe("/api/expected-orders/9/close");
  });

  it("đóng đơn: 409 STATE_CONFLICT hiện lỗi, không báo xong", async () => {
    const onDone = vi.fn();
    handler = () => json({ code: "STATE_CONFLICT", detail: "Đơn không ở trạng thái cho phép." }, 409);
    show(<CloseOrderDialog order={order()} onClose={vi.fn()} onDone={onDone} />);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Đóng đơn" })));
    expect(await screen.findByText("Đơn không ở trạng thái cho phép.")).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("đóng đơn mất mạng: Kiểm tra thấy đơn đã đóng thì không cho gửi lại và không khẳng định do mình", async () => {
    handler = (call) => {
      if (call.method === "GET") return json(order({ status: "CLOSED" }));
      throw new TypeError("network down");
    };
    show(<CloseOrderDialog order={order()} onClose={vi.fn()} onDone={vi.fn()} />);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Đóng đơn" })));
    await screen.findByText("Chưa biết thao tác đã được thực hiện hay chưa");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Kiểm tra" })));
    expect(await screen.findByText(/hiện đã đóng/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Gửi lại" })).toBeNull();
  });
});
