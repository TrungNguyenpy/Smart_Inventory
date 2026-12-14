import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChangePasswordForm } from "@/components/auth/change-password-form";
import { LoginForm } from "@/components/auth/login-form";
import { SessionProvider } from "@/components/session/session-provider";
import { hardNavigate } from "@/lib/navigate";

vi.mock("@/lib/navigate", () => ({ hardNavigate: vi.fn() }));

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.mocked(hardNavigate).mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const problem = (status: number, body: object, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/problem+json", ...headers } });

function type(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

async function submit(name: string) {
  await act(async () => {
    fireEvent.submit(screen.getByRole("button", { name }).closest("form")!);
  });
}

describe("LoginForm", () => {
  it("dùng method post để mật khẩu không lên URL", () => {
    const { container } = render(<LoginForm />);
    expect(container.querySelector("form")!.getAttribute("method")).toBe("post");
  });

  it("đăng nhập đúng thì tải lại trang chủ", async () => {
    fetchMock.mockResolvedValue(Response.json({ user: { id: 7 } }));
    render(<LoginForm />);
    type("Tên đăng nhập", "owner");
    type("Mật khẩu", "mat-khau-du-dai");
    await submit("Đăng nhập");
    expect(fetchMock.mock.calls[0]![0]).toBe("/bff/session/login");
    expect(hardNavigate).toHaveBeenCalledWith("/");
  });

  it("429 đếm ngược, khóa nút và mở lại khi hết giờ", async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValue(
      problem(429, { code: "LOGIN_THROTTLED", detail: "Thử lại sau.", requestId: "corr-0001" }, { "Retry-After": "2" }),
    );
    render(<LoginForm />);
    await submit("Đăng nhập");
    expect(screen.getByRole("status").textContent).toBe("Thử lại sau 0:02");
    expect(screen.getByRole("button", { name: "Đăng nhập" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("alert").textContent).toContain("corr-0001");
    await act(async () => vi.advanceTimersByTime(1000));
    await act(async () => vi.advanceTimersByTime(1000));
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("button", { name: "Đăng nhập" })).toHaveProperty("disabled", false);
  });
});

describe("ChangePasswordForm", () => {
  const me = () => Response.json({ id: 7, username: "owner", fullName: "Chủ kho", role: "OWNER" });

  async function open() {
    render(
      <SessionProvider>
        <ChangePasswordForm />
      </SessionProvider>,
    );
    await screen.findByLabelText("Mật khẩu hiện tại");
    type("Mật khẩu hiện tại", "mat-khau-cu-123");
    type("Mật khẩu mới", "mat-khau-moi-123");
    type("Nhập lại mật khẩu mới", "mat-khau-moi-123");
  }

  it("gửi kèm ID người dùng và gắn lỗi mật khẩu hiện tại vào đúng ô", async () => {
    fetchMock.mockResolvedValueOnce(me()).mockResolvedValueOnce(
      problem(422, { code: "INVALID_CURRENT_PASSWORD", detail: "Mật khẩu hiện tại không đúng." }),
    );
    await open();
    await submit("Đổi mật khẩu");
    expect((fetchMock.mock.calls[1]![1]!.headers as Record<string, string>)["X-SI-User"]).toBe("7");
    expect(screen.getByLabelText("Mật khẩu hiện tại").getAttribute("aria-invalid")).toBe("true");
  });

  it("gắn errors[] theo trường", async () => {
    fetchMock.mockResolvedValueOnce(me()).mockResolvedValueOnce(
      problem(422, { code: "VALIDATION_FAILED", detail: "Sai.", errors: [{ field: "newPassword", message: "quá ngắn" }] }),
    );
    await open();
    await submit("Đổi mật khẩu");
    expect(screen.getByText("quá ngắn")).toBeTruthy();
  });

  it("hết phiên: hiện hộp đăng nhập lại, không để dòng lỗi trong form", async () => {
    fetchMock.mockResolvedValueOnce(me()).mockResolvedValueOnce(problem(401, { code: "UNAUTHENTICATED", detail: "Phiên đã hết." }));
    await open();
    await submit("Đổi mật khẩu");
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.queryByText("Phiên đã hết.")).toBeNull();
  });

  it("không gửi khi nhập lại không khớp", async () => {
    fetchMock.mockResolvedValueOnce(me());
    await open();
    type("Nhập lại mật khẩu mới", "khac-hoan-toan");
    await submit("Đổi mật khẩu");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
