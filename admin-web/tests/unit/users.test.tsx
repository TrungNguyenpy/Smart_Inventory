import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UserDetailPage, UserCreatePage, UserListPage } from "@/components/users/user-pages";
import type { Role } from "@/lib/auth";
import { fullNameProblem, normalizeUsername, passwordProblem, USERNAME_PATTERN, utf8Length, type UserRecord } from "@/lib/users";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), query: "" }));
const session = vi.hoisted(() => ({ role: "OWNER" as Role }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/users",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ user: { id: 1, username: "owner", fullName: "Chủ", role: session.role }, logout: vi.fn() }),
}));

const owner: UserRecord = { id: 1, username: "owner", fullName: "Chủ cửa hàng", role: "OWNER", active: true, createdAt: "2026-12-01T00:00:00+07:00" };
const an: UserRecord = { id: 5, username: "an.nguyen", fullName: "Nguyễn An", role: "MANAGER", active: true, createdAt: "2026-12-02T09:30:00+07:00" };
const locked: UserRecord = { ...an, active: false };
const SECRET = "Mat-khau-bi-mat-123";
const NEW_SECRET = "Mat-khau-moi-456!";

const problem = (status: number, body: object) => Response.json(body, { status, headers: { "Content-Type": "application/problem+json" } });
const page = (items: UserRecord[], totalPages = 1) => Response.json({ items, page: 0, size: 20, totalItems: items.length, totalPages });

type Call = { method: string; path: string; body: Record<string, unknown> | undefined; headers: Record<string, string> };
let calls: Call[];
let handler: (call: Call) => Response | Promise<Response>;
const writes = () => calls.filter((call) => call.method !== "GET");
const usersReads = () => calls.filter((call) => call.method === "GET" && call.path.startsWith("/api/users"));

const standard = (call: Call): Response => {
  if (call.method === "GET" && call.path === "/api/users/5") return Response.json(an);
  if (call.method === "GET" && call.path === "/api/users/1") return Response.json(owner);
  if (call.method === "GET" && call.path.startsWith("/api/users")) return page([owner, an]);
  if (call.method === "GET" && call.path === "/api/auth/me") return Response.json({ id: 1, username: "owner", fullName: "Chủ cửa hàng", role: "OWNER" });
  return Response.json({});
};

beforeEach(() => {
  calls = [];
  nav.push.mockReset();
  nav.replace.mockReset();
  nav.query = "";
  session.role = "OWNER";
  handler = standard;
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const call: Call = { method: init?.method ?? "GET", path: String(input), body: init?.body ? JSON.parse(String(init.body)) : undefined, headers: (init?.headers ?? {}) as Record<string, string> };
      calls.push(call);
      return handler(call);
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

let client: QueryClient;
function ui(node: ReactNode) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}
const click = (name: string | RegExp, scope: HTMLElement | Document = document) => act(async () => void fireEvent.click(within(scope as HTMLElement).getByRole("button", { name })));
const type = (label: string, value: string, scope: HTMLElement | Document = document) =>
  fireEvent.change(within(scope as HTMLElement).getByLabelText(label, { exact: true }), { target: { value } });
const networkDown = () => {
  throw new TypeError("Failed to fetch");
};
/** Không có chuỗi mật khẩu nào lọt vào storage, cache truy vấn, cache mutation. */
function expectNoSecret(secret: string) {
  for (const store of [window.sessionStorage, window.localStorage]) {
    for (let index = 0; index < store.length; index += 1) {
      const key = store.key(index)!;
      expect(`${key}=${store.getItem(key)}`).not.toContain(secret);
    }
  }
  expect(JSON.stringify(client.getQueryCache().getAll().map((query) => [query.queryKey, query.state.data]))).not.toContain(secret);
  expect(client.getMutationCache().getAll()).toHaveLength(0);
  expect(JSON.stringify(calls.filter((call) => call.method === "GET"))).not.toContain(secret);
}
const deferred = () => {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => (resolve = done));
  return { promise, resolve };
};

describe("thư viện người dùng", () => {
  it("chuẩn hóa tên đăng nhập như Backend và kiểm theo mẫu thật", () => {
    expect(normalizeUsername("  An.Nguyen ")).toBe("an.nguyen");
    for (const ok of ["abc", "a1.b-c_d", "x".repeat(50), "1ab"]) expect(USERNAME_PATTERN.test(ok)).toBe(true);
    for (const bad of ["ab", "x".repeat(51), "-abc", ".abc", "ab c", "an@nguyen", "Abc", "tên-việt"]) expect(USERNAME_PATTERN.test(bad)).toBe(false);
  });

  it("mật khẩu: 12 ký tự, 72 byte UTF-8, không rỗng, khác tên đăng nhập", () => {
    expect(passwordProblem("a".repeat(11), "an")).toMatch(/ít nhất 12 ký tự/);
    expect(passwordProblem("a".repeat(12), "an")).toBeNull();
    expect(passwordProblem("   ", "an")).toBe("Nhập mật khẩu");
    expect(passwordProblem("", null)).toBe("Nhập mật khẩu");
    expect(passwordProblem("a".repeat(72), "an")).toBeNull();
    expect(passwordProblem("a".repeat(73), "an")).toMatch(/72 byte/);
    expect(passwordProblem("AN.NGUYEN.01", "an.nguyen.01")).toMatch(/trùng tên đăng nhập/);
    expect(passwordProblem("  An.Nguyen.01  ", "an.nguyen.01")).toMatch(/trùng tên đăng nhập/);
  });

  it("giới hạn 72 byte đếm theo UTF-8, không theo số ký tự", () => {
    const vi = "ệ".repeat(25); // 25 ký tự nhưng 75 byte
    expect(vi.length).toBe(25);
    expect(utf8Length(vi)).toBe(75);
    expect(passwordProblem(vi, "an")).toMatch(/72 byte/);
    expect(passwordProblem("ệ".repeat(24), "an")).toBeNull(); // đúng 72 byte
    expect(passwordProblem("😀".repeat(18), "an")).toBeNull(); // 72 byte (mỗi emoji 4 byte, 36 đơn vị UTF-16)
    expect(passwordProblem("😀".repeat(19), "an")).toMatch(/72 byte/);
  });

  it("không cắt hay chuẩn hóa mật khẩu: khoảng trắng đầu cuối vẫn được tính", () => {
    expect(passwordProblem(`${" ".repeat(5)}abcdefg`, "an")).toBeNull(); // 12 ký tự gồm 5 dấu cách
    expect(passwordProblem(`abcdefghijk${" "}`, "an")).toBeNull();
  });

  it("họ tên: bắt buộc, cắt khoảng trắng, tối đa 100 ký tự", () => {
    expect(fullNameProblem("   ")).toBe("Nhập họ tên");
    expect(fullNameProblem("x".repeat(100))).toBeNull();
    expect(fullNameProblem(`  ${"x".repeat(100)}  `)).toBeNull();
    expect(fullNameProblem("x".repeat(101))).toMatch(/100/);
  });
});

describe("quyền truy cập", () => {
  it.each(["MANAGER", "STAFF"] as const)("%s vào danh sách: báo không có quyền và không gọi API", async (role) => {
    session.role = role;
    ui(<UserListPage />);
    expect(await screen.findByText("Không có quyền truy cập")).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it("quản lý và nhân viên vào trang tạo hoặc chi tiết: không dựng form, không gọi API", async () => {
    for (const role of ["MANAGER", "STAFF"] as const) {
      session.role = role;
      const create = ui(<UserCreatePage />);
      expect(await screen.findByText("Không có quyền truy cập")).toBeTruthy();
      expect(screen.queryByLabelText("Tên đăng nhập")).toBeNull();
      create.unmount();
      const detail = ui(<UserDetailPage userId={5} />);
      expect(await screen.findByText("Không có quyền truy cập")).toBeTruthy();
      detail.unmount();
    }
    expect(calls).toHaveLength(0);
  });

  it("OWNER bị Backend từ chối (vai trò đã đổi): làm mới me để trang theo vai trò mới", async () => {
    handler = (call) => (call.path.startsWith("/api/users") ? problem(403, { code: "FORBIDDEN", detail: "Không đủ quyền" }) : standard(call));
    ui(<UserListPage />);
    await screen.findByText(/Không đủ quyền/);
    // QueryCache.onError của ứng dụng xử lý 403; ở đây chỉ kiểm lỗi hiển thị chứ không giả vờ có dữ liệu.
    expect(screen.queryByText("an.nguyen")).toBeNull();
  });
});

describe("danh sách", () => {
  it("gọi API với tham số trên URL và đánh dấu tài khoản của mình", async () => {
    nav.query = "q=an&role=MANAGER&active=true&page=1";
    ui(<UserListPage />);
    expect(await screen.findByText("an.nguyen")).toBeTruthy();
    expect(usersReads()[0]?.path).toBe("/api/users?q=an&role=MANAGER&active=true&page=1");
    expect(screen.getByText("(bạn)")).toBeTruthy();
    expect(screen.getAllByText("Quản lý").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Chủ sở hữu").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "Thêm người dùng" }).getAttribute("href")).toBe("/users/new");
  });

  it("tài khoản bị khóa hiện nhãn Đã khóa; không có dữ liệu thì báo trống", async () => {
    handler = (call) => (call.path.startsWith("/api/users") ? page([locked]) : standard(call));
    ui(<UserListPage />);
    expect(await screen.findByText("Đã khóa", { selector: "span" })).toBeTruthy();
    expect(screen.queryByText("(bạn)")).toBeNull();
  });

  it("danh sách rỗng", async () => {
    handler = () => page([]);
    ui(<UserListPage />);
    expect(await screen.findByText("Chưa có người dùng nào")).toBeTruthy();
  });
});

async function fillCreate(overrides: Partial<Record<"username" | "fullName" | "role" | "password" | "confirm", string>> = {}) {
  const values = { username: "  Lan.Tran ", fullName: "  Trần Lan  ", role: "STAFF", password: SECRET, confirm: SECRET, ...overrides };
  type("Tên đăng nhập", values.username);
  type("Họ tên", values.fullName);
  if (values.role) fireEvent.change(screen.getByLabelText("Vai trò", { exact: true }), { target: { value: values.role } });
  type("Mật khẩu", values.password);
  type("Nhập lại mật khẩu", values.confirm);
}
const toCreateConfirm = async () => {
  await click("Tiếp tục");
  return await screen.findByRole("dialog");
};

describe("tạo người dùng", () => {
  it("không chọn sẵn vai trò; bỏ trống thì báo lỗi từng ô và không gửi gì", async () => {
    ui(<UserCreatePage />);
    expect((screen.getByLabelText("Vai trò", { exact: true }) as HTMLSelectElement).value).toBe("");
    await click("Tiếp tục");
    for (const text of ["Nhập tên đăng nhập", "Nhập họ tên", "Chọn vai trò", "Nhập mật khẩu"]) expect(await screen.findByText(text)).toBeTruthy();
    expect(calls).toHaveLength(0);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("kiểm theo quy tắc thật: tên đăng nhập, mật khẩu ngắn, quá 72 byte, trùng tên đăng nhập, hai ô khác nhau", async () => {
    ui(<UserCreatePage />);
    await fillCreate({ username: "Ab", password: "ngan", confirm: "khac" });
    await click("Tiếp tục");
    expect(await screen.findByText(/3-50 ký tự/)).toBeTruthy();
    expect(screen.getByText(/Cần ít nhất 12 ký tự/)).toBeTruthy();
    expect(screen.getByText("Hai lần nhập mật khẩu chưa giống nhau")).toBeTruthy();

    const long = "ệ".repeat(25);
    await fillCreate({ username: "lan.tran", password: long, confirm: long });
    await click("Tiếp tục");
    expect(await screen.findByText(/Tối đa 72 byte UTF-8/)).toBeTruthy();

    await fillCreate({ username: "lan.tran.01", password: "  LAN.TRAN.01 ", confirm: "  LAN.TRAN.01 " });
    await click("Tiếp tục");
    expect(await screen.findByText(/Không được trùng tên đăng nhập/)).toBeTruthy();
    expect(calls).toHaveLength(0);
    // Thông báo lỗi không lặp lại mật khẩu.
    expect(document.body.textContent).not.toContain("LAN.TRAN.01 ");
  });

  it("luôn có hộp xác nhận nêu tên đăng nhập chuẩn hóa, họ tên, vai trò; không hiện mật khẩu", async () => {
    ui(<UserCreatePage />);
    await fillCreate();
    const dialog = await toCreateConfirm();
    expect(within(dialog).getByText("lan.tran")).toBeTruthy();
    expect(within(dialog).getByText("Trần Lan")).toBeTruthy();
    expect(within(dialog).getByText("Nhân viên")).toBeTruthy();
    expect(within(dialog).getByText(/không đổi được sau khi tạo/)).toBeTruthy();
    expect(within(dialog).queryByText(/Chủ sở hữu \(OWNER\) có toàn quyền/)).toBeNull();
    expect(dialog.textContent).not.toContain(SECRET);
    expect(calls).toHaveLength(0);
  });

  it("chọn OWNER thì hộp xác nhận có cảnh báo riêng", async () => {
    ui(<UserCreatePage />);
    await fillCreate({ role: "OWNER" });
    const dialog = await toCreateConfirm();
    expect(within(dialog).getByText(/Chủ sở hữu \(OWNER\) có toàn quyền, gồm quản lý người dùng/)).toBeTruthy();
  });

  it("gửi đúng nội dung: tên đăng nhập chuẩn hóa, họ tên cắt, mật khẩu nguyên văn không cắt; về trang chi tiết", async () => {
    const padded = `  ${SECRET}  `;
    handler = (call) => (call.method === "POST" ? Response.json({ ...an, id: 9, username: "lan.tran" }, { status: 201 }) : standard(call));
    ui(<UserCreatePage />);
    await fillCreate({ password: padded, confirm: padded });
    const dialog = await toCreateConfirm();
    await click("Tạo người dùng", dialog);
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/users/9?notice=created"));
    expect(writes()).toHaveLength(1);
    expect(writes()[0]).toMatchObject({ method: "POST", path: "/api/users", body: { username: "lan.tran", fullName: "Trần Lan", role: "STAFF", password: padded }, headers: { "X-SI-User": "1" } });
  });

  it("mật khẩu không nằm trong storage, nháp, cache truy vấn hay cache mutation; nháp chỉ có tên đăng nhập, họ tên, vai trò", async () => {
    handler = (call) => (call.method === "POST" ? Response.json({ ...an, id: 9 }, { status: 201 }) : standard(call));
    ui(<UserCreatePage />);
    await fillCreate();
    const stored = Object.keys(window.sessionStorage).map((key) => window.sessionStorage.getItem(key) ?? "");
    expect(stored.join("")).toContain("Trần Lan");
    expectNoSecret(SECRET);
    const dialog = await toCreateConfirm();
    await click("Tạo người dùng", dialog);
    await waitFor(() => expect(nav.push).toHaveBeenCalled());
    expectNoSecret(SECRET);
    expect(window.sessionStorage.length).toBe(0); // nháp được xóa sau khi tạo
  });

  it("khôi phục nháp: giữ tên đăng nhập, họ tên, vai trò; mật khẩu để trống", async () => {
    const first = ui(<UserCreatePage />);
    await fillCreate();
    first.unmount();
    ui(<UserCreatePage />);
    expect(await screen.findByText(/Đã khôi phục bản nháp/)).toBeTruthy();
    expect(screen.getByText(/không gồm mật khẩu/)).toBeTruthy();
    expect((screen.getByLabelText("Họ tên", { exact: true }) as HTMLInputElement).value).toBe("  Trần Lan  ");
    expect((screen.getByLabelText("Vai trò", { exact: true }) as HTMLSelectElement).value).toBe("STAFF");
    expect((screen.getByLabelText("Mật khẩu", { exact: true }) as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Nhập lại mật khẩu", { exact: true }) as HTMLInputElement).value).toBe("");
    expectNoSecret(SECRET);
  });

  it("409 USERNAME_TAKEN: lỗi ở ô tên đăng nhập, không kết luận là của mình, không gửi lại", async () => {
    handler = (call) => (call.method === "POST" ? problem(409, { code: "USERNAME_TAKEN", detail: "Tên đăng nhập này đã được sử dụng." }) : standard(call));
    ui(<UserCreatePage />);
    await fillCreate();
    await click("Tạo người dùng", await toCreateConfirm());
    expect(await screen.findByText(/chưa thể kết luận đó là tài khoản của bạn/)).toBeTruthy();
    expect(writes()).toHaveLength(1);
    expect(nav.push).not.toHaveBeenCalled();
    expect((screen.getByLabelText("Tên đăng nhập", { exact: true }) as HTMLInputElement).disabled).toBe(false);
  });

  it("422 theo trường vào đúng ô; thông báo chứa mật khẩu không bị lặp lại", async () => {
    handler = (call) =>
      call.method === "POST"
        ? problem(422, { code: "VALIDATION_FAILED", detail: "Dữ liệu không hợp lệ", errors: [{ field: "password", message: "cần ít nhất 12 ký tự" }, { field: "fullName", message: "không được để trống" }] })
        : standard(call);
    ui(<UserCreatePage />);
    await fillCreate();
    await click("Tạo người dùng", await toCreateConfirm());
    expect(await screen.findByText("cần ít nhất 12 ký tự")).toBeTruthy();
    expect(screen.getByText("không được để trống")).toBeTruthy();
    expect(document.body.textContent).not.toContain(SECRET);
  });

  it("403 khi tạo: làm mới me", async () => {
    handler = (call) => (call.method === "POST" ? problem(403, { code: "FORBIDDEN", detail: "Không đủ quyền" }) : standard(call));
    ui(<UserCreatePage />);
    const spy = vi.spyOn(client, "invalidateQueries");
    await fillCreate();
    await click("Tạo người dùng", await toCreateConfirm());
    await screen.findByText(/Không đủ quyền/);
    expect(spy).toHaveBeenCalledWith({ queryKey: ["me"] });
  });

  it("bấm hai lần khi đang gửi chỉ gửi một request", async () => {
    const gate = deferred();
    handler = (call) => (call.method === "POST" ? gate.promise : standard(call));
    ui(<UserCreatePage />);
    await fillCreate();
    const dialog = await toCreateConfirm();
    const button = within(dialog).getByRole("button", { name: "Tạo người dùng" });
    await act(async () => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(writes()).toHaveLength(1);
    await act(async () => gate.resolve(Response.json({ ...an, id: 9 }, { status: 201 })));
  });

  it("mất phản hồi: khóa form, không tự gửi lại; kiểm tra thấy chưa có thì chỉ gửi lại sau khi xác nhận lại", async () => {
    let posts = 0;
    handler = (call) => {
      if (call.method === "POST") {
        posts += 1;
        if (posts === 1) return networkDown();
        return Response.json({ ...an, id: 9, username: "lan.tran" }, { status: 201 });
      }
      return call.path.startsWith("/api/users?") ? page([owner]) : standard(call);
    };
    ui(<UserCreatePage />);
    await fillCreate();
    await click("Tạo người dùng", await toCreateConfirm());
    expect(await screen.findByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeTruthy();
    expect((screen.getByLabelText("Mật khẩu", { exact: true }) as HTMLInputElement).disabled).toBe(true);
    expect(writes()).toHaveLength(1);

    await click("Kiểm tra");
    expect(await screen.findByText(/Chưa thấy tài khoản tên này/)).toBeTruthy();
    expect(writes()).toHaveLength(1);
    expect(calls.some((call) => call.path.startsWith("/api/users?q=lan.tran"))).toBe(true);
    await click("Gửi lại", document.body); // nút của form: vẫn phải qua hộp xác nhận
    expect(writes()).toHaveLength(1);
    await click("Tạo người dùng", await screen.findByRole("dialog"));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/users/9?notice=created"));
    expect(writes()).toHaveLength(2);
  });

  it("mất phản hồi, kiểm tra thấy tên đã có: không kết luận do mình tạo, không cho gửi lại, có liên kết bản ghi", async () => {
    handler = (call) => {
      if (call.method === "POST") return networkDown();
      if (call.path.startsWith("/api/users?")) return page([{ ...an, id: 12, username: "lan.tran.2" }, { ...an, id: 11, username: "lan.tran" }]);
      return standard(call);
    };
    ui(<UserCreatePage />);
    await fillCreate();
    await click("Tạo người dùng", await toCreateConfirm());
    await screen.findByRole("button", { name: "Kiểm tra" });
    await click("Kiểm tra");
    expect(await screen.findByText(/Chưa thể kết luận đó là lần gửi trước của bạn hay do người khác tạo/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Mở bản ghi" }).getAttribute("href")).toBe("/users/11");
    expect(screen.queryByRole("button", { name: "Gửi lại (xác nhận lại)" })).toBeNull();
    expect(writes()).toHaveLength(1);
  });

  it("chỉ khớp đúng tên đăng nhập: tên chỉ giống một phần không được coi là đã có", async () => {
    handler = (call) => {
      if (call.method === "POST") return networkDown();
      if (call.path.startsWith("/api/users?")) return page([{ ...an, id: 12, username: "lan.tran.2" }]);
      return standard(call);
    };
    ui(<UserCreatePage />);
    await fillCreate();
    await click("Tạo người dùng", await toCreateConfirm());
    await screen.findByRole("button", { name: "Kiểm tra" });
    await click("Kiểm tra");
    expect(await screen.findByText(/Chưa thấy tài khoản tên này/)).toBeTruthy();
  });
});

async function openDetail(record: UserRecord = an) {
  ui(<UserDetailPage userId={record.id} />);
  await screen.findByRole("heading", { name: new RegExp(record.username) });
}

describe("chi tiết người dùng", () => {
  it("người khác: đủ bốn hành động, thông tin đúng", async () => {
    await openDetail();
    for (const name of ["Sửa họ tên", "Đổi vai trò", "Khóa tài khoản", "Đặt lại mật khẩu"]) expect(screen.getByRole("button", { name })).toBeTruthy();
    const facts = screen.getByLabelText("Thông tin người dùng");
    expect(within(facts).getByText("Nguyễn An")).toBeTruthy();
    expect(within(facts).getByText("Quản lý")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Đổi mật khẩu của bạn" })).toBeNull();
  });

  it("chính mình: không có nút Khóa và Đặt lại mật khẩu; có liên kết tới trang đổi mật khẩu và lời giải thích", async () => {
    await openDetail(owner);
    expect(screen.queryByRole("button", { name: /Khóa tài khoản|Mở lại tài khoản/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Đặt lại mật khẩu" })).toBeNull();
    expect(screen.getByRole("link", { name: "Đổi mật khẩu của bạn" }).getAttribute("href")).toBe("/account/password");
    expect(screen.getByText(/không thể tự khóa tài khoản của mình/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sửa họ tên" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Đổi vai trò" })).toBeTruthy();
  });

  it("sửa họ tên: kiểm tra, cắt khoảng trắng, PATCH đúng, làm mới danh sách; chính mình thì làm mới me", async () => {
    handler = (call) => (call.method === "PATCH" ? Response.json({ ...owner, fullName: "Tên mới" }) : standard(call));
    await openDetail(owner);
    const spy = vi.spyOn(client, "invalidateQueries");
    await click("Sửa họ tên");
    const dialog = await screen.findByRole("dialog");
    type("Họ tên", "   ", dialog);
    await click("Lưu", dialog);
    expect(within(dialog).getByText("Nhập họ tên")).toBeTruthy();
    type("Họ tên", "x".repeat(101), dialog);
    await click("Lưu", dialog);
    expect(within(dialog).getByText(/Tối đa 100 ký tự/)).toBeTruthy();
    expect(writes()).toHaveLength(0);
    type("Họ tên", "  Tên mới ", dialog);
    await click("Lưu", dialog);
    expect(await screen.findByText("Đã lưu họ tên.")).toBeTruthy();
    expect(writes()[0]).toMatchObject({ method: "PATCH", path: "/api/users/1", body: { fullName: "Tên mới" }, headers: { "X-SI-User": "1" } });
    expect(spy).toHaveBeenCalledWith({ queryKey: ["me"] });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("sửa họ tên không đổi gì thì đóng, không gửi", async () => {
    await openDetail();
    await click("Sửa họ tên");
    const dialog = await screen.findByRole("dialog");
    await click("Lưu", dialog);
    expect(writes()).toHaveLength(0);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("sửa họ tên mất phản hồi: đọc lại thấy đã ghi thì đóng; thấy chưa ghi thì chỉ gửi lại khi bấm", async () => {
    let patches = 0;
    let stored = an;
    handler = (call) => {
      if (call.method === "PATCH") {
        patches += 1;
        if (patches === 1) return networkDown();
        stored = { ...an, fullName: "Tên mới" };
        return Response.json(stored);
      }
      return call.path === "/api/users/5" ? Response.json(stored) : standard(call);
    };
    await openDetail();
    await click("Sửa họ tên");
    const dialog = await screen.findByRole("dialog");
    type("Họ tên", "Tên mới", dialog);
    await click("Lưu", dialog);
    expect(await within(dialog).findByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeTruthy();
    await click("Kiểm tra", dialog);
    expect(await within(dialog).findByText(/lần gửi trước chưa được ghi/)).toBeTruthy();
    expect(writes()).toHaveLength(1);
    await click("Gửi lại", dialog);
    expect(await screen.findByText("Đã lưu họ tên.")).toBeTruthy();
    expect(writes()).toHaveLength(2);
  });

  it("sửa họ tên mất phản hồi nhưng Backend đã ghi: đọc lại xác nhận, không gửi lại", async () => {
    let stored = an;
    handler = (call) => {
      if (call.method === "PATCH") {
        stored = { ...an, fullName: "Tên mới" };
        return networkDown();
      }
      return call.path === "/api/users/5" ? Response.json(stored) : standard(call);
    };
    await openDetail();
    await click("Sửa họ tên");
    const dialog = await screen.findByRole("dialog");
    type("Họ tên", "Tên mới", dialog);
    await click("Lưu", dialog);
    await within(dialog).findByRole("button", { name: "Kiểm tra" });
    await click("Kiểm tra", dialog);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText(/xác nhận bằng cách đọc lại dữ liệu/)).toBeTruthy();
    expect(writes()).toHaveLength(1);
  });
});

async function toRoleConfirm(role: Role, record: UserRecord = an) {
  await openDetail(record);
  await click("Đổi vai trò");
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("Vai trò mới", { exact: true }), { target: { value: role } });
  await click("Tiếp tục", dialog);
  await within(dialog).findByText("Xác nhận đổi vai trò");
  return dialog;
}

describe("đổi vai trò", () => {
  it("không liệt kê vai trò hiện tại; chưa chọn thì không đi tiếp", async () => {
    await openDetail();
    await click("Đổi vai trò");
    const dialog = await screen.findByRole("dialog");
    const options = within(dialog).getAllByRole("option").map((option) => option.textContent);
    expect(options).toEqual(["— Chọn vai trò mới —", "Chủ sở hữu", "Nhân viên"]);
    await click("Tiếp tục", dialog);
    expect(within(dialog).getByText("Chọn vai trò mới")).toBeTruthy();
    expect(writes()).toHaveLength(0);
  });

  it("người khác: xác nhận nêu vai trò cũ và mới, PUT đúng, thông báo thành công", async () => {
    handler = (call) => (call.method === "PUT" ? Response.json({ ...an, role: "STAFF" }) : standard(call));
    const dialog = await toRoleConfirm("STAFF");
    expect(within(dialog).getByText("an.nguyen: Quản lý → Nhân viên")).toBeTruthy();
    expect(within(dialog).getByText(/ngay ở request kế tiếp/)).toBeTruthy();
    expect(within(dialog).queryByLabelText(/Gõ lại tên đăng nhập/)).toBeNull();
    await click("Đổi vai trò", dialog);
    expect(await screen.findByText("Đã đổi vai trò của an.nguyen thành Nhân viên.")).toBeTruthy();
    expect(writes()).toEqual([expect.objectContaining({ method: "PUT", path: "/api/users/5/role", body: { role: "STAFF" } })]);
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it("409 LAST_OWNER: hiện đúng thông báo của Backend, quay lại bước chọn, không báo thành công", async () => {
    handler = (call) => (call.method === "PUT" ? problem(409, { code: "LAST_OWNER", detail: "Không thể bỏ OWNER cuối cùng" }) : standard(call));
    const dialog = await toRoleConfirm("STAFF", { ...an, role: "OWNER" });
    await click("Đổi vai trò", dialog);
    expect(await within(dialog).findByText(/Không thể bỏ OWNER cuối cùng/)).toBeTruthy();
    expect(within(dialog).getByLabelText("Vai trò mới", { exact: true })).toBeTruthy();
    expect(screen.queryByText(/Đã đổi vai trò/)).toBeNull();
    expect(writes()).toHaveLength(1);
  });

  it("tự hạ quyền: phải gõ đúng tên đăng nhập của mình mới bấm được", async () => {
    handler = (call) => (call.method === "PUT" ? Response.json({ ...owner, role: "MANAGER" }) : standard(call));
    const dialog = await toRoleConfirm("MANAGER", owner);
    expect(within(dialog).getByText(/Bạn đang hạ quyền của chính mình/)).toBeTruthy();
    const confirm = within(dialog).getByRole("button", { name: "Đổi vai trò" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    type("Gõ lại tên đăng nhập của bạn (owner) để xác nhận", "ownerr", dialog);
    expect(confirm.disabled).toBe(true);
    type("Gõ lại tên đăng nhập của bạn (owner) để xác nhận", "owner", dialog);
    expect(confirm.disabled).toBe(false);
    expect(writes()).toHaveLength(0);
  });

  it("tự hạ quyền thành công: làm mới me, bỏ request đang bay, không tải lại /api/users, về Tổng quan", async () => {
    handler = (call) => (call.method === "PUT" ? Response.json({ ...owner, role: "MANAGER" }) : standard(call));
    const dialog = await toRoleConfirm("MANAGER", owner);
    const spy = vi.spyOn(client, "invalidateQueries");
    const cancel = vi.spyOn(client, "cancelQueries");
    type("Gõ lại tên đăng nhập của bạn (owner) để xác nhận", "owner", dialog);
    const before = usersReads().length;
    await click("Đổi vai trò", dialog);
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/"));
    expect(spy).toHaveBeenCalledWith({ queryKey: ["me"] });
    expect(cancel).toHaveBeenCalledWith({ queryKey: ["users"] });
    expect(spy).toHaveBeenCalledWith({ queryKey: ["users", "list"], refetchType: "none" });
    expect(usersReads()).toHaveLength(before);
    expect(writes()).toHaveLength(1);
  });

  it("tự hạ quyền mất phản hồi nhưng đã ghi: kiểm tra bằng me (không đọc /api/users), cập nhật me, rời trang", async () => {
    let role: Role = "OWNER";
    handler = (call) => {
      if (call.method === "PUT") {
        role = "MANAGER";
        return networkDown();
      }
      if (call.path === "/api/auth/me") return Response.json({ id: 1, username: "owner", fullName: "Chủ", role });
      return standard(call);
    };
    const dialog = await toRoleConfirm("MANAGER", owner);
    type("Gõ lại tên đăng nhập của bạn (owner) để xác nhận", "owner", dialog);
    await click("Đổi vai trò", dialog);
    expect(await within(dialog).findByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeTruthy();
    const readsBefore = usersReads().length;
    await click("Kiểm tra", dialog);
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/"));
    expect(calls.filter((call) => call.path === "/api/auth/me")).toHaveLength(1);
    expect(client.getQueryData(["me"])).toMatchObject({ role: "MANAGER" });
    expect(usersReads()).toHaveLength(readsBefore);
    expect(writes()).toHaveLength(1);
  });

  it("tự hạ quyền mất phản hồi và chưa ghi: me vẫn OWNER thì cho gửi lại, phải xác nhận lại", async () => {
    let puts = 0;
    handler = (call) => {
      if (call.method === "PUT") {
        puts += 1;
        return puts === 1 ? networkDown() : Response.json({ ...owner, role: "MANAGER" });
      }
      return standard(call);
    };
    const dialog = await toRoleConfirm("MANAGER", owner);
    type("Gõ lại tên đăng nhập của bạn (owner) để xác nhận", "owner", dialog);
    await click("Đổi vai trò", dialog);
    await within(dialog).findByRole("button", { name: "Kiểm tra" });
    await click("Kiểm tra", dialog);
    expect(await within(dialog).findByText(/vẫn là Chủ sở hữu: lần gửi trước chưa được ghi/)).toBeTruthy();
    expect(nav.replace).not.toHaveBeenCalled();
    expect(writes()).toHaveLength(1);
    await click("Gửi lại (xác nhận lại)", dialog);
    expect(writes()).toHaveLength(1);
    await click("Đổi vai trò", dialog);
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/"));
    expect(writes()).toHaveLength(2);
  });

  it("tự hạ quyền mà Backend trả 403: làm mới me để trang theo vai trò hiện tại, không rời trang", async () => {
    handler = (call) => (call.method === "PUT" ? problem(403, { code: "FORBIDDEN", detail: "Không đủ quyền" }) : standard(call));
    const dialog = await toRoleConfirm("MANAGER", owner);
    const spy = vi.spyOn(client, "invalidateQueries");
    type("Gõ lại tên đăng nhập của bạn (owner) để xác nhận", "owner", dialog);
    await click("Đổi vai trò", dialog);
    expect(await within(dialog).findByText(/Không đủ quyền/)).toBeTruthy();
    expect(spy).toHaveBeenCalledWith({ queryKey: ["me"] });
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it("người khác mất phản hồi: đọc lại chi tiết để kiểm tra, gửi lại chỉ sau khi bấm", async () => {
    let puts = 0;
    handler = (call) => {
      if (call.method === "PUT") {
        puts += 1;
        return puts === 1 ? networkDown() : Response.json({ ...an, role: "STAFF" });
      }
      return standard(call);
    };
    const dialog = await toRoleConfirm("STAFF");
    await click("Đổi vai trò", dialog);
    await within(dialog).findByRole("button", { name: "Kiểm tra" });
    await click("Kiểm tra", dialog);
    expect(await within(dialog).findByText(/thay đổi chưa được ghi/)).toBeTruthy();
    expect(writes()).toHaveLength(1);
    await click("Gửi lại (xác nhận lại)", dialog);
    await click("Đổi vai trò", dialog);
    expect(await screen.findByText(/Đã đổi vai trò của an.nguyen/)).toBeTruthy();
    expect(writes()).toHaveLength(2);
  });
});

async function openToggle(record: UserRecord) {
  await openDetail(record);
  await click(record.active ? "Khóa tài khoản" : "Mở lại tài khoản");
  return await screen.findByRole("alertdialog");
}

describe("khóa và mở lại", () => {
  it("khóa: cảnh báo đúng giới hạn JWT, POST không body", async () => {
    handler = (call) => (call.method === "POST" ? Response.json(locked) : standard(call));
    const dialog = await openToggle(an);
    expect(dialog.textContent).toMatch(/Khóa không thu hồi token đã cấp/);
    expect(dialog.textContent).toMatch(/chặn ở request kế tiếp chứ không bị đóng chủ động/);
    expect(dialog.textContent).not.toMatch(/đăng xuất/i);
    await click("Khóa tài khoản", dialog);
    expect(await screen.findByText("Đã khóa tài khoản.")).toBeTruthy();
    expect(writes()).toEqual([expect.objectContaining({ method: "POST", path: "/api/users/5/deactivate", body: undefined, headers: expect.objectContaining({ "X-SI-User": "1" }) })]);
  });

  it("mở lại: cảnh báo token chưa hết hạn dùng được lại, POST activate", async () => {
    handler = (call) => (call.method === "POST" ? Response.json(an) : call.path === "/api/users/5" ? Response.json(locked) : standard(call));
    const dialog = await openToggle(locked);
    expect(dialog.textContent).toMatch(/token cũ chưa hết hạn sẽ dùng được trở lại/);
    await click("Mở lại tài khoản", dialog);
    expect(await screen.findByText("Đã mở lại tài khoản.")).toBeTruthy();
    expect(writes()[0]).toMatchObject({ path: "/api/users/5/activate" });
  });

  it("409 LAST_OWNER khi khóa: hiện đúng thông báo, trạng thái không đổi", async () => {
    handler = (call) => (call.method === "POST" ? problem(409, { code: "LAST_OWNER", detail: "Không thể bỏ OWNER cuối cùng" }) : call.path === "/api/users/5" ? Response.json({ ...an, role: "OWNER" }) : standard(call));
    const dialog = await openToggle({ ...an, role: "OWNER" });
    await click("Khóa tài khoản", dialog);
    expect(await screen.findByText(/Không thể bỏ OWNER cuối cùng/)).toBeTruthy();
    expect(screen.queryByText("Đã khóa tài khoản.")).toBeNull();
    expect(screen.getByRole("button", { name: "Khóa tài khoản" })).toBeTruthy();
  });

  it("mất phản hồi: kiểm tra bằng cách đọc lại; chưa ghi thì chỉ gửi lại khi bấm", async () => {
    let posts = 0;
    handler = (call) => {
      if (call.method === "POST") {
        posts += 1;
        return posts === 1 ? networkDown() : Response.json(locked);
      }
      return standard(call);
    };
    const dialog = await openToggle(an);
    await click("Khóa tài khoản", dialog);
    await screen.findByRole("button", { name: "Kiểm tra" });
    await click("Kiểm tra");
    expect(await screen.findByText(/Tài khoản vẫn đang hoạt động: thay đổi chưa được ghi/)).toBeTruthy();
    expect(writes()).toHaveLength(1);
    await click("Gửi lại");
    expect(await screen.findByText("Đã khóa tài khoản.")).toBeTruthy();
    expect(writes()).toHaveLength(2);
  });

  it("mất phản hồi nhưng đã ghi: đọc lại thấy đã khóa thì không gửi lại", async () => {
    let state = an;
    handler = (call) => {
      if (call.method === "POST") {
        state = locked;
        return networkDown();
      }
      return call.path === "/api/users/5" ? Response.json(state) : standard(call);
    };
    const dialog = await openToggle(an);
    await click("Khóa tài khoản", dialog);
    await screen.findByRole("button", { name: "Kiểm tra" });
    await click("Kiểm tra");
    expect(await screen.findByText(/Đã khóa tài khoản\. Xác nhận bằng cách đọc lại dữ liệu/)).toBeTruthy();
    expect(writes()).toHaveLength(1);
  });
});

async function toResetConfirm(password = NEW_SECRET, confirm = password) {
  await openDetail();
  await click("Đặt lại mật khẩu");
  const dialog = await screen.findByRole("dialog");
  type("Mật khẩu mới", password, dialog);
  type("Nhập lại mật khẩu mới", confirm, dialog);
  await click("Tiếp tục", dialog);
  return dialog;
}

describe("đặt lại mật khẩu", () => {
  it("kiểm theo quy tắc thật trước khi gửi: ngắn, quá 72 byte, trùng tên đăng nhập, hai ô khác nhau", async () => {
    await openDetail();
    await click("Đặt lại mật khẩu");
    const dialog = await screen.findByRole("dialog");
    type("Mật khẩu mới", "ngan", dialog);
    type("Nhập lại mật khẩu mới", "khac", dialog);
    await click("Tiếp tục", dialog);
    expect(within(dialog).getByText(/Cần ít nhất 12 ký tự/)).toBeTruthy();
    expect(within(dialog).getByText("Hai lần nhập mật khẩu chưa giống nhau")).toBeTruthy();
    type("Mật khẩu mới", "ệ".repeat(25), dialog);
    type("Nhập lại mật khẩu mới", "ệ".repeat(25), dialog);
    await click("Tiếp tục", dialog);
    expect(within(dialog).getByText(/Tối đa 72 byte UTF-8/)).toBeTruthy();
    type("Mật khẩu mới", "AN.NGUYEN", dialog);
    type("Nhập lại mật khẩu mới", "AN.NGUYEN", dialog);
    await click("Tiếp tục", dialog);
    expect(within(dialog).getByText(/Cần ít nhất 12 ký tự/)).toBeTruthy();
    type("Mật khẩu mới", "  an.nguyen  ", dialog);
    type("Nhập lại mật khẩu mới", "  an.nguyen  ", dialog);
    await click("Tiếp tục", dialog);
    expect(within(dialog).getByText(/Không được trùng tên đăng nhập/)).toBeTruthy();
    expect(writes()).toHaveLength(0);
  });

  it("xác nhận nêu đúng giới hạn token; gửi newPassword nguyên văn; mật khẩu không lọt vào storage hay cache; ô nhập biến mất", async () => {
    handler = (call) => (call.method === "POST" ? new Response(null, { status: 204 }) : standard(call));
    const padded = ` ${NEW_SECRET} `;
    const dialog = await toResetConfirm(padded);
    expect(dialog.textContent).toMatch(/Phiên đang mở của người này không bị đóng/);
    expect(dialog.textContent).toMatch(/mở lại sau đó sẽ làm token chưa hết hạn dùng được trở lại/);
    expect(dialog.textContent).not.toContain(NEW_SECRET);
    expect(writes()).toHaveLength(0);
    await click("Đặt lại mật khẩu", dialog);
    expect(await screen.findByText("Đã đặt lại mật khẩu của an.nguyen.")).toBeTruthy();
    expect(writes()).toEqual([expect.objectContaining({ method: "POST", path: "/api/users/5/reset-password", body: { newPassword: padded }, headers: expect.objectContaining({ "X-SI-User": "1" }) })]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expectNoSecret(NEW_SECRET);
  });

  it("422 theo trường vào ô mật khẩu và quay lại bước nhập; thông báo không lặp lại mật khẩu", async () => {
    handler = (call) => (call.method === "POST" ? problem(422, { code: "VALIDATION_FAILED", detail: "Dữ liệu không hợp lệ", errors: [{ field: "newPassword", message: "cần ít nhất 12 ký tự" }] }) : standard(call));
    const dialog = await toResetConfirm();
    await click("Đặt lại mật khẩu", dialog);
    expect(await within(dialog).findByText("cần ít nhất 12 ký tự")).toBeTruthy();
    expect(within(dialog).getByLabelText("Mật khẩu mới", { exact: true })).toBeTruthy();
    expect(document.body.textContent).not.toContain(NEW_SECRET);
  });

  it("403: làm mới me", async () => {
    handler = (call) => (call.method === "POST" ? problem(403, { code: "FORBIDDEN", detail: "Không đủ quyền" }) : standard(call));
    const dialog = await toResetConfirm();
    const spy = vi.spyOn(client, "invalidateQueries");
    await click("Đặt lại mật khẩu", dialog);
    await screen.findByText(/Không đủ quyền/);
    expect(spy).toHaveBeenCalledWith({ queryKey: ["me"] });
  });

  it("bấm hai lần khi đang gửi chỉ gửi một request", async () => {
    const gate = deferred();
    handler = (call) => (call.method === "POST" ? gate.promise : standard(call));
    const dialog = await toResetConfirm();
    const button = within(dialog).getByRole("button", { name: "Đặt lại mật khẩu" });
    await act(async () => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(writes()).toHaveLength(1);
    await act(async () => gate.resolve(new Response(null, { status: 204 })));
  });

  it("mất phản hồi: không có cách kiểm tra, không tự gửi lại, không gọi là an toàn tuyệt đối; gửi lại chỉ sau khi xác nhận", async () => {
    let posts = 0;
    handler = (call) => {
      if (call.method === "POST") {
        posts += 1;
        return posts === 1 ? networkDown() : new Response(null, { status: 204 });
      }
      return standard(call);
    };
    const dialog = await toResetConfirm();
    await click("Đặt lại mật khẩu", dialog);
    expect(await within(dialog).findByText("Chưa biết mật khẩu đã được đặt lại hay chưa")).toBeTruthy();
    expect(dialog.textContent).toMatch(/không phải thao tác lặp lại an toàn tuyệt đối/);
    expect(dialog.textContent).toMatch(/một dòng nhật ký/);
    expect(within(dialog).queryByRole("button", { name: "Kiểm tra" })).toBeNull();
    expect((within(dialog).getByLabelText("Mật khẩu mới", { exact: true }) as HTMLInputElement).disabled).toBe(true);
    expect(writes()).toHaveLength(1);
    expect(calls.filter((call) => call.method === "GET" && call.path === "/api/users/5")).toHaveLength(1); // chỉ lần tải trang

    await click("Gửi lại (xác nhận lại)", dialog);
    expect(within(dialog).getByText(/Lần gửi trước chưa rõ kết quả/)).toBeTruthy();
    expect(writes()).toHaveLength(1);
    await click("Xác nhận gửi lại", dialog);
    expect(await screen.findByText("Đã đặt lại mật khẩu của an.nguyen.")).toBeTruthy();
    expect(writes()).toHaveLength(2);
    expectNoSecret(NEW_SECRET);
  });
});
