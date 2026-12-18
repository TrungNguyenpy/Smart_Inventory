import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IssueForm } from "@/components/stock-write/issue-form";
import { ReceiptForm } from "@/components/stock-write/receipt-form";
import type { Role } from "@/lib/auth";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
const session = vi.hoisted(() => ({ role: "OWNER" as Role, serverRole: null as Role | null }));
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
const candidates = `[
 {"skuId":5,"lotId":11,"lotCode":"L1","expiryDate":"2027-01-31","daysLeft":40,"expired":false,"currentQty":${BIG},"availableAtTime":${BIG},"fefoRank":1},
 {"skuId":5,"lotId":12,"lotCode":"L2","expiryDate":"2027-06-30","daysLeft":190,"expired":false,"currentQty":900,"availableAtTime":900,"fefoRank":2},
 {"skuId":5,"lotId":13,"lotCode":"L-CU","expiryDate":"2026-11-01","daysLeft":-47,"expired":true,"currentQty":50,"availableAtTime":0,"fefoRank":null}]`;
const allocation = (lotId = 11, lotCode = "L1", override = false) =>
  `{"index":0,"skuId":5,"skuCode":"SUA-01","lotId":${lotId},"lotCode":"${lotCode}","expiryDate":"2027-01-31","unitId":2,"unitCode":"hộp","enteredQty":123456789012.123456,"factor":1000000,"baseQty":${BIG},"baseUnit":"ml","display":"x","fefoOverride":${override}}`;
const okPreview = (lotId = 11, lotCode = "L1", override = false) =>
  `{"occurredAt":"2026-12-18T10:00:00+07:00","feasible":true,"lines":[${allocation(lotId, lotCode, override)}],"shortages":[],"candidates":${candidates},"note":"x"}`;
const shortPreview = (code = "INSUFFICIENT_STOCK_AT_TIME") =>
  `{"occurredAt":"2026-12-18T10:00:00+07:00","feasible":false,"lines":[],"shortages":[{"code":"${code}","skuId":5,"skuCode":"SUA-01","lotId":null,"lotCode":null,"requested":${BIG},"availableAtTime":10,"availableNow":${BIG},"baseUnit":"ml"}],"candidates":${candidates},"note":"x"}`;
const json = (body: string, status = 200, headers: Record<string, string> = {}) => new Response(body, { status, headers: { "Content-Type": "application/json", ...headers } });

let issues: string[];
let previews: string[];
let searches: string[];
let previewText: string;
let write: (body: string) => Response | Promise<Response>;

beforeEach(() => {
  sessionStorage.clear();
  session.role = "OWNER";
  session.serverRole = null;
  nav.push.mockReset();
  issues = [];
  previews = [];
  searches = [];
  previewText = okPreview();
  write = () => json('{"id":42}', 201);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      if (path === "/api/issues/preview") {
        previews.push(String(init!.body));
        return json(previewText);
      }
      if (path === "/api/issues") {
        issues.push(String(init!.body));
        return write(String(init!.body));
      }
      if (path === "/api/auth/me") return json(JSON.stringify({ id: 7, role: session.serverRole ?? session.role }));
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

const mount = (element: React.ReactElement = <IssueForm />) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {element}
    </QueryClientProvider>,
  );
const row = () => within(screen.getByRole("group", { name: "Dòng 1" }));
const type = (label: string, value: string) => fireEvent.change(row().getByLabelText(label), { target: { value } });
const click = async (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const postButton = () => screen.getByRole("button", { name: "Ghi sổ" }) as HTMLButtonElement;

async function fill(code = "SUA", qty = "123456789012,123456") {
  const picker = row().getByRole("combobox", { name: "SKU" });
  fireEvent.change(picker, { target: { value: code } });
  await screen.findByRole("option", { name: new RegExp(code === "SUA" ? "SUA-01" : code) });
  fireEvent.keyDown(picker, { key: "Enter" });
  await row().findByRole("option", { name: /hộp/ });
  type("Đơn vị", "2");
  type("Số lượng", qty);
}
async function preview() {
  await click("Xem trước");
  await screen.findByRole("region", { name: "Xem trước" });
}
async function post() {
  await click("Ghi sổ");
  await act(async () => void fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Ghi sổ" })));
}
const KEY = "si:draft:7:issue";
const stored = (key = KEY) => JSON.parse(sessionStorage.getItem(key)!) as { intent: { requestId: string; unresolved: boolean }; sent?: { body: string }; data: { lines: { lotId: number | null; reason: string; qty: string }[]; occurredAt: string } };

describe("form Xuất kho", () => {
  it("FEFO do Backend: xem trước không có requestId, thân ghi sổ không có lô, lý do, cờ hay giá; 18 chữ số nguyên văn", async () => {
    mount();
    await fill();
    await preview();
    expect(screen.getByRole("table", { name: "Phân bổ lô" }).textContent).toContain("123.456.789.012.123.456 ml");
    expect(previews[0]).not.toContain("requestId");
    expect(previews[0]).toContain('"enteredQty":123456789012.123456');
    await post();
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('"enteredQty":123456789012.123456');
    for (const absent of ["lotId", "fefoOverrideReason", "confirmLargeQuantity", "unitCost", "occurredAt"]) expect(issues[0]).not.toContain(absent);
    expect(nav.push).toHaveBeenCalledWith("/documents/42");
  });

  it.each([
    ["số lượng", () => type("Số lượng", "5")],
    ["đơn vị", () => type("Đơn vị", "1")],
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

  it("thiếu hàng ở bản xem trước: nêu rõ lý do theo thời điểm, khóa Ghi sổ, không gửi gì", async () => {
    previewText = shortPreview();
    mount();
    await fill();
    await preview();
    const list = screen.getByRole("list", { name: "Thiếu hàng" });
    expect(list.textContent).toContain("tại thời điểm nghiệp vụ không đủ");
    expect(list.textContent).toContain("123.456.789.012.123.456 ml");
    expect(postButton().disabled).toBe(true);
    expect(issues).toHaveLength(0);
  });

  it("tồn đổi sau xem trước, Backend trả 409: giữ nháp, hiện lỗi và thiếu hàng, bắt xem trước lại rồi ghi được", async () => {
    write = () => json(`{"code":"INSUFFICIENT_STOCK","detail":"Không đủ tồn kho","items":[{"code":"INSUFFICIENT_STOCK","skuId":5,"skuCode":"SUA-01","lotId":null,"lotCode":null,"requested":${BIG},"availableAtTime":7,"availableNow":7,"baseUnit":"ml"}]}`, 409);
    mount();
    await fill();
    await preview();
    await post();
    expect(screen.getByRole("alert").textContent).toContain("Không đủ tồn kho");
    expect(screen.getByRole("list", { name: "Thiếu hàng" }).textContent).toContain("tồn hiện tại 7 ml");
    expect(screen.queryByRole("region", { name: "Xem trước" })).toBeNull();
    expect(postButton().disabled).toBe(true);
    expect(stored().data.lines[0]!.qty).toBe("123456789012,123456");
    expect(stored().intent.unresolved).toBe(false);
    write = () => json('{"id":43}', 201);
    await preview();
    await post();
    expect(issues).toHaveLength(2);
    expect(JSON.parse(issues[1]!.replace(BIG, "0").replace("123456789012.123456", "0")).requestId).toBe(JSON.parse(issues[0]!.replace("123456789012.123456", "0")).requestId);
    expect(nav.push).toHaveBeenCalledWith("/documents/43");
  });

  it("OWNER ghi đè FEFO: chọn lô từ ứng viên (không có lô hết hạn), bắt buộc lý do, bỏ chọn thì xóa lý do", async () => {
    mount();
    await fill();
    await preview();
    const select = row().getByLabelText("Chỉ định lô") as HTMLSelectElement;
    const names = within(select).getAllByRole("option").map((option) => option.textContent);
    expect(names).toHaveLength(3);
    expect(names.join("|")).toContain("L1");
    expect(names.join("|")).toContain("L2");
    expect(names.join("|")).not.toContain("L-CU");
    fireEvent.change(select, { target: { value: "12" } });
    expect(screen.queryByRole("region", { name: "Xem trước" })).toBeNull();
    await click("Xem trước");
    expect(row().getByLabelText("Lý do ghi đè FEFO")).toBeTruthy();
    expect(previews).toHaveLength(1);
    type("Lý do ghi đè FEFO", "ab");
    await click("Xem trước");
    expect(previews).toHaveLength(1);
    expect(row().getByText("Lý do ghi đè 3-200 ký tự")).toBeTruthy();
    type("Lý do ghi đè FEFO", "  Khách yêu cầu lô này  ");
    previewText = okPreview(12, "L2", true);
    await preview();
    expect(previews[1]).toContain('"lotId":12');
    expect(previews[1]).toContain('"fefoOverrideReason":"Khách yêu cầu lô này"');
    expect(screen.getByRole("table", { name: "Phân bổ lô" }).textContent).toContain("L2 (chỉ định)");
    await post();
    expect(issues[0]).toContain('"lotId":12');
    expect(issues[0]).toContain('"fefoOverrideReason":"Khách yêu cầu lô này"');

    cleanup();
    sessionStorage.clear();
    mount();
    await fill();
    await preview();
    fireEvent.change(row().getByLabelText("Chỉ định lô"), { target: { value: "11" } });
    type("Lý do ghi đè FEFO", "đủ dài");
    fireEvent.change(row().getByLabelText("Chỉ định lô"), { target: { value: "" } });
    expect(stored().data.lines[0]!.reason).toBe("");
    expect(row().queryByLabelText("Lý do ghi đè FEFO")).toBeNull();
  });

  it("OWNER ghi lùi giờ: thời điểm giờ Việt Nam có trong cả xem trước và ghi sổ", async () => {
    mount();
    await fill();
    fireEvent.change(screen.getByLabelText(/Thời điểm nghiệp vụ/), { target: { value: "2026-12-17T09:30" } });
    await preview();
    await post();
    expect(previews[0]).toContain('"occurredAt":"2026-12-17T09:30:00+07:00"');
    expect(issues[0]).toContain('"occurredAt":"2026-12-17T09:30:00+07:00"');
  });

  it("STAFF: xuất được, không có ô chỉ định lô hay thời điểm, không bao giờ gửi lô", async () => {
    session.role = "STAFF";
    mount();
    await fill();
    expect(screen.queryByLabelText(/Thời điểm nghiệp vụ/)).toBeNull();
    await preview();
    expect(row().queryByLabelText("Chỉ định lô")).toBeNull();
    expect(screen.queryByRole("table", { name: "Lô ứng viên" })).toBeNull();
    await post();
    expect(issues[0]).not.toContain("lotId");
    expect(issues[0]).not.toContain("fefoOverrideReason");
    expect(previews[0]).not.toContain("lotId");
  });

  it("hạ xuống STAFF: nháp chưa gửi bỏ lô, lý do, thời điểm; không bị gửi lên", async () => {
    mount();
    await fill();
    await preview();
    fireEvent.change(row().getByLabelText("Chỉ định lô"), { target: { value: "12" } });
    type("Lý do ghi đè FEFO", "Có lý do");
    cleanup();
    expect(stored().data.lines[0]!.lotId).toBe(12);
    session.role = "STAFF";
    mount();
    await waitFor(() => expect(stored().data.lines[0]!.lotId).toBeNull());
    expect(stored().data.lines[0]!.reason).toBe("");
    expect(screen.getByText(/chỉ định lô và thời điểm trong nháp đã được bỏ/)).toBeTruthy();
    await row().findByRole("option", { name: /hộp/ });
    await preview();
    await post();
    expect(issues[0]).not.toContain("lotId");
  });

  it("mất phản hồi rồi tải lại trang: gửi lại đúng từng byte, cùng requestId; trả lời replay 200 vẫn mở phiếu cũ", async () => {
    write = () => Promise.reject(new TypeError("mất mạng"));
    const first = mount();
    await fill();
    await preview();
    await post();
    expect(screen.getByRole("region", { name: "Chưa rõ kết quả" })).toBeTruthy();
    expect(stored().intent.unresolved).toBe(true);
    first.unmount();
    write = () => json('{"id":42}', 200, { "Idempotent-Replayed": "true" });
    mount();
    await click("Gửi lại đúng nội dung cũ");
    expect(issues).toHaveLength(2);
    expect(issues[1]).toBe(issues[0]);
    expect(nav.push).toHaveBeenCalledWith("/documents/42");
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
    expect(issues).toHaveLength(1);
  });

  it("lần gửi chưa rõ có chỉ định lô: STAFF không gửi lại, không bỏ; vai trò đọc lại từ máy chủ chặn dù trang còn vai trò cũ", async () => {
    write = () => Promise.reject(new TypeError("mất mạng"));
    const first = mount();
    await fill();
    await preview();
    fireEvent.change(row().getByLabelText("Chỉ định lô"), { target: { value: "12" } });
    type("Lý do ghi đè FEFO", "Có lý do");
    previewText = okPreview(12, "L2", true);
    await preview();
    await post();
    const body = stored().sent!.body;
    first.unmount();

    // Trang còn tin mình là OWNER nhưng máy chủ đã hạ xuống STAFF: không gửi lại.
    session.serverRole = "STAFF";
    mount();
    await click("Gửi lại đúng nội dung cũ");
    expect(issues).toHaveLength(1);
    cleanup();

    // Trang đã biết là STAFF: nút khóa, không có nút bỏ, nội dung và requestId giữ nguyên.
    session.role = "STAFF";
    mount();
    expect((screen.getByRole("button", { name: "Gửi lại đúng nội dung cũ" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Chỉ quản lý hoặc chủ sở hữu được bỏ yêu cầu/)).toBeTruthy();
    expect(stored().sent!.body).toBe(body);
    expect(issues).toHaveLength(1);
  });

  it("lần gửi chưa rõ không có lô: STAFF vẫn gửi lại được nguyên văn", async () => {
    session.role = "STAFF";
    write = () => Promise.reject(new TypeError("mất mạng"));
    const first = mount();
    await fill();
    await preview();
    await post();
    first.unmount();
    write = () => json('{"id":46}', 201);
    mount();
    await click("Gửi lại đúng nội dung cũ");
    expect(issues).toHaveLength(2);
    expect(issues[1]).toBe(issues[0]);
  });

  it("SKU vô hiệu còn tồn chọn được ở Xuất kho (đánh dấu), nhưng không ở Nhập kho", async () => {
    mount();
    const picker = row().getByRole("combobox", { name: "SKU" });
    fireEvent.change(picker, { target: { value: "SUA" } });
    const option = await screen.findByRole("option", { name: /SUA-OFF/ });
    expect(option.textContent).toContain("(vô hiệu)");
    expect(searches.at(-1)).not.toContain("active=true");
    cleanup();
    mount(<ReceiptForm />);
    fireEvent.change(within(screen.getByRole("group", { name: "Dòng 1" })).getByRole("combobox", { name: "SKU" }), { target: { value: "SUA" } });
    await screen.findByRole("option", { name: /SUA-01/ });
    expect(screen.queryByRole("option", { name: /SUA-OFF/ })).toBeNull();
    expect(searches.at(-1)).toContain("active=true");
  });

  it("nháp Xuất kho độc lập với Nhập kho: khóa riêng, requestId riêng", async () => {
    const receipt = mount(<ReceiptForm />);
    fireEvent.change(within(screen.getByRole("group", { name: "Dòng 1" })).getByLabelText("Số lượng"), { target: { value: "3" } });
    const receiptId = stored("si:draft:7:receipt").intent.requestId;
    receipt.unmount();
    mount();
    expect(row().getByLabelText("Số lượng")).toHaveProperty("value", "");
    type("Số lượng", "4");
    expect(stored().intent.requestId).not.toBe(receiptId);
    expect(stored("si:draft:7:receipt").data.lines[0]!.qty).toBe("3");
  });

  it("403 PERMISSION_DENIED khi ghi: hiện lỗi từ Backend, không bị bỏ qua", async () => {
    write = () => json('{"code":"PERMISSION_DENIED","detail":"Vai trò hiện tại không được chỉ định lô"}', 403);
    mount();
    await fill();
    await preview();
    await post();
    expect(screen.getByRole("alert").textContent).toContain("không được chỉ định lô");
  });
});
