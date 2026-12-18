import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OpeningForm } from "@/components/stock-write/opening-form";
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
let openings: string[];
let documentQueries: string[];
let existing: () => Response;
let previews: string[];
let write: (body: string) => Response | Promise<Response>;
let previewText: string;

beforeEach(() => {
  sessionStorage.clear();
  session.role = "OWNER";
  session.serverRole = null;
  nav.push.mockReset();
  writes = [];
  openings = [];
  documentQueries = [];
  existing = () => json(JSON.stringify({ items: [], page: 0, size: 1, totalItems: 0, totalPages: 0 }));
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
      if (path === "/api/receipts" || path === "/api/openings") {
        (path === "/api/openings" ? openings : writes).push(String(init!.body));
        return write(String(init!.body));
      }
      if (path.startsWith("/api/documents")) {
        documentQueries.push(path);
        return existing();
      }
      if (path === "/api/auth/me") return json(JSON.stringify({ id: 7, role: session.serverRole ?? session.role }));
      if (path === "/api/skus/5") return json(JSON.stringify(sku));
      return json(JSON.stringify({ items: [sku], page: 0, size: 10, totalItems: 1, totalPages: 1 }));
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const mount = (element: React.ReactElement = <OpeningForm />) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {element}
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


const KEY = "si:draft:7:opening";
const stored = (key = KEY) => JSON.parse(sessionStorage.getItem(key)!) as { intent: { requestId: string; unresolved: boolean }; sent?: { body: string; redacted?: boolean }; data: { lines: { unitCost: string }[] } };

describe("form Tồn đầu kỳ", () => {
  it("ghi sổ qua /api/openings, xem trước qua receipt preview, 18 chữ số nguyên văn, không có cờ của phiếu nhập", async () => {
    mount();
    await fill();
    await previewAndPost();
    expect(previews).toHaveLength(1);
    expect(screen.getByRole("region", { name: "Xem trước", hidden: true }).textContent).toContain("123.456.789.012.123.456 ml");
    await confirmDialog();
    expect(writes).toHaveLength(0);
    expect(openings).toHaveLength(1);
    expect(openings[0]).toContain('"enteredQty":123456789012.123456');
    expect(openings[0]).toContain('"unitCost":31.5');
    expect(openings[0]).not.toContain("confirmLargeQuantity");
    expect(openings[0]).not.toContain("expectedOrderId");
    expect(nav.push).toHaveBeenCalledWith("/documents/42");
  });

  it("preview báo số lượng lớn (quy tắc của phiếu nhập): không hiện, không đòi xác nhận, không gửi cờ", async () => {
    previewText = preview(true);
    mount();
    await fill();
    await click("Xem trước");
    await screen.findByRole("region", { name: "Xem trước" });
    expect(screen.queryByText(/Số lượng lớn bất thường/)).toBeNull();
    await click("Ghi sổ");
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).queryByRole("checkbox")).toBeNull();
    expect(within(dialog).getByRole("button", { name: "Ghi sổ" })).toHaveProperty("disabled", false);
    await confirmDialog();
    expect(openings).toHaveLength(1);
    expect(openings[0]).not.toContain("confirmLargeQuantity");
  });

  it("Backend bất ngờ trả CONFIRMATION_REQUIRED cho tồn đầu: hiện lỗi, không tự gửi lại kèm cờ", async () => {
    write = () => json('{"code":"CONFIRMATION_REQUIRED","detail":"Cần xác nhận","items":[]}', 409);
    mount();
    await fill();
    await previewAndPost();
    await confirmDialog();
    expect(screen.getByRole("alert").textContent).toContain("Cần xác nhận");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(openings).toHaveLength(1);
  });

  it("lỗi Backend được hiện, không bị bỏ qua: theo dòng (LOT_CONFLICT) và 403 PERMISSION_DENIED", async () => {
    write = () => json('{"code":"LOT_CONFLICT","detail":"Lô không khớp","errors":[{"field":"lines[0].lotCode","message":"lô đã có"}]}', 409);
    mount();
    await fill();
    await previewAndPost();
    await confirmDialog();
    expect(row().getByText("lô đã có")).toBeTruthy();
    cleanup();
    sessionStorage.clear();
    write = () => json('{"code":"PERMISSION_DENIED","detail":"Chỉ chủ sở hữu hoặc quản lý ghi tồn đầu"}', 403);
    mount();
    await fill();
    await previewAndPost();
    await confirmDialog();
    expect(screen.getByRole("alert").textContent).toContain("Chỉ chủ sở hữu hoặc quản lý ghi tồn đầu");
  });

  it("STAFF: không dựng form, không gọi preview, ghi sổ hay đọc phiếu", async () => {
    session.role = "STAFF";
    mount();
    expect(screen.getByText("Không có quyền truy cập")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Dòng 1" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Xem trước" })).toBeNull();
    await act(async () => void (await Promise.resolve()));
    expect(previews).toHaveLength(0);
    expect(openings).toHaveLength(0);
    expect(documentQueries).toHaveLength(0);
  });

  it("cảnh báo SKU đã có tồn đầu: chỉ hỏi phiếu OPENING đang POSTED; có thì cảnh báo mềm, vẫn ghi được", async () => {
    existing = () => json('{"items":[{"id":9,"type":"OPENING","status":"POSTED","occurredAt":"2026-12-01T08:00:00+07:00"}],"page":0,"size":1,"totalItems":2,"totalPages":2}');
    mount();
    await fill();
    const note = await screen.findByText(/đã có 2 phiếu tồn đầu đang ghi sổ/);
    expect(note.textContent).toContain("#9");
    expect(note.textContent).toContain("cộng thêm");
    expect(documentQueries.every((q) => q.includes("type=OPENING") && q.includes("status=POSTED") && q.includes("skuId=5"))).toBe(true);
    await previewAndPost();
    await confirmDialog();
    expect(openings).toHaveLength(1);
  });

  it("không có phiếu tồn đầu đang ghi sổ hoặc không đọc được: không cảnh báo", async () => {
    mount();
    await fill();
    await waitFor(() => expect(documentQueries.length).toBeGreaterThan(0));
    expect(screen.queryByText(/phiếu tồn đầu đang ghi sổ/)).toBeNull();
    cleanup();
    existing = () => json('{"code":"INTERNAL","detail":"lỗi"}', 500);
    documentQueries.length = 0;
    mount();
    await fill();
    await waitFor(() => expect(documentQueries.length).toBeGreaterThan(0));
    expect(screen.queryByText(/phiếu tồn đầu đang ghi sổ/)).toBeNull();
  });

  it("Nhập kho không hỏi phiếu tồn đầu", async () => {
    mount(<ReceiptForm />);
    await fill();
    await act(async () => void (await Promise.resolve()));
    expect(documentQueries).toHaveLength(0);
  });

  it("nháp Nhập kho và Tồn đầu độc lập: khác khóa, khác requestId, không lẫn nội dung", async () => {
    const receipt = mount(<ReceiptForm />);
    await fill("");
    const receiptId = stored("si:draft:7:receipt").intent.requestId;
    receipt.unmount();

    mount();
    expect(row().getByLabelText("Số lượng")).toHaveProperty("value", "");
    expect(sessionStorage.getItem(KEY)).toBeNull();
    await fill("");
    const openingId = stored().intent.requestId;
    expect(openingId).not.toBe(receiptId);
    expect(stored("si:draft:7:receipt").intent.requestId).toBe(receiptId);
    cleanup();

    mount(<ReceiptForm />);
    expect(row().getByLabelText("Số lượng")).toHaveProperty("value", "123456789012,123456");
    await row().findByLabelText("Hạn dùng");
    await previewAndPost();
    await confirmDialog();
    expect(writes).toHaveLength(1);
    expect(openings).toHaveLength(0);
    expect(JSON.parse(writes[0]!).requestId).toBe(receiptId);
    // Tồn đầu còn nguyên nháp riêng.
    expect(stored().intent.requestId).toBe(openingId);
  });

  it("mất phản hồi: khóa form, mở lại trang gửi lại đúng thân cũ tới /api/openings, cùng requestId", async () => {
    write = () => Promise.reject(new TypeError("mất mạng"));
    const first = mount();
    await fill();
    await previewAndPost();
    await confirmDialog();
    expect(screen.getByRole("region", { name: "Chưa rõ kết quả" })).toBeTruthy();
    first.unmount();
    write = () => json('{"id":44}', 200);
    mount();
    await click("Gửi lại đúng nội dung cũ");
    expect(openings).toHaveLength(2);
    expect(openings[1]).toBe(openings[0]);
    expect(writes).toHaveLength(0);
    expect(nav.push).toHaveBeenCalledWith("/documents/44");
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
    expect(openings).toHaveLength(1);
  });

  it("hạ xuống STAFF khi chưa rõ: gỡ giá khỏi mọi nháp liên quan, giữ requestId, không gửi lại, không bỏ", async () => {
    // Nháp Nhập kho chưa gửi có giá + nháp Tồn đầu chưa rõ kết quả có giá.
    const receipt = mount(<ReceiptForm />);
    await fill("12,5");
    receipt.unmount();
    write = () => Promise.reject(new TypeError("mất mạng"));
    const opening = mount();
    await fill();
    await previewAndPost();
    await confirmDialog();
    opening.unmount();
    const before = stored();
    expect(before.sent!.body).toContain('"unitCost":31.5');
    expect(sessionStorage.getItem("si:draft:7:receipt")).toContain("12,5");

    session.role = "STAFF";
    mount();
    await waitFor(() => expect(stored().sent!.redacted).toBe(true));
    const raw = sessionStorage.getItem(KEY)!;
    expect(raw).not.toContain("31.5");
    expect(raw).not.toContain("31,5");
    const after = stored();
    expect(after.intent.requestId).toBe(before.intent.requestId);
    expect(after.intent.unresolved).toBe(true);
    expect(after.sent!.body).toBe(before.sent!.body.replace(',"unitCost":31.5', ""));
    expect(sessionStorage.getItem("si:draft:7:receipt")).not.toContain("12,5");
    expect(screen.getByRole("status").textContent).toContain(before.intent.requestId);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(openings).toHaveLength(1);
  });

  it("MANAGER chưa gửi mà đang ở trang Nhập kho sau khi bị hạ: nháp Tồn đầu cũng bị gỡ giá", async () => {
    const opening = mount();
    await fill("12,5");
    opening.unmount();
    expect(sessionStorage.getItem(KEY)).toContain("12,5");
    session.role = "STAFF";
    mount(<ReceiptForm />);
    await waitFor(() => expect(sessionStorage.getItem(KEY)).not.toContain("12,5"));
    expect(stored().data.lines[0]!.unitCost).toBe("");
  });
});
