import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReceiptForm } from "@/components/stock-write/receipt-form";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: nav.push }) }));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ user: { id: 7, username: "u", fullName: "U", role: "OWNER" }, logout: vi.fn() }),
}));

const sku = {
  id: 5, code: "SUA-01", name: "Sữa tươi", category: null, baseUnit: "ml", trackExpiry: true, minStock: 0, supplierId: null,
  leadTimeDays: null, reviewDays: 7, safetyDays: 2, expiryWarnDays: 7, shelfLifeDays: null, manualDailyUsage: null,
  orderPackQty: null, moqQty: null, active: true, createdAt: "2026-12-01T00:00:00+07:00",
  units: [{ id: 1, code: "ml", factor: 1 }],
};
const openOrder = {
  id: 77, sku: { id: 5, code: "SUA-01", name: "Sữa tươi", baseUnit: "ml" }, status: "OPEN", orderedQty: 24000, receivedQty: 0, remainingQty: 24000,
  expectedDate: "2027-01-05", overdue: false, createdAt: "2026-12-19T00:00:00+07:00",
};
const json = (body: unknown, status = 200) => Response.json(body, { status });
const previewBody = `{"lines":[{"index":0,"skuId":5,"skuCode":"SUA-01","unitId":1,"unitCode":"ml","enteredQty":1000,"factor":1,"baseQty":1000,"baseUnit":"ml","display":"x","expiryDate":"2027-01-31"}],"requiresConfirmation":false,"largeQuantities":[],"warnings":[]}`;

let previews: string[];
let writes: string[];
let orders: unknown[];
beforeEach(() => {
  sessionStorage.clear();
  nav.push.mockReset();
  previews = [];
  writes = [];
  orders = [openOrder];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      if (path === "/api/receipts/preview") return (previews.push(String(init!.body)), new Response(previewBody, { status: 200, headers: { "Content-Type": "application/json" } }));
      if (path === "/api/receipts") return (writes.push(String(init!.body)), json({ id: 42 }, 201));
      if (path.startsWith("/api/expected-orders")) return json({ items: orders, page: 0, size: 100, totalItems: orders.length, totalPages: 1 });
      if (path === "/api/auth/me") return json({ id: 7, role: "OWNER" });
      if (path === "/api/skus/5") return json(sku);
      return json({ items: [sku], page: 0, size: 10, totalItems: 1, totalPages: 1 });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const mount = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ReceiptForm />
    </QueryClientProvider>,
  );
const row = () => within(screen.getByRole("group", { name: "Dòng 1" }));
const type = (label: string, value: string) => fireEvent.change(row().getByLabelText(label), { target: { value } });
const click = async (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

async function fill() {
  const picker = row().getByRole("combobox", { name: "SKU" });
  fireEvent.change(picker, { target: { value: "SUA" } });
  await screen.findByRole("option", { name: /SUA-01/ });
  fireEvent.keyDown(picker, { key: "Enter" });
  await row().findByLabelText("Hạn dùng");
  type("Đơn vị", "1");
  type("Số lượng", "1000");
  type("Hạn dùng", "2027-01-31");
  type("Giá nhập / ĐVT gốc", "10");
}

describe("phiếu nhập gắn đơn đã đặt (docs/54 Q7)", () => {
  it("chọn đơn đang mở: xem trước và ghi sổ đều gửi expectedOrderId dạng số", async () => {
    mount();
    await fill();
    const select = await row().findByLabelText("Gắn đơn đã đặt");
    expect(within(select).getByText(/#77/).textContent).toContain("05/01/2027");
    fireEvent.change(select, { target: { value: "77" } });
    await click("Xem trước");
    await waitFor(() => expect(screen.getByRole("button", { name: "Ghi sổ" })).toHaveProperty("disabled", false));
    await click("Ghi sổ");
    await act(async () => void fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: /ghi sổ/i })));
    expect(previews[0]).toContain('"expectedOrderId":77');
    expect(writes).toHaveLength(1);
    expect(writes[0]).toContain('"expectedOrderId":77');
  });

  it("không chọn đơn: thân gửi đi không có khóa expectedOrderId", async () => {
    mount();
    await fill();
    await row().findByLabelText("Gắn đơn đã đặt");
    await click("Xem trước");
    await waitFor(() => expect(previews).toHaveLength(1));
    expect(previews[0]).not.toContain("expectedOrderId");
  });

  it("SKU không có đơn mở: không hiện ô chọn đơn", async () => {
    orders = [];
    mount();
    await fill();
    await waitFor(() => expect(row().getByLabelText("Hạn dùng")).toBeTruthy());
    expect(row().queryByLabelText("Gắn đơn đã đặt")).toBeNull();
  });

  it("đổi số lượng không làm mất đơn đã chọn", async () => {
    mount();
    await fill();
    const select = await row().findByLabelText("Gắn đơn đã đặt");
    fireEvent.change(select, { target: { value: "77" } });
    type("Số lượng", "2000");
    expect((row().getByLabelText("Gắn đơn đã đặt") as HTMLSelectElement).value).toBe("77");
  });
});
