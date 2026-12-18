import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentView } from "@/components/documents/document-detail";
import type { Role } from "@/lib/auth";
import { cancelAction, reasonProblem } from "@/lib/document-cancel";
import type { DocStatus, DocumentDetail } from "@/lib/documents";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
const session = vi.hoisted(() => ({ id: 1, role: "OWNER" as Role }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/documents/50",
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ user: { id: session.id, username: "u", fullName: "U", role: session.role }, logout: vi.fn() }),
}));

// Dữ liệu dưới đây chỉ dùng trong test.
const author = { id: 2, fullName: "Trần Quản Lý" };
const base: DocumentDetail = {
  id: 50, type: "REVERSAL", status: "DRAFT", locationCode: "MAIN", occurredAt: "2026-12-18T03:00:00Z", createdAt: "2026-12-18T03:00:00Z",
  createdBy: author, postedAt: null, reason: "Nhập nhầm", postedBy: null, reversesDocumentId: 41, reversal: null, decision: null,
  lines: [], movements: [], warnings: [],
};
const original: DocumentDetail = { ...base, id: 41, type: "RECEIPT", status: "POSTED", reversesDocumentId: null, reason: null };

type Call = { path: string; method: string; body: string | undefined; headers: Record<string, string> };
let calls: Call[] = [];
let current: DocumentDetail;
/** Cách Backend trả lời `POST .../cancel`: lần lượt từng phần tử (phần tử cuối lặp lại). */
let cancelReplies: (() => Response)[];
/** Có giá trị thì `GET /api/documents/50` chờ tới khi gọi (mô phỏng mạng chậm lúc phiếu được tải lại). */
let holdDocument: Promise<void> | null = null;

function stubBackend() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = input.split("?")[0]!;
      calls.push({ path, method: init?.method ?? "GET", body: init?.body as string | undefined, headers: (init?.headers ?? {}) as Record<string, string> });
      if (path === "/api/documents/50/cancel") {
        const next = cancelReplies.length > 1 ? cancelReplies.shift()! : cancelReplies[0]!;
        return next();
      }
      if (path === "/api/documents/50") {
        if (holdDocument) await holdDocument;
        return new Response(JSON.stringify(current), { headers: { "Content-Type": "application/json" } });
      }
      if (path === "/api/documents/41") return new Response(JSON.stringify(original), { headers: { "Content-Type": "application/json" } });
      return Response.json({ code: "NOT_FOUND", detail: "Không tìm thấy." }, { status: 404 });
    }),
  );
}

const ok = () => {
  current = { ...current, status: "CANCELLED" };
  return Response.json({ id: 50, status: "CANCELLED" });
};
const problem = (status: number, code: string, detail: string, errors?: { field: string; message: string }[]) => () =>
  Response.json({ status, code, title: code, detail, errors }, { status, headers: { "Content-Type": "application/problem+json" } });
const lost = () => {
  throw new TypeError("Failed to fetch");
};

let client: QueryClient;
function show(doc: Partial<DocumentDetail> = {}) {
  current = { ...base, ...doc };
  stubBackend();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <DocumentView documentId={50} />
    </QueryClientProvider>,
  );
}

const posts = () => calls.filter((call) => call.method === "POST");
const reasonBox = () => screen.getByRole("textbox", { name: /Lý do/ }) as HTMLInputElement;
const dialog = () => screen.getByRole("dialog");

async function openDialog(label: string) {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: label }));
  return user;
}

beforeEach(() => {
  calls = [];
  holdDocument = null;
  cancelReplies = [ok];
  session.id = 1;
  session.role = "OWNER";
});
afterEach(() => {
  vi.unstubAllGlobals();
  nav.push.mockReset();
});

describe("reasonProblem", () => {
  it("chấp nhận 3-200 ký tự sau khi cắt khoảng trắng, từ chối ngoài khoảng đó", () => {
    expect(reasonProblem("")).toMatch(/Bắt buộc/);
    expect(reasonProblem("   ")).toMatch(/Bắt buộc/);
    expect(reasonProblem("ab")).toMatch(/tối thiểu 3/);
    expect(reasonProblem("  ab  ")).toMatch(/tối thiểu 3/);
    expect(reasonProblem("abc")).toBeNull();
    expect(reasonProblem(`  ${"x".repeat(200)}  `)).toBeNull();
    expect(reasonProblem("x".repeat(201))).toMatch(/tối đa 200/);
  });
});

describe("cancelAction: ai thấy hành động nào", () => {
  const draft = (type: DocumentDetail["type"], createdBy = 2, status: DocStatus = "DRAFT") => ({ type, status, createdBy: { id: createdBy } });
  it("yêu cầu đảo: người yêu cầu thấy Rút yêu cầu, người khác có quyền thấy Từ chối", () => {
    expect(cancelAction(draft("REVERSAL"), { id: 2, role: "MANAGER" })?.label).toBe("Rút yêu cầu");
    expect(cancelAction(draft("REVERSAL"), { id: 2, role: "OWNER" })?.label).toBe("Rút yêu cầu");
    expect(cancelAction(draft("REVERSAL"), { id: 1, role: "OWNER" })?.label).toBe("Từ chối");
    expect(cancelAction(draft("REVERSAL"), { id: 3, role: "MANAGER" })?.label).toBe("Từ chối");
  });
  it("đợt kiểm kê: người tạo hoặc OWNER/MANAGER, STAFF khác thì không", () => {
    expect(cancelAction(draft("STOCKTAKE"), { id: 1, role: "OWNER" })?.label).toBe("Hủy đợt kiểm kê");
    expect(cancelAction(draft("STOCKTAKE"), { id: 3, role: "MANAGER" })?.label).toBe("Hủy đợt kiểm kê");
    expect(cancelAction(draft("STOCKTAKE"), { id: 2, role: "STAFF" })?.label).toBe("Hủy đợt kiểm kê");
    expect(cancelAction(draft("STOCKTAKE"), { id: 9, role: "STAFF" })).toBeNull();
    expect(cancelAction(draft("REVERSAL"), { id: 9, role: "STAFF" })).toBeNull();
  });
  it("không có hành động với phiếu không phải nháp hoặc loại không có nháp", () => {
    for (const status of ["POSTED", "REVERSED", "CANCELLED"] as const) {
      expect(cancelAction(draft("REVERSAL", 2, status), { id: 1, role: "OWNER" })).toBeNull();
      expect(cancelAction(draft("STOCKTAKE", 2, status), { id: 1, role: "OWNER" })).toBeNull();
    }
    for (const type of ["RECEIPT", "ISSUE", "WASTE", "OPENING"] as const) expect(cancelAction(draft(type), { id: 1, role: "OWNER" })).toBeNull();
  });
});

describe("nút hủy trên trang chi tiết chứng từ", () => {
  it("OWNER thấy Từ chối với yêu cầu đảo của người khác", async () => {
    show();
    expect(await screen.findByRole("button", { name: "Từ chối" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Rút yêu cầu" })).toBeNull();
  });

  it("người yêu cầu thấy Rút yêu cầu, không thấy Từ chối", async () => {
    session.id = 2;
    session.role = "MANAGER";
    show();
    expect(await screen.findByRole("button", { name: "Rút yêu cầu" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Từ chối" })).toBeNull();
  });

  it("STAFF không phải người tạo không có nút; STAFF là người tạo đợt kiểm kê thì có", async () => {
    session.id = 9;
    session.role = "STAFF";
    const first = show();
    await screen.findByRole("heading", { name: /Chứng từ #50/, hidden: true });
    expect(screen.queryByRole("button", { name: /Từ chối|Rút yêu cầu|Hủy đợt/ })).toBeNull();
    first.unmount();

    session.id = 2;
    show({ type: "STOCKTAKE" });
    expect(await screen.findByRole("button", { name: "Hủy đợt kiểm kê" })).toBeTruthy();
  });

  it("phiếu đã ghi sổ hoặc đã hủy không có nút", async () => {
    show({ status: "CANCELLED" });
    await screen.findByRole("heading", { name: /Chứng từ #50/, hidden: true });
    expect(screen.queryByRole("button", { name: /Từ chối|Rút yêu cầu|Hủy đợt/ })).toBeNull();
  });
});

describe("hộp thoại hủy", () => {
  it("lý do quá ngắn: báo lỗi ở ô, không gửi gì", async () => {
    show();
    const user = await openDialog("Từ chối");
    await user.type(reasonBox(), "ab");
    await user.click(within(dialog()).getByRole("button", { name: "Từ chối yêu cầu" }));
    expect(await screen.findByText(/tối thiểu 3/)).toBeTruthy();
    expect(posts()).toHaveLength(0);
  });

  it("thành công: gửi đúng lý do đã cắt khoảng trắng kèm ID người thao tác, đóng hộp thoại, đọc lại phiếu", async () => {
    show();
    const user = await openDialog("Từ chối");
    await user.type(reasonBox(), "  Không cần đảo nữa  ");
    await user.click(within(dialog()).getByRole("button", { name: "Từ chối yêu cầu" }));

    expect((await screen.findByRole("status")).textContent).toContain("Đã từ chối yêu cầu đảo.");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(posts()).toHaveLength(1);
    expect(posts()[0]!.path).toBe("/api/documents/50/cancel");
    expect(JSON.parse(posts()[0]!.body!)).toEqual({ reason: "Không cần đảo nữa" });
    expect(posts()[0]!.headers["X-SI-User"]).toBe("1");
    // Sau khi hủy, phiếu được đọc lại: hết nút, hiện trạng thái Đã hủy.
    await waitFor(() => expect(screen.queryByRole("button", { name: "Từ chối" })).toBeNull());
    expect(calls.filter((call) => call.path === "/api/documents/50" && call.method === "GET").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("Đã hủy").length).toBeGreaterThan(0);
  });

  it("bấm gửi hai lần liên tiếp chỉ ghi một request", async () => {
    let release: (value: Response) => void = () => undefined;
    cancelReplies = [() => new Promise<Response>((resolve) => (release = resolve)) as unknown as Response];
    show();
    const user = await openDialog("Từ chối");
    await user.type(reasonBox(), "Không cần đảo nữa");
    const confirm = within(dialog()).getByRole("button", { name: "Từ chối yêu cầu" });
    await user.click(confirm);
    await user.click(confirm);
    await user.keyboard("{Enter}");
    expect(posts()).toHaveLength(1);
    expect(reasonBox().disabled).toBe(true);
    release(ok());
    await screen.findByRole("status");
    expect(posts()).toHaveLength(1);
  });

  it("409 STATE_CONFLICT (đã được duyệt trong lúc mở hộp thoại): báo lỗi, giữ hộp thoại, đọc lại phiếu", async () => {
    cancelReplies = [problem(409, "STATE_CONFLICT", "Phiếu không còn ở trạng thái nháp.")];
    show();
    const user = await openDialog("Từ chối");
    await user.type(reasonBox(), "Không cần đảo nữa");
    const before = calls.filter((call) => call.method === "GET").length;
    current = { ...current, status: "POSTED", postedAt: "2026-12-18T04:00:00Z" };
    await user.click(within(dialog()).getByRole("button", { name: "Từ chối yêu cầu" }));

    expect(await within(dialog()).findByText("Phiếu không còn ở trạng thái nháp.")).toBeTruthy();
    expect(reasonBox().value).toBe("Không cần đảo nữa");
    await waitFor(() => expect(calls.filter((call) => call.method === "GET").length).toBeGreaterThan(before));
    // Phiếu đã POSTED nên nút biến mất; người dùng vẫn thấy lỗi trong hộp thoại cho tới khi đóng.
    expect(posts()).toHaveLength(1);
  });

  it("422 theo trường `reason` hiện ngay dưới ô lý do", async () => {
    cancelReplies = [problem(422, "VALIDATION_FAILED", "Dữ liệu không hợp lệ.", [{ field: "reason", message: "dài 3-200 ký tự" }])];
    show();
    const user = await openDialog("Từ chối");
    await user.type(reasonBox(), "Không cần đảo nữa");
    await user.click(within(dialog()).getByRole("button", { name: "Từ chối yêu cầu" }));
    expect(await within(dialog()).findByText("dài 3-200 ký tự")).toBeTruthy();
    expect(reasonBox().disabled).toBe(false);
  });

  it("403 PERMISSION_DENIED (mất quyền giữa chừng): báo lỗi và làm mới vai trò", async () => {
    cancelReplies = [problem(403, "PERMISSION_DENIED", "Bạn không có quyền hủy phiếu này.")];
    show();
    const spy = vi.spyOn(client, "invalidateQueries");
    const user = await openDialog("Từ chối");
    await user.type(reasonBox(), "Không cần đảo nữa");
    await user.click(within(dialog()).getByRole("button", { name: "Từ chối yêu cầu" }));
    expect(await within(dialog()).findByText("Bạn không có quyền hủy phiếu này.")).toBeTruthy();
    expect(spy.mock.calls.some(([filters]) => JSON.stringify(filters?.queryKey) === JSON.stringify(["me"]))).toBe(true);
  });

  it("mất phản hồi: khóa ô, Kiểm tra thấy phiếu đã hủy thì kết thúc, không gửi lại", async () => {
    cancelReplies = [lost];
    show();
    const user = await openDialog("Từ chối");
    await user.type(reasonBox(), "Không cần đảo nữa");
    await user.click(within(dialog()).getByRole("button", { name: "Từ chối yêu cầu" }));
    expect(await within(dialog()).findByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeTruthy();
    expect(reasonBox().disabled).toBe(true);
    expect(within(dialog()).queryByRole("button", { name: "Gửi lại" })).toBeNull();

    current = { ...current, status: "CANCELLED" }; // Backend đã ghi dù trình duyệt không nhận được phản hồi
    await user.click(within(dialog()).getByRole("button", { name: "Kiểm tra" }));
    expect((await screen.findByRole("status")).textContent).toContain("Đã từ chối yêu cầu đảo.");
    expect(posts()).toHaveLength(1);
  });

  it("mất phản hồi, kiểm tra thấy vẫn là nháp: chỉ khi đó mới cho Gửi lại, đúng lý do đã gửi", async () => {
    cancelReplies = [lost, ok];
    show();
    const user = await openDialog("Từ chối");
    await user.type(reasonBox(), "Không cần đảo nữa");
    await user.click(within(dialog()).getByRole("button", { name: "Từ chối yêu cầu" }));
    await within(dialog()).findByText("Chưa biết thao tác đã được thực hiện hay chưa");
    await user.click(within(dialog()).getByRole("button", { name: "Kiểm tra" }));
    await user.click(await within(dialog()).findByRole("button", { name: "Gửi lại" }));

    expect((await screen.findByRole("status")).textContent).toContain("Đã từ chối yêu cầu đảo.");
    expect(posts()).toHaveLength(2);
    expect(posts()[1]!.body).toBe(posts()[0]!.body);
  });

  it("mất phản hồi, kiểm tra thấy phiếu đã được duyệt: không cho gửi lại", async () => {
    cancelReplies = [lost];
    show();
    const user = await openDialog("Từ chối");
    await user.type(reasonBox(), "Không cần đảo nữa");
    await user.click(within(dialog()).getByRole("button", { name: "Từ chối yêu cầu" }));
    await within(dialog()).findByText("Chưa biết thao tác đã được thực hiện hay chưa");
    current = { ...current, status: "POSTED" };
    await user.click(within(dialog()).getByRole("button", { name: "Kiểm tra" }));
    expect(await within(dialog()).findByText(/không còn là nháp/)).toBeTruthy();
    expect(within(dialog()).queryByRole("button", { name: "Gửi lại" })).toBeNull();
    expect(posts()).toHaveLength(1);
  });

  it("đợt kiểm kê: nhãn và lời cảnh báo nói rõ tồn kho không đổi và SKU được giải phóng", async () => {
    show({ type: "STOCKTAKE", reversesDocumentId: null });
    await openDialog("Hủy đợt kiểm kê");
    expect(dialog().textContent).toContain("không điều chỉnh tồn kho");
    expect(dialog().textContent).toContain("giải phóng");
  });

  it("vai trò đổi giữa chừng (mọi query bị đặt lại): hộp thoại và lý do đang gõ vẫn còn", async () => {
    show();
    const user = await openDialog("Từ chối");
    await user.type(reasonBox(), "Đang gõ dở");
    // Giống `discardRoleScopedData` của SessionProvider: phần đọc phiếu quay về "Đang tải" cho tới khi mạng trả lời.
    let release: () => void = () => undefined;
    holdDocument = new Promise<void>((resolve) => (release = resolve));
    await act(async () => {
      void client.resetQueries({ predicate: (query) => query.queryKey[0] !== "me" });
    });
    await waitFor(() => expect(screen.queryByRole("heading", { name: /Chứng từ #50/, hidden: true })).toBeNull()); // đang tải thật
    expect(dialog()).toBeTruthy();
    expect(reasonBox().value).toBe("Đang gõ dở");
    await act(async () => release());
    await screen.findByRole("heading", { name: /Chứng từ #50/, hidden: true });
    expect(reasonBox().value).toBe("Đang gõ dở");
  });

  it("403 rồi vai trò đổi: thông báo lỗi vẫn hiện trong hộp thoại, nút biến mất sau khi đóng", async () => {
    cancelReplies = [problem(403, "PERMISSION_DENIED", "Bạn không có quyền hủy phiếu này.")];
    show();
    const user = await openDialog("Từ chối");
    await user.type(reasonBox(), "Không cần đảo nữa");
    await user.click(within(dialog()).getByRole("button", { name: "Từ chối yêu cầu" }));
    await within(dialog()).findByText("Bạn không có quyền hủy phiếu này.");
    session.id = 9;
    session.role = "STAFF";
    let release: () => void = () => undefined;
    holdDocument = new Promise<void>((resolve) => (release = resolve));
    await act(async () => {
      void client.resetQueries({ predicate: (query) => query.queryKey[0] !== "me" });
    });
    await waitFor(() => expect(screen.queryByRole("heading", { name: /Chứng từ #50/, hidden: true })).toBeNull()); // đang tải thật
    expect(within(dialog()).getByText("Bạn không có quyền hủy phiếu này.")).toBeTruthy();
    await act(async () => release());
    await screen.findByRole("heading", { name: /Chứng từ #50/, hidden: true });
    expect(within(dialog()).getByText("Bạn không có quyền hủy phiếu này.")).toBeTruthy();
    await user.click(within(dialog()).getByRole("button", { name: "Đóng" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /Từ chối|Rút yêu cầu/ })).toBeNull());
  });
});
