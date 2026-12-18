import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentView } from "@/components/documents/document-detail";
import type { Role } from "@/lib/auth";
import { approveButton, canRequestReversal, REVERSIBLE_TYPES, SELF_APPROVE_NOTE } from "@/lib/document-reversal";
import type { DocStatus, DocumentDetail } from "@/lib/documents";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
const session = vi.hoisted(() => ({ id: 1, role: "OWNER" as Role }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/documents/41",
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ user: { id: session.id, username: "u", fullName: "U", role: session.role }, logout: vi.fn() }),
}));

// Dữ liệu dưới đây chỉ dùng trong test.
const requester = { id: 2, fullName: "Trần Quản Lý" };
const receipt: DocumentDetail = {
  id: 41, type: "RECEIPT", status: "POSTED", locationCode: "MAIN", occurredAt: "2026-12-18T03:00:00Z", createdAt: "2026-12-18T03:00:00Z",
  createdBy: { id: 3, fullName: "Lê Thủ Kho" }, postedAt: "2026-12-18T03:00:00Z", reason: null, postedBy: { id: 3, fullName: "Lê Thủ Kho" },
  reversesDocumentId: null, reversal: null, decision: null, lines: [], movements: [], warnings: [],
};
const reversal: DocumentDetail = {
  ...receipt, id: 50, type: "REVERSAL", status: "DRAFT", createdBy: requester, postedAt: null, postedBy: null, reason: "Nhập nhầm", reversesDocumentId: 41,
};

type Call = { path: string; method: string; body: string | undefined; headers: Record<string, string> };
let calls: Call[] = [];
let docs: Record<number, DocumentDetail>;
type Reply = () => Response;
let requestReplies: Reply[];
let approveReplies: Reply[];
let holdDocument: Promise<void> | null = null;

const next = (replies: Reply[]) => (replies.length > 1 ? replies.shift()! : replies[0]!)();

function stubBackend() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = input.split("?")[0]!;
      calls.push({ path, method: init?.method ?? "GET", body: init?.body as string | undefined, headers: (init?.headers ?? {}) as Record<string, string> });
      if (path === "/api/reversals") return next(requestReplies);
      if (path === "/api/reversals/50/approve") return next(approveReplies);
      const match = /^\/api\/documents\/(\d+)$/.exec(path);
      const doc = match ? docs[Number(match[1])] : undefined;
      if (doc) {
        if (holdDocument && doc.id === 50) await holdDocument;
        return new Response(JSON.stringify(doc), { headers: { "Content-Type": "application/json" } });
      }
      return Response.json({ code: "NOT_FOUND", detail: "Không tìm thấy." }, { status: 404 });
    }),
  );
}

const created = (): Response => {
  docs[41] = { ...docs[41]!, reversal: { id: 50, status: "DRAFT" } };
  return Response.json(reversal, { status: 201 });
};
const approved = (): Response => {
  docs[50] = { ...docs[50]!, status: "POSTED", postedAt: "2026-12-18T04:00:00Z", decision: { action: "APPROVE", by: { id: 1, fullName: "Chủ Cửa Hàng" }, at: "2026-12-18T04:00:00Z", reason: "Đã đối chiếu" } };
  return Response.json(docs[50], { status: 200 });
};
const problem = (status: number, code: string, detail: string, extra: Record<string, unknown> = {}) => (): Response =>
  Response.json({ status, code, title: code, detail, ...extra }, { status, headers: { "Content-Type": "application/problem+json" } });
/** Thân văn bản thô: số 64 bit ghi nguyên chữ số, không qua `JSON.stringify`. */
const rawProblem = (status: number, text: string) => (): Response => new Response(text, { status, headers: { "Content-Type": "application/problem+json" } });
const lost = (): Response => {
  throw new TypeError("Failed to fetch");
};

let client: QueryClient;
function show(id: number, overrides: Partial<DocumentDetail> = {}) {
  docs = { 41: { ...receipt }, 50: { ...reversal }, [id]: { ...(id === 41 ? receipt : reversal), ...overrides } };
  stubBackend();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <DocumentView documentId={id} />
    </QueryClientProvider>,
  );
}

const posts = () => calls.filter((call) => call.method === "POST");
const reasonBox = () => screen.getByRole("textbox", { name: /Lý do/ }) as HTMLInputElement;
const dialog = () => screen.getByRole("dialog");
const digits = (node: HTMLElement) => (node.textContent ?? "").replace(/[.,\s]/g, "");

async function openDialog(label: string) {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: label }));
  return user;
}
async function submit(user: ReturnType<typeof userEvent.setup>, confirm: string, reason: string) {
  await user.type(reasonBox(), reason);
  await user.click(within(dialog()).getByRole("button", { name: confirm }));
}

beforeEach(() => {
  calls = [];
  holdDocument = null;
  requestReplies = [created];
  approveReplies = [approved];
  session.id = 1;
  session.role = "OWNER";
});
afterEach(() => {
  vi.unstubAllGlobals();
  nav.push.mockReset();
});

describe("canRequestReversal / approveButton", () => {
  const doc = (type: string, status: DocStatus, reversalRef: DocumentDetail["reversal"] = null) => ({ type, status, reversal: reversalRef }) as Pick<DocumentDetail, "type" | "status" | "reversal">;
  it("bốn loại đảo được, đã ghi sổ, chưa có phiếu đảo, OWNER/MANAGER", () => {
    expect([...REVERSIBLE_TYPES]).toEqual(["OPENING", "RECEIPT", "ISSUE", "WASTE"]);
    for (const type of REVERSIBLE_TYPES) {
      expect(canRequestReversal(doc(type, "POSTED"), { id: 1, role: "OWNER" })).toBe(true);
      expect(canRequestReversal(doc(type, "POSTED"), { id: 1, role: "MANAGER" })).toBe(true);
      expect(canRequestReversal(doc(type, "POSTED"), { id: 1, role: "STAFF" })).toBe(false);
    }
  });
  it("không có nút với phiếu đã đảo, đang có yêu cầu hoặc phiếu đảo đã ghi sổ, nháp, hủy, kiểm kê, phiếu đảo", () => {
    const owner = { id: 1, role: "OWNER" as const };
    expect(canRequestReversal(doc("RECEIPT", "REVERSED", { id: 5, status: "POSTED" }), owner)).toBe(false);
    expect(canRequestReversal(doc("RECEIPT", "POSTED", { id: 5, status: "DRAFT" }), owner)).toBe(false);
    expect(canRequestReversal(doc("RECEIPT", "POSTED", { id: 5, status: "POSTED" }), owner)).toBe(false);
    expect(canRequestReversal(doc("RECEIPT", "CANCELLED"), owner)).toBe(false);
    expect(canRequestReversal(doc("RECEIPT", "DRAFT"), owner)).toBe(false);
    expect(canRequestReversal(doc("STOCKTAKE", "POSTED"), owner)).toBe(false);
    expect(canRequestReversal(doc("REVERSAL", "POSTED"), owner)).toBe(false);
  });
  it("nút Duyệt: vô hiệu với người yêu cầu, bật với người khác, không có với STAFF hay phiếu không chờ duyệt", () => {
    const draft = { type: "REVERSAL" as const, status: "DRAFT" as const, createdBy: { id: 2 } };
    expect(approveButton(draft, { id: 2, role: "MANAGER" })).toEqual({ disabled: true, explanation: SELF_APPROVE_NOTE });
    expect(approveButton(draft, { id: 1, role: "OWNER" })).toEqual({ disabled: false, explanation: null });
    expect(approveButton(draft, { id: 3, role: "STAFF" })).toBeNull();
    expect(approveButton({ ...draft, status: "POSTED" }, { id: 1, role: "OWNER" })).toBeNull();
    expect(approveButton({ ...draft, type: "STOCKTAKE" as never }, { id: 1, role: "OWNER" })).toBeNull();
  });
});

describe("yêu cầu đảo trên chi tiết phiếu gốc", () => {
  it.each(REVERSIBLE_TYPES)("hiện nút Yêu cầu đảo cho phiếu %s đã ghi sổ", async (type) => {
    show(41, { type });
    expect(await screen.findByRole("button", { name: "Yêu cầu đảo" })).toBeTruthy();
  });

  it("STAFF, phiếu đã có yêu cầu đảo hoặc đã bị đảo: không có nút", async () => {
    session.role = "STAFF";
    const view = show(41);
    await screen.findByRole("heading", { name: /Chứng từ #41/ });
    expect(screen.queryByRole("button", { name: "Yêu cầu đảo" })).toBeNull();
    view.unmount();
    session.role = "OWNER";
    show(41, { reversal: { id: 50, status: "DRAFT" } });
    await screen.findByRole("heading", { name: /Chứng từ #41/ });
    expect(screen.queryByRole("button", { name: "Yêu cầu đảo" })).toBeNull();
  });

  it("gửi đúng {requestId, documentId, reason}, kèm X-SI-User, rồi mở phiếu đảo vừa tạo", async () => {
    show(41);
    const user = await openDialog("Yêu cầu đảo");
    await submit(user, "Gửi yêu cầu", "  Nhập nhầm phiếu  ");
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/documents/50"));
    expect(posts()).toHaveLength(1);
    const call = posts()[0]!;
    expect(call.path).toBe("/api/reversals");
    expect(call.headers["X-SI-User"]).toBe("1");
    const body = JSON.parse(call.body!) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["documentId", "reason", "requestId"]);
    expect(body.documentId).toBe(41);
    expect(body.reason).toBe("Nhập nhầm phiếu");
    expect(String(body.requestId)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/);
  });

  it("lý do 2 ký tự: báo lỗi, không gửi; bấm đôi chỉ gửi một lần", async () => {
    show(41);
    const user = await openDialog("Yêu cầu đảo");
    await submit(user, "Gửi yêu cầu", "ab");
    expect(within(dialog()).getByText(/tối thiểu 3/)).toBeTruthy();
    expect(posts()).toHaveLength(0);
    await user.type(reasonBox(), "c");
    await user.dblClick(within(dialog()).getByRole("button", { name: "Gửi yêu cầu" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalled());
    expect(posts()).toHaveLength(1);
  });

  it("409 REVERSAL_PENDING: giữ hộp thoại, liên kết tới yêu cầu đang chờ; đổi lý do thì dùng requestId mới", async () => {
    requestReplies = [problem(409, "REVERSAL_PENDING", "Phiếu đã có yêu cầu đảo đang chờ.", { pendingReversalId: 77 })];
    show(41);
    const user = await openDialog("Yêu cầu đảo");
    await submit(user, "Gửi yêu cầu", "Lần một");
    await within(dialog()).findByText("Phiếu đã có yêu cầu đảo đang chờ.");
    expect(within(dialog()).getByRole("link", { name: "#77" }).getAttribute("href")).toBe("/documents/77");
    await user.click(within(dialog()).getByRole("button", { name: "Gửi yêu cầu" })); // cùng nội dung: cùng requestId
    await waitFor(() => expect(posts()).toHaveLength(2));
    await user.clear(reasonBox());
    await user.type(reasonBox(), "Lần hai khác");
    await user.click(within(dialog()).getByRole("button", { name: "Gửi yêu cầu" }));
    await waitFor(() => expect(posts()).toHaveLength(3));
    const ids = posts().map((call) => (JSON.parse(call.body!) as { requestId: string }).requestId);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it("409 INSUFFICIENT_STOCK: bảng thiếu hàng giữ nguyên chữ số 64 bit của Backend", async () => {
    requestReplies = [
      rawProblem(
        409,
        '{"status":409,"code":"INSUFFICIENT_STOCK","title":"x","detail":"Không đủ tồn kho","items":[{"code":"INSUFFICIENT_STOCK","skuId":7,"skuCode":"BOT","lotId":9,"lotCode":"L1","requested":9007199254740993,"availableAtTime":3,"availableNow":9007199254740995,"baseUnit":"g"}]}',
      ),
    ];
    show(41);
    const user = await openDialog("Yêu cầu đảo");
    await submit(user, "Gửi yêu cầu", "Nhập nhầm");
    const list = await within(dialog()).findByRole("list", { name: "Thiếu hàng" });
    expect(digits(list)).toContain("9007199254740993");
    expect(digits(list)).toContain("9007199254740995");
    expect(list.textContent).toContain("BOT");
    expect(list.textContent).toContain("L1");
  });

  it("409 STOCKTAKE_CONFLICT: liệt kê các đợt kiểm kê liên quan", async () => {
    requestReplies = [problem(409, "STOCKTAKE_CONFLICT", "Có kiểm kê được duyệt sau phiếu gốc.", { stocktakeIds: [31, 32] })];
    show(41);
    const user = await openDialog("Yêu cầu đảo");
    await submit(user, "Gửi yêu cầu", "Nhập nhầm");
    await within(dialog()).findByText("Có kiểm kê được duyệt sau phiếu gốc.");
    expect(within(dialog()).getByRole("link", { name: "#31" }).getAttribute("href")).toBe("/documents/31");
    expect(within(dialog()).getByRole("link", { name: "#32" }).getAttribute("href")).toBe("/documents/32");
  });

  it("403: làm mới vai trò (me)", async () => {
    requestReplies = [problem(403, "PERMISSION_DENIED", "Không đủ quyền.")];
    show(41);
    const spy = vi.spyOn(client, "invalidateQueries");
    const user = await openDialog("Yêu cầu đảo");
    await submit(user, "Gửi yêu cầu", "Nhập nhầm");
    await within(dialog()).findByText("Không đủ quyền.");
    expect(spy.mock.calls.some(([filters]) => (filters as { queryKey?: unknown[] })?.queryKey?.[0] === "me")).toBe(true);
  });

  it("422 lý do: lỗi hiện ở ô lý do", async () => {
    requestReplies = [problem(422, "VALIDATION_FAILED", "Dữ liệu không hợp lệ.", { errors: [{ field: "reason", message: "Lý do không hợp lệ" }] })];
    show(41);
    const user = await openDialog("Yêu cầu đảo");
    await submit(user, "Gửi yêu cầu", "Nhập nhầm");
    await within(dialog()).findByText("Lý do không hợp lệ");
  });

  it("mất phản hồi: không có Gửi lại trước khi Kiểm tra; chưa thấy yêu cầu thì gửi lại đúng thân và requestId cũ", async () => {
    requestReplies = [lost, created];
    show(41);
    const user = await openDialog("Yêu cầu đảo");
    await submit(user, "Gửi yêu cầu", "Nhập nhầm");
    await within(dialog()).findByText("Chưa biết thao tác đã được thực hiện hay chưa");
    expect(within(dialog()).queryByRole("button", { name: /Gửi lại/ })).toBeNull();
    expect(reasonBox().disabled).toBe(true);
    await user.click(within(dialog()).getByRole("button", { name: "Kiểm tra" }));
    await within(dialog()).findByText(/Chưa thấy yêu cầu đảo nào/);
    await user.click(within(dialog()).getByRole("button", { name: /Gửi lại/ }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/documents/50"));
    expect(posts()).toHaveLength(2);
    expect(posts()[1]!.body).toBe(posts()[0]!.body);
  });

  it("mất phản hồi rồi thấy phiếu gốc đã có yêu cầu: không khẳng định do chính mình, không cho gửi lại", async () => {
    requestReplies = [lost];
    show(41);
    const user = await openDialog("Yêu cầu đảo");
    await submit(user, "Gửi yêu cầu", "Nhập nhầm");
    await within(dialog()).findByText("Chưa biết thao tác đã được thực hiện hay chưa");
    docs[41] = { ...docs[41]!, reversal: { id: 50, status: "DRAFT" } }; // có thể do chính lần gửi này, cũng có thể do người khác
    await user.click(within(dialog()).getByRole("button", { name: "Kiểm tra" }));
    const status = await within(dialog()).findByRole("status");
    expect(status.textContent).toMatch(/Chưa có bằng chứng/);
    expect(status.textContent).toMatch(/không thể khẳng định do bạn tạo/);
    expect(status.textContent).not.toMatch(/bạn đã (tạo|gửi)/i);
    expect(within(dialog()).queryByRole("button", { name: /Gửi lại/ })).toBeNull();
    expect(within(dialog()).getByRole("link", { name: "Mở phiếu #50" })).toBeTruthy();
    expect(posts()).toHaveLength(1);
  });
});

describe("duyệt đảo trên chi tiết phiếu đảo", () => {
  it("người yêu cầu: nút Duyệt đảo bị vô hiệu kèm giải thích, vẫn có Rút yêu cầu", async () => {
    session.id = 2;
    session.role = "MANAGER";
    show(50);
    const button = (await screen.findByRole("button", { name: "Duyệt đảo" })) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText(SELF_APPROVE_NOTE)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Rút yêu cầu" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Từ chối" })).toBeNull();
  });

  it("OWNER khác: có Duyệt đảo và Từ chối; STAFF: không có nút nào", async () => {
    const view = show(50);
    expect(((await screen.findByRole("button", { name: "Duyệt đảo" })) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByRole("button", { name: "Từ chối" })).toBeTruthy();
    view.unmount();
    session.id = 9;
    session.role = "STAFF";
    show(50);
    await screen.findByRole("heading", { name: /Chứng từ #50/ });
    expect(screen.queryByRole("button", { name: "Duyệt đảo" })).toBeNull();
  });

  it("gửi đúng {requestId, reason} tới /approve rồi báo thành công, làm mới phiếu", async () => {
    show(50);
    const user = await openDialog("Duyệt đảo");
    expect(within(dialog()).getByText(/phiếu gốc #41/)).toBeTruthy();
    await submit(user, "Duyệt đảo", "Đã đối chiếu");
    await screen.findByText(/Đã duyệt và ghi sổ phiếu đảo/);
    expect(posts()).toHaveLength(1);
    const call = posts()[0]!;
    expect(call.path).toBe("/api/reversals/50/approve");
    const body = JSON.parse(call.body!) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["reason", "requestId"]);
    expect(body.reason).toBe("Đã đối chiếu");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Duyệt đảo" })).toBeNull());
  });

  it("403 tự duyệt (Backend là chốt chặn) hiện lỗi và giữ hộp thoại", async () => {
    approveReplies = [problem(403, "PERMISSION_DENIED", "Người yêu cầu không được tự duyệt.")];
    show(50);
    const user = await openDialog("Duyệt đảo");
    await submit(user, "Duyệt đảo", "Đã đối chiếu");
    await within(dialog()).findByText("Người yêu cầu không được tự duyệt.");
  });

  it("409 INSUFFICIENT_STOCK lúc duyệt: bảng thiếu hàng nguyên chữ số, không ghi gì", async () => {
    approveReplies = [
      rawProblem(
        409,
        '{"status":409,"code":"INSUFFICIENT_STOCK","title":"x","detail":"Không đủ tồn kho","items":[{"code":"INSUFFICIENT_STOCK","skuId":7,"skuCode":"BOT","lotId":9,"lotCode":"L2","requested":9223372036854775807,"availableAtTime":40,"availableNow":40,"baseUnit":"g"}]}',
      ),
    ];
    show(50);
    const user = await openDialog("Duyệt đảo");
    await submit(user, "Duyệt đảo", "Đã đối chiếu");
    const list = await within(dialog()).findByRole("list", { name: "Thiếu hàng" });
    expect(digits(list)).toContain("9223372036854775807");
    expect(docs[50]!.status).toBe("DRAFT");
  });

  it("mất phản hồi: Kiểm tra thấy đã ghi sổ thì báo trung lập và không cho gửi lại", async () => {
    approveReplies = [lost];
    show(50);
    const user = await openDialog("Duyệt đảo");
    await submit(user, "Duyệt đảo", "Đã đối chiếu");
    await within(dialog()).findByText("Chưa biết thao tác đã được thực hiện hay chưa");
    approved(); // Backend đã ghi sổ (không rõ do lần gửi này hay do người khác)
    await user.click(within(dialog()).getByRole("button", { name: "Kiểm tra" }));
    const status = await within(dialog()).findByRole("status");
    expect(status.textContent).toMatch(/đã được ghi sổ/);
    expect(status.textContent).toMatch(/Chủ Cửa Hàng/);
    expect(status.textContent).toMatch(/Chưa có bằng chứng/);
    expect(within(dialog()).queryByRole("button", { name: /Gửi lại/ })).toBeNull();
    expect(posts()).toHaveLength(1);
  });

  it("mất phản hồi: phiếu vẫn chờ duyệt thì gửi lại cùng requestId và thân; đổi lý do khi chưa rõ bị chặn", async () => {
    approveReplies = [lost, approved];
    show(50);
    const user = await openDialog("Duyệt đảo");
    await submit(user, "Duyệt đảo", "Đã đối chiếu");
    await within(dialog()).findByText("Chưa biết thao tác đã được thực hiện hay chưa");
    expect(reasonBox().disabled).toBe(true); // không sửa được lý do khi chưa rõ kết quả
    await user.click(within(dialog()).getByRole("button", { name: "Kiểm tra" }));
    await within(dialog()).findByText(/vẫn đang chờ duyệt/);
    await user.click(within(dialog()).getByRole("button", { name: /Gửi lại/ }));
    await screen.findByText(/Đã duyệt và ghi sổ phiếu đảo/);
    expect(posts()).toHaveLength(2);
    expect(posts()[1]!.body).toBe(posts()[0]!.body);
  });

  it("yêu cầu đã bị hủy trong lúc mất phản hồi: báo đã hủy, không cho gửi lại", async () => {
    approveReplies = [lost];
    show(50);
    const user = await openDialog("Duyệt đảo");
    await submit(user, "Duyệt đảo", "Đã đối chiếu");
    await within(dialog()).findByText("Chưa biết thao tác đã được thực hiện hay chưa");
    docs[50] = { ...docs[50]!, status: "CANCELLED", decision: { action: "CANCEL", by: requester, at: "2026-12-18T04:00:00Z", reason: "Rút" } };
    await user.click(within(dialog()).getByRole("button", { name: "Kiểm tra" }));
    const status = await within(dialog()).findByRole("status");
    expect(status.textContent).toMatch(/đã bị hủy/);
    expect(within(dialog()).queryByRole("button", { name: /Gửi lại/ })).toBeNull();
  });
});

describe("hộp thoại sống sót khi vai trò đổi giữa chừng (bài học 4.5a)", () => {
  async function resetWhileLoading() {
    let release: () => void = () => undefined;
    holdDocument = new Promise<void>((resolve) => (release = resolve));
    await act(async () => {
      void client.resetQueries({ predicate: (query) => query.queryKey[0] !== "me" });
    });
    return release;
  }

  it("hộp thoại duyệt đảo giữ lỗi 403 và lý do khi mọi query bị đặt lại", async () => {
    approveReplies = [problem(403, "PERMISSION_DENIED", "Không đủ quyền duyệt.")];
    show(50);
    const user = await openDialog("Duyệt đảo");
    await submit(user, "Duyệt đảo", "Đã đối chiếu");
    await within(dialog()).findByText("Không đủ quyền duyệt.");
    session.id = 9;
    session.role = "STAFF";
    const release = await resetWhileLoading();
    await waitFor(() => expect(screen.queryByRole("heading", { name: /Chứng từ #50/, hidden: true })).toBeNull()); // đang tải thật
    expect(within(dialog()).getByText("Không đủ quyền duyệt.")).toBeTruthy();
    expect(reasonBox().value).toBe("Đã đối chiếu");
    await act(async () => release());
    await screen.findByRole("heading", { name: /Chứng từ #50/, hidden: true });
    expect(within(dialog()).getByText("Không đủ quyền duyệt.")).toBeTruthy();
    await user.click(within(dialog()).getByRole("button", { name: "Đóng" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /Duyệt đảo|Từ chối/ })).toBeNull());
  });
});

describe("hộp thoại yêu cầu đảo khi phiếu gốc tải lại", () => {
  it("lý do đang gõ còn nguyên khi query bị đặt lại", async () => {
    show(41);
    const user = await openDialog("Yêu cầu đảo");
    await user.type(reasonBox(), "Đang gõ dở");
    let release: () => void = () => undefined;
    holdDocument = new Promise<void>((resolve) => (release = resolve));
    docs[41] = { ...docs[41]! }; // GET phiếu 41 không bị giữ: chỉ phiếu 50 bị giữ, nên đổi sang giữ phiếu 41 bên dưới
    vi.unstubAllGlobals();
    stubBackend();
    const original = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
      if (input.split("?")[0] === "/api/documents/41" && holdDocument) await holdDocument;
      return original(input, init);
    });
    await act(async () => {
      void client.resetQueries({ predicate: (query) => query.queryKey[0] !== "me" });
    });
    await waitFor(() => expect(screen.queryByRole("heading", { name: /Chứng từ #41/, hidden: true })).toBeNull());
    expect(dialog()).toBeTruthy();
    expect(reasonBox().value).toBe("Đang gõ dở");
    await act(async () => release());
    await screen.findByRole("heading", { name: /Chứng từ #41/, hidden: true });
    expect(reasonBox().value).toBe("Đang gõ dở");
  });
});
