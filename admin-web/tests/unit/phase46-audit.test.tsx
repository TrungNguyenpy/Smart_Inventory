import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuditListPage } from "@/components/audit/audit-list";
import { ACTION_LABELS, actionLabel, detailText, entityHref, entityTypeLabel, isEntityId } from "@/lib/audit-logs";
import type { Role } from "@/lib/auth";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), query: "" }));
const session = vi.hoisted(() => ({ role: "OWNER" as Role }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/audit-logs",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ user: { id: 7, username: "u", fullName: "U", role: session.role }, logout: vi.fn() }),
}));

const log = (over: Record<string, unknown> = {}) => ({
  id: 100, actor: { id: 3, fullName: "Quản lý A" }, action: "POST", entityType: "document", entityId: 42,
  detail: { docType: "RECEIPT", lines: 2 }, createdAt: "2026-12-19T10:30:00+07:00", ...over,
});
const page = (items: unknown[]) => ({ items, page: 0, size: 20, totalItems: items.length, totalPages: items.length ? 1 : 0 });

let paths: string[];
let respond: (path: string) => Response;
beforeEach(() => {
  paths = [];
  nav.query = "";
  session.role = "OWNER";
  respond = () => Response.json(page([log(), log({ id: 101, entityType: "expected_order", entityId: 9, action: "EXPECTED_ORDER_CLOSE", detail: null }), log({ id: 102, action: "WEIRD_ACTION", entityType: "other", entityId: 1 })]));
  vi.stubGlobal("fetch", vi.fn(async (input: string) => (paths.push(input), respond(input))));
});
afterEach(() => {
  nav.push.mockReset();
  nav.replace.mockReset();
  vi.unstubAllGlobals();
});
const show = (node: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>);

describe("nhật ký thao tác", () => {
  it("hiện thời điểm giờ Việt Nam, nhãn hành động, liên kết tới chứng từ; mã lạ vẫn hiện nguyên", async () => {
    show(<AuditListPage />);
    const table = await screen.findByRole("table", { name: "Nhật ký thao tác" });
    expect((await within(table).findAllByText("19/12/2026 10:30", { exact: false })).length).toBeGreaterThan(0);
    expect(within(table).getByText("Ghi sổ")).toBeTruthy();
    expect(within(table).getByText("Đóng đơn đặt")).toBeTruthy();
    expect(within(table).getByRole("link", { name: "#42" }).getAttribute("href")).toBe("/documents/42");
    expect(within(table).queryByRole("link", { name: "#9" })).toBeNull(); // đơn đặt chưa có trang chi tiết
    expect(within(table).getByText("WEIRD_ACTION", { selector: "span.font-mono" })).toBeTruthy();
  });

  it("chỉ đọc: không có nút ghi, sửa hay xóa", async () => {
    show(<AuditListPage />);
    await screen.findByText("Quản lý A", { selector: "button" }, { timeout: 2000 }).catch(() => undefined);
    await screen.findAllByRole("button", { name: /Xem chi tiết dòng nhật ký/ });
    for (const name of [/xóa/i, /sửa/i, /xuất/i, /ghi nhận/i]) expect(screen.queryByRole("button", { name })).toBeNull();
  });

  it("bộ lọc trên URL đi thẳng vào truy vấn", async () => {
    nav.query = "from=2026-12-01&to=2026-12-19&actorId=3&action=POST&entityType=document&entityId=42";
    show(<AuditListPage />);
    await screen.findByRole("table", { name: "Nhật ký thao tác" });
    await waitFor(() => expect(paths.some((path) => path.startsWith("/api/audit-logs"))).toBe(true));
    const params = new URL(paths.find((path) => path.startsWith("/api/audit-logs"))!, "http://x").searchParams;
    expect(Object.fromEntries(params)).toEqual({ from: "2026-12-01", to: "2026-12-19", actorId: "3", action: "POST", entityType: "document", entityId: "42", page: "0" });
  });

  it("bấm tên người thực hiện để lọc theo người đó", async () => {
    show(<AuditListPage />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Quản lý A" }))[0]!);
    expect(nav.replace).toHaveBeenCalledWith("/audit-logs?actorId=3", { scroll: false });
  });

  it("mã đối tượng sai dạng, hoặc khoảng ngày ngược: báo lỗi, không gọi API", async () => {
    nav.query = "entityId=abc";
    const first = show(<AuditListPage />);
    await screen.findByText(/phải là số nguyên dương/);
    expect(paths).toHaveLength(0);
    first.unmount();
    nav.query = "from=2026-12-19&to=2026-12-01";
    show(<AuditListPage />);
    await screen.findByText("Bộ lọc chưa hợp lệ");
    expect(paths).toHaveLength(0);
  });

  it("xem chi tiết mở hộp thoại với JSON; dòng không có chi tiết thì không có nút", async () => {
    show(<AuditListPage />);
    const buttons = await screen.findAllByRole("button", { name: /Xem chi tiết dòng nhật ký/ });
    expect(buttons).toHaveLength(2); // dòng 101 có detail null
    fireEvent.click(buttons[0]!);
    const pre = await screen.findByLabelText("Chi tiết nhật ký");
    expect(pre.textContent).toContain('"docType": "RECEIPT"');
  });

  it("STAFF: không có quyền, không gửi request nào", () => {
    session.role = "STAFF";
    show(<AuditListPage />);
    expect(screen.getByText("Không có quyền truy cập")).toBeTruthy();
    expect(paths).toHaveLength(0);
  });

  it("422 từ Backend hiện lỗi, không hiện 'chưa có nhật ký'", async () => {
    respond = () => Response.json({ code: "VALIDATION_FAILED", detail: "Tham số không hợp lệ." }, { status: 422 });
    show(<AuditListPage />);
    await screen.findByText("Tham số không hợp lệ.");
    expect(screen.queryByText("Chưa có nhật ký")).toBeNull();
  });
});

describe("hàm nhật ký", () => {
  it("nhãn và liên kết", () => {
    expect(actionLabel("EXPECTED_ORDER_CREATE")).toBe("Tạo đơn đã đặt");
    expect(actionLabel("NEW_THING")).toBe("NEW_THING");
    expect(entityTypeLabel("expected_order")).toBe("Đơn đã đặt");
    expect(Object.keys(ACTION_LABELS)).toHaveLength(19); // đủ 19 hành động của docs/28 mục 7
    expect(entityHref({ entityType: "SKU", entityId: 4 }, "MANAGER")).toBe("/skus/4");
    expect(entityHref({ entityType: "USER", entityId: 4 }, "MANAGER")).toBeNull();
    expect(entityHref({ entityType: "USER", entityId: 4 }, "OWNER")).toBe("/users/4");
    expect(entityHref({ entityType: "document", entityId: 1234567890123456 }, "OWNER")).toBeNull(); // route chi tiết tối đa 15 chữ số
  });
  it("mã đối tượng và chi tiết", () => {
    expect([isEntityId("42"), isEntityId("0"), isEntityId("-1"), isEntityId("4a"), isEntityId("")]).toEqual([true, false, false, false, false]);
    expect(detailText(null)).toBeNull();
    expect(detailText({ a: 1 })).toBe('{\n  "a": 1\n}');
  });
});
