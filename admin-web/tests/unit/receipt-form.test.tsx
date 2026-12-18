import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReceiptForm } from "@/components/stock-write/receipt-form";
import type { Role } from "@/lib/auth";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
const session = vi.hoisted(() => ({ role: "OWNER" as Role, serverRole: null as Role | null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: nav.push }) }));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ user: { id: 7, username: "u", fullName: "U", role: session.role }, logout: vi.fn() }),
}));

const sku = {
  id: 5, code: "SUA-01", name: "Sữa tươi", category: null, baseUnit: "ml", trackExpiry: true, minStock: 0, supplierId: null,
  leadTimeDays: null, reviewDays: 7, safetyDays: 2, expiryWarnDays: 7, shelfLifeDays: null, manualDailyUsage: null,
  orderPackQty: null, moqQty: null, active: true, createdAt: "2026-12-01T00:00:00+07:00",
  units: [{ id: 1, code: "ml", factor: 1 }, { id: 2, code: "tấn-thử", factor: 1_000_000 }],
};
const preview = (confirm = false) =>
  `{"lines":[{"index":0,"skuId":5,"skuCode":"SUA-01","unitId":2,"unitCode":"tấn-thử","enteredQty":123456789012.123456,"factor":1000000,"baseQty":123456789012123456,"baseUnit":"ml","display":"x","expiryDate":"2027-01-31"}],"requiresConfirmation":${confirm},"largeQuantities":[${confirm ? '{"skuId":5,"requestedBaseQty":123456789012123456,"thresholdBaseQty":"500","previousReceipts":3}' : ""}],"warnings":[]}`;
const json = (body: string, status = 200) => new Response(body, { status, headers: { "Content-Type": "application/json" } });

let writes: string[];
let previews: string[];
let write: (body: string) => Response | Promise<Response>;
let previewText: string;

beforeEach(() => {
  sessionStorage.clear();
  session.role = "OWNER";
  session.serverRole = null;
  nav.push.mockReset();
  writes = [];
  previews = [];
  previewText = preview();
  write = () => json('{"id":42}', 201);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      if (path === "/api/receipts/preview") {
        previews.push(String(init!.body));
        return json(previewText);
      }
      if (path === "/api/receipts") {
        writes.push(String(init!.body));
        return write(String(init!.body));
      }
      if (path === "/api/auth/me") return json(JSON.stringify({ id: 7, role: session.serverRole ?? session.role }));
      if (path === "/api/skus/5") return json(JSON.stringify(sku));
      return json(JSON.stringify({ items: [sku], page: 0, size: 10, totalItems: 1, totalPages: 1 }));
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

async function fill(price = "31,5") {
  const picker = row().getByRole("combobox", { name: "SKU" });
  fireEvent.change(picker, { target: { value: "SUA" } });
  await screen.findByRole("option", { name: /SUA-01/ });
  fireEvent.keyDown(picker, { key: "Enter" });
  await row().findByLabelText("Hạn dùng");
  type("Đơn vị", "2");
  type("Số lượng", "123456789012,123456");
  type("Hạn dùng", "2027-01-31");
  if (price) type("Giá nhập / ĐVT gốc", price);
}

async function previewAndPost() {
  await click("Xem trước");
  await waitFor(() => expect(screen.getByRole("button", { name: "Ghi sổ" })).toHaveProperty("disabled", false));
  await click("Ghi sổ");
}
const confirmDialog = async () => act(async () => void fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: /ghi sổ/i })));

describe("form Nhập kho", () => {
  it("xem trước hiện đúng quy đổi 18 chữ số, ghi sổ gửi chữ số nguyên văn rồi mở chứng từ", async () => {
    mount();
    await fill();
    expect(screen.getByRole("button", { name: "Ghi sổ" })).toHaveProperty("disabled", true);
    await previewAndPost();
    expect(screen.getByRole("region", { name: "Xem trước", hidden: true }).textContent).toContain("123.456.789.012.123.456 ml");
    expect(previews[0]).not.toContain("unitCost");
    await confirmDialog();
    expect(writes).toHaveLength(1);
    expect(writes[0]).toContain('"enteredQty":123456789012.123456');
    expect(writes[0]).toContain('"unitCost":31.5');
    expect(nav.push).toHaveBeenCalledWith("/documents/42");
  });

  it("đổi nội dung thì bản xem trước hết hiệu lực", async () => {
    mount();
    await fill();
    await click("Xem trước");
    await screen.findByRole("region", { name: "Xem trước" });
    type("Số lượng", "2");
    expect(screen.queryByRole("region", { name: "Xem trước" })).toBeNull();
    expect(screen.getByRole("button", { name: "Ghi sổ" })).toHaveProperty("disabled", true);
  });

  it("lỗi của Backend vào đúng dòng và đúng ô", async () => {
    write = () => json('{"code":"LOT_CONFLICT","detail":"Lô không khớp","errors":[{"field":"lines[0].lotCode","message":"lô đã có"}]}', 409);
    mount();
    await fill();
    await previewAndPost();
    await confirmDialog();
    expect(row().getByText("lô đã có")).toBeTruthy();
    type("Mã lô", "L-2");
    expect(row().queryByText("lô đã có")).toBeNull();
  });

  it("CONFIRMATION_REQUIRED: phải tick, gửi lại cùng thân chỉ thêm cờ", async () => {
    write = (body) =>
      body.includes("confirmLargeQuantity")
        ? json('{"id":43}', 201)
        : json('{"code":"CONFIRMATION_REQUIRED","detail":"x","items":[{"skuId":5,"requestedBaseQty":123456789012123456,"thresholdBaseQty":"500"}]}', 409);
    mount();
    await fill();
    await previewAndPost();
    await confirmDialog();
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("123.456.789.012.123.456");
    const confirm = within(dialog).getByRole("button", { name: "Xác nhận và ghi sổ" });
    expect(confirm).toHaveProperty("disabled", true);
    fireEvent.click(within(dialog).getByRole("checkbox"));
    await act(async () => void fireEvent.click(confirm));
    expect(writes[1]).toBe(`${writes[0]!.slice(0, -1)},"confirmLargeQuantity":true}`);
    expect(nav.push).toHaveBeenCalledWith("/documents/43");
  });

  it("mất phản hồi: khóa form, mở lại trang vẫn còn, gửi lại nguyên văn", async () => {
    write = () => Promise.reject(new TypeError("mất mạng"));
    const first = mount();
    await fill();
    await previewAndPost();
    await confirmDialog();
    expect(screen.getByRole("region", { name: "Chưa rõ kết quả" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Dòng 1" })).toBeNull();
    expect(screen.getByRole("button", { name: "Bỏ yêu cầu cũ, tạo yêu cầu mới" })).toHaveProperty("disabled", true);
    expect(screen.getByText(/có thể làm trùng phiếu/)).toBeTruthy();
    first.unmount();

    write = () => json('{"id":44}', 200);
    mount();
    await click("Gửi lại đúng nội dung cũ");
    expect(writes[1]).toBe(writes[0]);
    expect(nav.push).toHaveBeenCalledWith("/documents/44");
  });

  it("ID phiếu dài 16 chữ số: ghi thành công nhưng không mở trang chi tiết", async () => {
    write = () => json('{"id":1000000000000000}', 201);
    mount();
    await fill();
    await previewAndPost();
    await confirmDialog();
    expect(screen.getByRole("status").textContent).toContain("1000000000000000");
    expect(nav.push).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0);
  });

  it("STAFF không thấy giá và thời điểm; nháp chưa gửi bị bỏ giá", async () => {
    const first = mount();
    await fill();
    first.unmount();
    session.role = "STAFF";
    mount();
    expect(row().queryByLabelText("Giá nhập / ĐVT gốc")).toBeNull();
    expect(screen.queryByLabelText(/Thời điểm nghiệp vụ/)).toBeNull();
    await waitFor(() => expect(sessionStorage.getItem("si:draft:7:receipt")).not.toContain("31,5"));
  });

  it("hạ xuống STAFF khi chưa rõ: gỡ giá khỏi sessionStorage, giữ requestId, không gửi lại, không được bỏ", async () => {
    write = () => Promise.reject(new TypeError("mất mạng"));
    const first = mount();
    await fill();
    await previewAndPost();
    await confirmDialog();
    first.unmount();
    const before = JSON.parse(sessionStorage.getItem("si:draft:7:receipt")!) as { sent: { body: string }; intent: { requestId: string } };
    expect(before.sent.body).toContain('"unitCost":31.5');

    session.role = "STAFF";
    mount();
    await waitFor(() => expect(JSON.parse(sessionStorage.getItem("si:draft:7:receipt")!).sent.redacted).toBe(true));
    const raw = sessionStorage.getItem("si:draft:7:receipt")!;
    expect(raw).not.toContain("31.5");
    expect(raw).not.toContain("31.5");
    const after = JSON.parse(raw) as { sent: { body: string; redacted?: boolean }; intent: { requestId: string; unresolved: boolean } };
    expect(after.sent.redacted).toBe(true);
    expect(after.sent.body).toBe(before.sent.body.replace(',"unitCost":31.5', ""));
    expect(after.sent.body).toContain('"enteredQty":123456789012.123456');
    expect(after.intent.requestId).toBe(before.intent.requestId);
    expect(after.intent.unresolved).toBe(true);
    expect(screen.getByRole("button", { name: "Gửi lại đúng nội dung cũ" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("region", { name: "Chưa rõ kết quả" }).textContent).toContain(before.intent.requestId);
    expect(screen.queryByRole("button", { name: "Bỏ yêu cầu cũ, tạo yêu cầu mới" })).toBeNull();
    expect(screen.getByText(/Chỉ quản lý hoặc chủ sở hữu được bỏ/)).toBeTruthy();
    expect(writes).toHaveLength(1);
  });

  it("đã gỡ giá thì quản lý khôi phục quyền cũng không gửi lại được, nhưng bỏ được", async () => {
    write = () => Promise.reject(new TypeError("mất mạng"));
    const first = mount();
    await fill();
    await previewAndPost();
    await confirmDialog();
    first.unmount();
    session.role = "STAFF";
    const staff = mount();
    await waitFor(() => expect(JSON.parse(sessionStorage.getItem("si:draft:7:receipt")!).sent.redacted).toBe(true));
    staff.unmount();

    session.role = "MANAGER";
    mount();
    expect(screen.getByRole("button", { name: "Gửi lại đúng nội dung cũ" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("checkbox"));
    await click("Bỏ yêu cầu cũ, tạo yêu cầu mới");
    expect(screen.getByRole("group", { name: "Dòng 1" })).toBeTruthy();
    expect(writes).toHaveLength(1);
  });

  it("STAFF chưa rõ kết quả không có giá nào trong nháp, kể cả ô nhập của dòng", async () => {
    write = () => Promise.reject(new TypeError("mất mạng"));
    const first = mount();
    await fill();
    await previewAndPost();
    await confirmDialog();
    first.unmount();
    session.role = "STAFF";
    mount();
    await waitFor(() => expect(JSON.parse(sessionStorage.getItem("si:draft:7:receipt")!).data.lines[0].unitCost).toBe(""));
  });

  it("bấm đúp nút xác nhận chỉ gửi một phiếu", async () => {
    write = () => new Promise<Response>((resolve) => setTimeout(() => resolve(json('{"id":45}', 201)), 20));
    mount();
    await fill();
    await previewAndPost();
    const button = within(screen.getByRole("alertdialog")).getByRole("button", { name: "Ghi sổ" });
    await act(async () => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/documents/45"));
    expect(writes).toHaveLength(1);
  });

  it("thiếu dữ liệu thì xem trước chỉ báo lỗi tại ô, không gọi Backend", async () => {
    mount();
    await click("Xem trước");
    expect(row().getByText("Chọn SKU")).toBeTruthy();
    expect(row().getByText("Nhập số lượng")).toBeTruthy();
    expect(previews).toHaveLength(0);
  });

  it("Enter ở ô cuối thêm dòng; Ctrl+Enter xem trước", async () => {
    mount();
    await fill();
    await act(async () => void fireEvent.keyDown(row().getByLabelText("Số lượng"), { key: "Enter", ctrlKey: true }));
    expect(previews).toHaveLength(1);
    fireEvent.keyDown(row().getByLabelText("Giá nhập / ĐVT gốc"), { key: "Enter" });
    expect(screen.getByRole("group", { name: "Dòng 2" })).toBeTruthy();
  });

  it("vai trò đã hạ mà trang chưa biết: đọc lại trước khi gửi lại, không gửi thân có giá", async () => {
    write = () => Promise.reject(new TypeError("mất mạng"));
    mount();
    await fill();
    await previewAndPost();
    await confirmDialog();
    session.serverRole = "STAFF";
    write = () => json('{"id":46}', 201);
    await click("Gửi lại đúng nội dung cũ");
    expect(writes).toHaveLength(1);
    expect(nav.push).not.toHaveBeenCalled();
    expect(screen.getByRole("region", { name: "Chưa rõ kết quả" })).toBeTruthy();
  });
});
