import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionProvider, useSession } from "@/components/session/session-provider";
import { apiFetch } from "@/lib/api";
import { saveDraft, listDraftForms } from "@/lib/draft-store";
import { hardNavigate } from "@/lib/navigate";
import { announceSession } from "@/lib/session-channel";
import { StaleSessionError, advanceSessionEpoch } from "@/lib/session-events";
import { newIntent } from "@/lib/write-intent";

vi.mock("@/lib/navigate", () => ({ hardNavigate: vi.fn() }));

const owner = { id: 7, username: "owner", fullName: "Chủ kho", role: "OWNER" };
const staff = { id: 9, username: "staff1", fullName: "Nhân viên 1", role: "STAFF" };
const unauthenticated = () =>
  new Response(JSON.stringify({ code: "UNAUTHENTICATED", detail: "Phiên đã hết." }), { status: 401 });

/** Máy chủ giả theo đường dẫn; test đổi `me` để mô phỏng hết phiên hay đổi người. */
let me: () => Response;
let login: () => Response;
let other: () => Response;
const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
  const path = String(input);
  if (path === "/api/auth/me") return me();
  if (path === "/bff/session/login") return login();
  if (path === "/bff/session/logout") return new Response(null, { status: 204 });
  return other();
});

beforeEach(() => {
  me = () => Response.json(owner);
  login = () => Response.json({ user: owner });
  other = () => Response.json({});
  fetchMock.mockClear();
  vi.mocked(hardNavigate).mockReset();
  vi.stubGlobal("fetch", fetchMock);
  sessionStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

function Page() {
  const { user, logout } = useSession();
  return (
    <div>
      <p>Trang của {user.username}</p>
      <input aria-label="Đang gõ" />
      <button onClick={() => void apiFetch("/api/skus").catch(() => {})}>Tải</button>
      <button onClick={() => void logout()}>Thoát</button>
    </div>
  );
}

async function open() {
  render(
    <SessionProvider>
      <Page />
    </SessionProvider>,
  );
  await screen.findByText("Trang của owner");
}

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("hết phiên", () => {
  it("chưa từng đăng nhập thì sang màn đăng nhập, không hiện trang", async () => {
    me = unauthenticated;
    render(
      <SessionProvider>
        <Page />
      </SessionProvider>,
    );
    await waitFor(() => expect(hardNavigate).toHaveBeenCalledWith("/login"));
    expect(screen.queryByText(/Trang của/)).toBeNull();
  });

  it("đang làm dở thì hiện hộp đăng nhập lại và giữ nội dung đã gõ", async () => {
    await open();
    fireEvent.change(screen.getByLabelText("Đang gõ"), { target: { value: "12 thùng" } });
    other = unauthenticated;
    click("Tải");
    expect(await screen.findByRole("dialog")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Mật khẩu"), { target: { value: "mat-khau-du-dai" } });
    await act(async () => fireEvent.submit(screen.getByRole("dialog").querySelector("form")!));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByLabelText<HTMLInputElement>("Đang gõ").value).toBe("12 thùng");
    const loginCall = fetchMock.mock.calls.find(([path]) => path === "/bff/session/login") as unknown as [string, RequestInit];
    expect(JSON.parse(loginCall[1].body as string).username).toBe("owner");
    expect(hardNavigate).not.toHaveBeenCalled();
  });
});

describe("đổi tài khoản và nhiều tab", () => {
  it("tab khác đăng nhập người khác thì gỡ dữ liệu cũ khỏi trang", async () => {
    await open();
    act(() => announceSession({ type: "login", userId: staff.id }));
    expect(await screen.findByText("Tài khoản trên trình duyệt đã đổi")).toBeTruthy();
    expect(screen.queryByText("Trang của owner")).toBeNull();
    click("Tải lại trang");
    expect(hardNavigate).toHaveBeenCalledWith("/");
  });

  it("Backend trả SESSION_CHANGED cũng gỡ dữ liệu cũ", async () => {
    await open();
    other = () => new Response(JSON.stringify({ code: "SESSION_CHANGED" }), { status: 409 });
    click("Tải");
    expect(await screen.findByText("Tài khoản trên trình duyệt đã đổi")).toBeTruthy();
  });

  it("tab khác đăng xuất thì về màn đăng nhập", async () => {
    await open();
    act(() => announceSession({ type: "logout" }));
    await waitFor(() => expect(hardNavigate).toHaveBeenCalledWith("/login"));
  });

  it("đăng xuất xóa nháp của mình, không đụng nháp của người khác", async () => {
    await open();
    saveDraft(owner.id, "receipt", {}, newIntent());
    saveDraft(staff.id, "receipt", {}, newIntent());
    click("Thoát");
    await waitFor(() => expect(hardNavigate).toHaveBeenCalledWith("/login"));
    expect(listDraftForms(owner.id)).toEqual([]);
    expect(listDraftForms(staff.id)).toEqual(["receipt"]);
  });

  it("phản hồi về muộn của phiên cũ bị bỏ", async () => {
    let release!: (response: Response) => void;
    vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => (release = resolve)));
    const pending = apiFetch("/api/skus");
    advanceSessionEpoch();
    release(Response.json({ secret: "dữ liệu người cũ" }));
    await expect(pending).rejects.toBeInstanceOf(StaleSessionError);
  });
});
