import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReceiptForm } from "@/components/stock-write/receipt-form";
import { WasteForm } from "@/components/stock-write/waste-form";
import type { Role } from "@/lib/auth";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
const session = vi.hoisted(() => ({ role: "OWNER" as Role }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: nav.push }) }));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ user: { id: 7, username: "u", fullName: "U", role: session.role }, logout: vi.fn() }),
}));

const sku = (id: number, code: string, active: boolean) => ({
  id, code, name: "Sữa tươi", category: null, baseUnit: "ml", trackExpiry: true, minStock: 0, supplierId: null,
  leadTimeDays: null, reviewDays: 7, safetyDays: 2, expiryWarnDays: 7, shelfLifeDays: null, manualDailyUsage: null,
  orderPackQty: null, moqQty: null, active, createdAt: "2026-12-01T00:00:00+07:00",
  units: [{ id: 1, code: "ml", factor: 1 }, { id: 2, code: "hộp", factor: 1_000_000 }],
});
const ACTIVE = sku(5, "SUA-01", true);
const INACTIVE = sku(6, "SUA-OFF", false);
const BIG = "123456789012123456";

const lot = (lotId: number, lotCode: string, expiryStatus: string, quantity: string | number, skuId = 5) =>
  `{"lotId":${lotId},"lotCode":"${lotCode}","skuId":${skuId},"skuCode":"SUA-01","skuName":"Sữa","active":true,"baseUnit":"ml","expiryDate":"2027-01-31","daysLeft":40,"expiryStatus":"${expiryStatus}","quantity":${quantity},"unitCost":null}`;
const PAGE0 = [lot(11, "L1", "OK", BIG), lot(13, "L-CU", "EXPIRED", 50)];
const PAGE1 = [lot(99, "L-TRANG-2", "OK", 7)];
const lotsPage = (page: number) => `{"items":[${(page === 0 ? PAGE0 : PAGE1).join(",")}],"page":${page},"size":100,"totalItems":3,"totalPages":2}`;

const line = (lotId: number, lotCode: string) =>
  `{"index":0,"skuId":5,"skuCode":"SUA-01","lotId":${lotId},"lotCode":"${lotCode}","expiryDate":"2027-01-31","unitId":2,"unitCode":"hộp","enteredQty":123456789012.123456,"factor":1000000,"baseQty":${BIG},"baseUnit":"ml","display":"x","fefoOverride":false}`;
const lotsView = `[{"skuId":5,"lotId":11,"lotCode":"L1","expiryDate":"2027-01-31","daysLeft":40,"expired":false,"currentQty":${BIG},"availableAtTime":${BIG},"fefoRank":null}]`;
const okPreview = (lotId = 11, lotCode = "L1") => `{"occurredAt":"2026-12-18T10:00:00+07:00","feasible":true,"lines":[${line(lotId, lotCode)}],"shortages":[],"lots":${lotsView},"note":"x"}`;
const shortPreview = `{"occurredAt":"2026-12-18T10:00:00+07:00","feasible":false,"lines":[],"shortages":[{"code":"INSUFFICIENT_STOCK_AT_TIME","skuId":5,"skuCode":"SUA-01","lotId":11,"lotCode":"L1","requested":${BIG},"availableAtTime":10,"availableNow":${BIG},"baseUnit":"ml"}],"lots":${lotsView},"note":"x"}`;
const json = (body: string, status = 200, headers: Record<string, string> = {}) => new Response(body, { status, headers: { "Content-Type": "application/json", ...headers } });

let wastes: string[];
let previews: string[];
let searches: string[];
let lotCalls: string[];
let previewText: string;
let write: (body: string) => Response | Promise<Response>;

beforeEach(() => {
  sessionStorage.clear();
  session.role = "OWNER";
  nav.push.mockReset();
  wastes = [];
  previews = [];
  searches = [];
  lotCalls = [];
  previewText = okPreview();
  write = () => json('{"id":42}', 201);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      if (path === "/api/wastes/preview") {
        previews.push(String(init!.body));
        return json(previewText);
      }
      if (path === "/api/wastes") {
        wastes.push(String(init!.body));
        return write(String(init!.body));
      }
      if (path.startsWith("/api/inventory/lots")) {
        lotCalls.push(path);
        return json(lotsPage(Number(new URL(path, "http://x").searchParams.get("page") ?? 0)));
      }
      if (path === "/api/skus/5") return json(JSON.stringify(ACTIVE));
      if (path === "/api/skus/6") return json(JSON.stringify(INACTIVE));
      if (path.startsWith("/api/skus?")) {
        searches.push(path);
        return json(JSON.stringify({ items: path.includes("active=true") ? [ACTIVE] : [ACTIVE, INACTIVE], page: 0, size: 10, totalItems: 2, totalPages: 1 }));
      }
      return json(JSON.stringify({ items: [], page: 0, size: 10, totalItems: 0, totalPages: 0 }));
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const mount = (element: React.ReactElement = <WasteForm />) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {element}
    </QueryClientProvider>,
  );
const row = () => within(screen.getByRole("group", { name: "Dòng 1" }));
const type = (label: string, value: string) => fireEvent.change(row().getByLabelText(label), { target: { value } });
const click = async (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const postButton = () => screen.getByRole("button", { name: "Ghi sổ" }) as HTMLButtonElement;
const reason = (value: string) => fireEvent.change(screen.getByLabelText("Lý do hủy"), { target: { value } });

async function fill({ code = "SUA", lot: lotId = "11", qty = "123456789012,123456", why = "Hỏng do mất lạnh" }: { code?: string; lot?: string | null; qty?: string; why?: string | null } = {}) {
  const picker = row().getByRole("combobox", { name: "SKU" });
  fireEvent.change(picker, { target: { value: code } });
  await screen.findByRole("option", { name: new RegExp(code === "SUA" ? "SUA-01" : code) });
  fireEvent.keyDown(picker, { key: "Enter" });
  await row().findByRole("option", { name: /hộp/ });
  await row().findByRole("option", { name: /L1/ });
  type("Đơn vị", "2");
  if (lotId !== null) type("Lô", lotId);
  type("Số lượng", qty);
  if (why !== null) reason(why);
}
async function preview() {
  await click("Xem trước");
  await screen.findByRole("region", { name: "Xem trước" });
}
async function post() {
  await click("Ghi sổ");
  await act(async () => void fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Ghi sổ" })));
}
const KEY = "si:draft:7:waste";
type Stored = { intent: { requestId: string; unresolved: boolean }; sent?: { body: string }; data: { reason: string; occurredAt: string; lines: { lotId: number | null; qty: string }[] } };
const stored = (key = KEY) => JSON.parse(sessionStorage.getItem(key)!) as Stored;

describe("form Hủy hàng", () => {
  it("thân ghi sổ: lô đích danh, lý do đã cắt khoảng trắng, không FEFO/ghi chú/giá/xác nhận; 18 chữ số nguyên văn", async () => {
    mount();
    await fill({ why: "  Hỏng do mất lạnh  " });
    await preview();
    expect(screen.getByRole("table", { name: "Lô hủy" }).textContent).toContain("123.456.789.012.123.456 ml");
    expect(previews[0]).not.toContain("requestId");
    expect(previews[0]).not.toContain("reason");
    expect(previews[0]).toContain('"lotId":11');
    await post();
    expect(wastes).toHaveLength(1);
    expect(wastes[0]).toContain('"lotId":11');
    expect(wastes[0]).toContain('"reason":"Hỏng do mất lạnh"');
    expect(wastes[0]).toContain('"enteredQty":123456789012.123456');
    for (const absent of ["fefoOverrideReason", "note", "confirmLargeQuantity", "unitCost", "occurredAt"]) expect(wastes[0]).not.toContain(absent);
    expect(nav.push).toHaveBeenCalledWith("/documents/42");
  });

  it("danh sách lô đọc hết các trang: lô ở trang 2 vẫn chọn được và được gửi", async () => {
    previewText = okPreview(99, "L-TRANG-2");
    mount();
    await fill({ lot: null, why: "Hết hạn dùng" });
    await row().findByRole("option", { name: /L-TRANG-2/ });
    expect(lotCalls.map((path) => new URL(path, "http://x").searchParams.get("page"))).toEqual(["0", "1"]);
    expect(lotCalls[0]).toContain("size=100");
    expect(lotCalls[0]).toContain("skuId=5");
    type("Lô", "99");
    await preview();
    await post();
    expect(wastes[0]).toContain('"lotId":99');
  });

  it("lô hết hạn chọn được và có nhãn; SKU vô hiệu hiện trong ô chọn", async () => {
    mount();
    await fill({ lot: "13" });
    expect(row().getByRole("option", { name: /L-CU.*\(hết hạn\)/ })).toBeTruthy();
    expect((row().getByLabelText("Lô") as HTMLSelectElement).value).toBe("13");
    const picker = row().getByRole("combobox", { name: "SKU" });
    fireEvent.change(picker, { target: { value: "SUA" } });
    await screen.findByRole("option", { name: /SUA-OFF.*vô hiệu/ });
    expect(searches.some((path) => path.includes("active=true"))).toBe(false);
  });

  it("chưa chọn lô: báo ngay ở dòng, không gửi xem trước", async () => {
    mount();
    await fill({ lot: null });
    await click("Xem trước");
    expect(row().getByText("Chọn lô cần hủy")).toBeTruthy();
    expect(previews).toHaveLength(0);
    expect(postButton().disabled).toBe(true);
  });

  it("thiếu lý do: không ghi được dù đã xem trước; sửa lý do không làm mất bản xem trước", async () => {
    mount();
    await fill({ why: null });
    await preview();
    await click("Ghi sổ");
    expect(screen.getByText("Lý do hủy 3-200 ký tự")).toBeTruthy();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(wastes).toHaveLength(0);
    reason("ab");
    await click("Ghi sổ");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    reason("x".repeat(201));
    await click("Ghi sổ");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    reason("Hỏng");
    expect(screen.getByRole("region", { name: "Xem trước" })).toBeTruthy();
    expect(previews).toHaveLength(1);
    await post();
    expect(wastes[0]).toContain('"reason":"Hỏng"');
  });

  it.each([
    ["số lượng", () => type("Số lượng", "5")],
    ["đơn vị", () => type("Đơn vị", "1")],
    ["lô", () => type("Lô", "13")],
    ["thời điểm nghiệp vụ", () => fireEvent.change(screen.getByLabelText(/Thời điểm nghiệp vụ/), { target: { value: "2026-12-17T09:00" } })],
  ])("sửa %s: bỏ kết quả xem trước cũ, phải xem trước lại", async (_, edit) => {
    mount();
    await fill();
    await preview();
    expect(postButton().disabled).toBe(false);
    act(() => void edit());
    expect(screen.queryByRole("region", { name: "Xem trước" })).toBeNull();
    expect(postButton().disabled).toBe(true);
    await preview();
    expect(postButton().disabled).toBe(false);
  });

  it("đổi SKU: bỏ xem trước, xóa đơn vị và lô đã chọn", async () => {
    mount();
    await fill();
    await preview();
    fireEvent.change(row().getByRole("combobox", { name: "SKU" }), { target: { value: "x" } });
    expect(screen.queryByRole("region", { name: "Xem trước" })).toBeNull();
    expect(postButton().disabled).toBe(true);
    expect(stored().data.lines[0]!.lotId).toBeNull();
  });

  it("thiếu tồn ở bản xem trước: nêu rõ, khóa Ghi sổ, không gửi gì", async () => {
    previewText = shortPreview;
    mount();
    await fill();
    await preview();
    const list = screen.getByRole("list", { name: "Thiếu hàng" });
    expect(list.textContent).toContain("tại thời điểm nghiệp vụ không đủ");
    expect(list.textContent).toContain("lô L1");
    expect(list.textContent).toContain("123.456.789.012.123.456 ml");
    expect(postButton().disabled).toBe(true);
    expect(wastes).toHaveLength(0);
  });

  it("409 sau xem trước: giữ nháp, lý do và requestId; bắt xem trước lại rồi ghi được với cùng requestId", async () => {
    write = () => json(`{"code":"INSUFFICIENT_STOCK","detail":"Không đủ tồn kho","items":[{"code":"INSUFFICIENT_STOCK","skuId":5,"skuCode":"SUA-01","lotId":11,"lotCode":"L1","requested":${BIG},"availableAtTime":7,"availableNow":7,"baseUnit":"ml"}]}`, 409);
    mount();
    await fill();
    await preview();
    const before = stored().intent.requestId;
    await post();
    expect(screen.getByRole("alert").textContent).toContain("Không đủ tồn kho");
    expect(screen.getByRole("list", { name: "Thiếu hàng" }).textContent).toContain("tồn hiện tại 7 ml");
    expect(screen.queryByRole("region", { name: "Xem trước" })).toBeNull();
    expect(postButton().disabled).toBe(true);
    expect(stored().data.reason).toBe("Hỏng do mất lạnh");
    expect(stored().data.lines[0]!.lotId).toBe(11);
    expect(stored().intent.unresolved).toBe(false);
    write = () => json('{"id":43}', 201);
    await preview();
    await post();
    expect(wastes).toHaveLength(2);
    expect(JSON.parse(wastes[1]!).requestId).toBe(JSON.parse(wastes[0]!).requestId);
    expect(JSON.parse(wastes[0]!).requestId).toBe(before);
    expect(nav.push).toHaveBeenCalledWith("/documents/43");
  });

  it("mọi vai trò dùng được: STAFF chọn lô, nhập lý do, ghi sổ; không có ô thời điểm", async () => {
    session.role = "STAFF";
    mount();
    expect(screen.queryByLabelText(/Thời điểm nghiệp vụ/)).toBeNull();
    await fill();
    await preview();
    await post();
    expect(wastes[0]).toContain('"lotId":11');
    expect(wastes[0]).not.toContain("occurredAt");
  });

  it("hạ xuống STAFF khi nháp chưa gửi có thời điểm: web không tự sửa, thời điểm vẫn nằm trong nháp và trong thân gửi", async () => {
    mount();
    await fill();
    fireEvent.change(screen.getByLabelText(/Thời điểm nghiệp vụ/), { target: { value: "2026-12-18T09:00" } });
    cleanup();
    session.role = "STAFF";
    mount();
    const time = (await screen.findByLabelText(/Thời điểm nghiệp vụ/)) as HTMLInputElement;
    expect(time.value).toBe("2026-12-18T09:00");
    expect(screen.getByText(/chỉ được lùi tối đa 5 phút/)).toBeTruthy();
    await row().findByRole("option", { name: /L1/ });
    expect(stored().data.occurredAt).toBe("2026-12-18T09:00");
    await preview();
    await post();
    expect(wastes[0]).toContain('"occurredAt":"2026-12-18T09:00:00+07:00"');
    expect(previews[0]).toContain('"occurredAt":"2026-12-18T09:00:00+07:00"');
  });

  it("mất phản hồi rồi tải lại: gửi lại đúng từng byte (lô, lý do, thời điểm), cùng requestId; replay 200 mở phiếu cũ", async () => {
    write = () => Promise.reject(new TypeError("mất mạng"));
    const first = mount();
    await fill();
    fireEvent.change(screen.getByLabelText(/Thời điểm nghiệp vụ/), { target: { value: "2026-12-18T09:00" } });
    await preview();
    await post();
    expect(screen.getByRole("region", { name: "Chưa rõ kết quả" })).toBeTruthy();
    expect(screen.getByText(/Lý do: Hỏng do mất lạnh/)).toBeTruthy();
    expect(stored().intent.unresolved).toBe(true);
    first.unmount();
    write = () => json('{"id":42}', 200, { "Idempotent-Replayed": "true" });
    mount();
    await click("Gửi lại đúng nội dung cũ");
    expect(wastes).toHaveLength(2);
    expect(wastes[1]).toBe(wastes[0]);
    expect(nav.push).toHaveBeenCalledWith("/documents/42");
  });

  it("lần gửi chưa rõ rồi bị hạ xuống STAFF: payload, lý do, thời điểm và requestId giữ nguyên; gửi lại nguyên văn, không bỏ được", async () => {
    write = () => Promise.reject(new TypeError("mất mạng"));
    const first = mount();
    await fill();
    fireEvent.change(screen.getByLabelText(/Thời điểm nghiệp vụ/), { target: { value: "2026-12-18T09:00" } });
    await preview();
    await post();
    const body = stored().sent!.body;
    const id = stored().intent.requestId;
    first.unmount();

    session.role = "STAFF";
    write = () => json('{"id":44}', 200, { "Idempotent-Replayed": "true" });
    mount();
    expect(stored().sent!.body).toBe(body);
    expect(stored().intent.requestId).toBe(id);
    expect(screen.getByText(/Chỉ quản lý hoặc chủ sở hữu được bỏ yêu cầu/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Bỏ yêu cầu/ })).toBeNull();
    expect((screen.getByRole("button", { name: "Gửi lại đúng nội dung cũ" }) as HTMLButtonElement).disabled).toBe(false);
    await click("Gửi lại đúng nội dung cũ");
    expect(wastes).toHaveLength(2);
    expect(wastes[1]).toBe(body);
    expect(nav.push).toHaveBeenCalledWith("/documents/44");
  });

  it("bấm đúp nút xác nhận chỉ gửi một phiếu", async () => {
    write = () => new Promise<Response>((resolve) => setTimeout(() => resolve(json('{"id":45}', 201)), 20));
    mount();
    await fill();
    await preview();
    await click("Ghi sổ");
    const button = within(screen.getByRole("alertdialog")).getByRole("button", { name: "Ghi sổ" });
    await act(async () => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/documents/45"));
    expect(wastes).toHaveLength(1);
  });

  it("nháp độc lập với phiếu nhập; 403 hiển thị lỗi và giữ nháp", async () => {
    write = () => json('{"code":"FORBIDDEN","detail":"Không đủ quyền"}', 403);
    mount();
    await fill();
    await preview();
    await post();
    expect(screen.getByRole("alert").textContent).toContain("Không đủ quyền");
    expect(sessionStorage.getItem("si:draft:7:receipt")).toBeNull();
    expect(stored().data.reason).toBe("Hỏng do mất lạnh");
    cleanup();
    mount(<ReceiptForm />);
    expect(screen.queryByLabelText("Lý do hủy")).toBeNull();
  });
});
