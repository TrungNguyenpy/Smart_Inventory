import { useQuery, useQueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionProvider, useSession } from "@/components/session/session-provider";
import { apiFetch } from "@/lib/api";

vi.mock("@/lib/navigate", () => ({ hardNavigate: vi.fn() }));

/** Q13c: vai trò của chính tài khoản đổi (ví dụ MANAGER thành STAFF) thì dữ liệu theo quyền cũ không được nằm lại. */
type Stock = { items: { unitCost?: number }[] };
let role: "MANAGER" | "STAFF";
let stock: () => Response | Promise<Response>;
let stockCalls: number;

beforeEach(() => {
  role = "MANAGER";
  stockCalls = 0;
  stock = () => Response.json({ items: [{ unitCost: 31.5 }] });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      if (input === "/api/auth/me") return Response.json({ id: 7, username: "u", fullName: "U", role });
      stockCalls += 1;
      return stock();
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

function Page() {
  const { user } = useSession();
  const client = useQueryClient();
  const data = useQuery({ queryKey: ["inventory", "stock"], queryFn: () => apiFetch<Stock>("/api/inventory/stock") });
  const cost = data.data?.items[0]?.unitCost;
  return (
    <div>
      <p>Vai trò: {user.role}</p>
      <p>Giá nhập: {cost === undefined ? "không có" : cost}</p>
      <button onClick={() => void client.invalidateQueries({ queryKey: ["me"] })}>Tải lại quyền</button>
    </div>
  );
}

const open = () =>
  render(
    <SessionProvider>
      <Page />
    </SessionProvider>,
  );

describe("vai trò đổi giữa phiên", () => {
  it("MANAGER thành STAFF: bỏ cache giá nhập, tải lại theo quyền mới", async () => {
    open();
    await screen.findByText("Giá nhập: 31.5");

    role = "STAFF";
    stock = () => Response.json({ items: [{}] });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Tải lại quyền" })));

    await screen.findByText("Vai trò: STAFF");
    await screen.findByText("Giá nhập: không có");
    expect(stockCalls).toBe(2);
  });

  it("phản hồi đang bay của quyền cũ không ghi lại cache", async () => {
    let releaseOld!: (response: Response) => void;
    stock = () => new Promise<Response>((resolve) => (releaseOld = resolve));
    open();
    await screen.findByText("Vai trò: MANAGER");
    await waitFor(() => expect(stockCalls).toBe(1));

    role = "STAFF";
    stock = () => Response.json({ items: [{}] });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Tải lại quyền" })));
    await screen.findByText("Giá nhập: không có");

    await act(async () => releaseOld(Response.json({ items: [{ unitCost: 31.5 }] })));
    expect(screen.getByText("Giá nhập: không có")).toBeTruthy();
    expect(screen.queryByText("Giá nhập: 31.5")).toBeNull();
  });

  it("vai trò không đổi thì không tải lại dữ liệu", async () => {
    open();
    await screen.findByText("Giá nhập: 31.5");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Tải lại quyền" })));
    await screen.findByText("Vai trò: MANAGER");
    expect(stockCalls).toBe(1);
  });
});
