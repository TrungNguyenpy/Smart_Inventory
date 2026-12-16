import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SupplierDetail } from "@/components/suppliers/supplier-detail";
import { SupplierForm } from "@/components/suppliers/supplier-form";
import { SupplierList } from "@/components/suppliers/supplier-list";
import { SupplierCreate, SupplierEdit } from "@/components/suppliers/supplier-pages";
import type { Role } from "@/lib/auth";
import type { Supplier } from "@/lib/catalog";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), query: "" }));
const session = vi.hoisted(() => ({ role: "OWNER" as Role }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/suppliers",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ user: { id: 7, username: "u", fullName: "U", role: session.role }, logout: vi.fn() }),
}));

// Dữ liệu dưới đây chỉ dùng trong test.
const supplier: Supplier = { id: 5, name: "Công ty Sữa Việt", leadTimeDays: 3, active: true };
const paged = <T,>(items: T[]) => ({ items, page: 0, size: 20, totalItems: items.length, totalPages: items.length ? 1 : 0 });
const problem = (status: number, body: object) => Response.json(body, { status, headers: { "Content-Type": "application/problem+json" } });

type Call = { method: string; path: string; body: unknown; headers: Record<string, string> };
let calls: Call[];
let handler: (call: Call) => Response | Promise<Response>;
const writes = () => calls.filter((call) => call.method !== "GET");

beforeEach(() => {
  calls = [];
  nav.push.mockReset();
  nav.replace.mockReset();
  nav.query = "";
  session.role = "OWNER";
  sessionStorage.clear();
  handler = () => Response.json({});
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const [path] = [String(input)];
      const call: Call = { method: init?.method ?? "GET", path, body: init?.body ? JSON.parse(String(init.body)) : undefined, headers: (init?.headers ?? {}) as Record<string, string> };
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

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = (name = "Lưu") => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

describe("danh sách nhà cung cấp", () => {
  beforeEach(() => {
    handler = () => Response.json(paged([supplier, { id: 6, name: "Cũ", leadTimeDays: null, active: false }]));
  });

  it("OWNER và MANAGER có nút Thêm, STAFF chỉ đọc", async () => {
    for (const [role, expected] of [["OWNER", 1], ["MANAGER", 1], ["STAFF", 0]] as const) {
      session.role = role;
      const view = ui(<SupplierList />);
      await screen.findByText("Công ty Sữa Việt");
      expect(screen.queryAllByRole("link", { name: "Thêm nhà cung cấp" })).toHaveLength(expected);
      view.unmount();
    }
  });

  it("hiện thời gian giao, trạng thái và dùng đúng tham số API", async () => {
    nav.query = "q=sua&active=true&page=1";
    ui(<SupplierList />);
    await screen.findByText("Công ty Sữa Việt");
    expect(calls[0]!.path).toBe("/api/suppliers?q=sua&active=true&page=1");
    const rows = screen.getAllByRole("row");
    expect(within(rows[1]!).getByText("3")).toBeTruthy();
    expect(within(rows[1]!).getByText("Đang hoạt động")).toBeTruthy();
    expect(within(rows[2]!).getByText("—")).toBeTruthy();
    expect(within(rows[2]!).getByText("Ngừng hoạt động")).toBeTruthy();
  });
});

describe("quyền truy cập form", () => {
  it("STAFF vào trang tạo hoặc sửa thấy Không có quyền và không gửi request nào", () => {
    session.role = "STAFF";
    for (const node of [<SupplierCreate key="a" />, <SupplierEdit key="b" supplierId={5} />]) {
      const view = ui(node);
      expect(screen.getByText("Không có quyền truy cập")).toBeTruthy();
      view.unmount();
    }
    expect(calls).toHaveLength(0);
  });
});

describe("form tạo", () => {
  it("kiểm tra ở trình duyệt, không gửi khi sai", async () => {
    ui(<SupplierForm />);
    await save();
    expect(screen.getByText("Nhập tên nhà cung cấp")).toBeTruthy();
    type("Tên nhà cung cấp", "A");
    type("Thời gian giao (ngày)", "1,5");
    await save();
    expect(screen.getByText(/Chỉ nhập chữ số/)).toBeTruthy();
    type("Tên nhà cung cấp", "x".repeat(101));
    await save();
    expect(screen.getByText("Tối đa 100 ký tự")).toBeTruthy();
    expect(writes()).toHaveLength(0);
  });

  it("gửi tên đã cắt khoảng trắng, kèm X-SI-User, rồi chuyển sang chi tiết có thông báo", async () => {
    handler = (call) => (call.method === "POST" ? Response.json({ ...supplier, id: 9, name: "Công ty A", leadTimeDays: 5 }, { status: 201 }) : Response.json(paged([])));
    ui(<SupplierForm />);
    type("Tên nhà cung cấp", "  Công ty A  ");
    type("Thời gian giao (ngày)", " 5 ");
    await save();
    expect(writes()).toHaveLength(1);
    expect(writes()[0]).toMatchObject({ method: "POST", path: "/api/suppliers", body: { name: "Công ty A", leadTimeDays: 5 } });
    expect(writes()[0]!.headers["X-SI-User"]).toBe("7");
    expect(nav.push).toHaveBeenCalledWith("/suppliers/9?notice=created");
    expect(sessionStorage.length).toBe(0);
  });

  it("để trống thời gian giao thì gửi null", async () => {
    handler = () => Response.json({ ...supplier, id: 9, leadTimeDays: null }, { status: 201 });
    ui(<SupplierForm />);
    type("Tên nhà cung cấp", "Công ty A");
    await save();
    expect(writes()[0]!.body).toEqual({ name: "Công ty A", leadTimeDays: null });
  });

  it("bấm hai lần chỉ gửi một request", async () => {
    let release!: (response: Response) => void;
    handler = () => new Promise<Response>((resolve) => (release = resolve));
    ui(<SupplierForm />);
    type("Tên nhà cung cấp", "Công ty A");
    const form = screen.getByRole("button", { name: "Lưu" }).closest("form")!;
    await act(async () => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(writes()).toHaveLength(1);
    expect((screen.getByLabelText("Tên nhà cung cấp") as HTMLInputElement).disabled).toBe(true);
    await act(async () => release(Response.json({ ...supplier, id: 9 }, { status: 201 })));
  });

  it("409 trùng tên: lỗi ở ô tên, nội dung giữ nguyên, không kết luận lần trước thành công", async () => {
    handler = () => problem(409, { code: "SUPPLIER_NAME_TAKEN", detail: "Tên nhà cung cấp này đã được sử dụng." });
    ui(<SupplierForm />);
    type("Tên nhà cung cấp", "Công ty A");
    await save();
    expect(await screen.findByText(/chưa thể kết luận đó là bản ghi của bạn/)).toBeTruthy();
    expect((screen.getByLabelText("Tên nhà cung cấp") as HTMLInputElement).value).toBe("Công ty A");
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("422 theo trường vào đúng ô", async () => {
    handler = () =>
      problem(422, { code: "VALIDATION_FAILED", detail: "Dữ liệu không hợp lệ", errors: [{ field: "name", message: "từ 1 đến 100 ký tự" }, { field: "leadTimeDays", message: "phải >= 0" }] });
    ui(<SupplierForm />);
    type("Tên nhà cung cấp", "A");
    await save();
    expect(await screen.findByText("từ 1 đến 100 ký tự")).toBeTruthy();
    expect(screen.getByText("phải >= 0")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("403 do bị hạ quyền: hiện lỗi và làm mới vai trò để menu, nút khớp", async () => {
    handler = () => problem(403, { code: "FORBIDDEN", detail: "Bạn không có quyền." });
    ui(<SupplierForm />);
    const invalidate = vi.spyOn(client, "invalidateQueries");
    type("Tên nhà cung cấp", "Công ty A");
    await save();
    expect(await screen.findByText("Bạn không có quyền.")).toBeTruthy();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["me"] });
    expect(screen.queryByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeNull();
  });

  it("401 hết phiên: không hiện lỗi chồng lên hộp đăng nhập lại, form giữ nguyên và gửi lại được", async () => {
    handler = () => problem(401, { code: "UNAUTHENTICATED", detail: "Phiên đã hết." });
    ui(<SupplierForm />);
    type("Tên nhà cung cấp", "Công ty A");
    await save();
    await waitFor(() => expect((screen.getByLabelText("Tên nhà cung cấp") as HTMLInputElement).disabled).toBe(false));
    expect(screen.queryByRole("alert")).toBeNull();
    expect((screen.getByLabelText("Tên nhà cung cấp") as HTMLInputElement).value).toBe("Công ty A");
  });

  describe("kết quả chưa rõ", () => {
    function lostResponse(then: (call: Call) => Response) {
      handler = (call) => {
        if (call.method === "POST") throw new TypeError("Failed to fetch");
        return then(call);
      };
    }

    it("khóa form, không tự gửi lại, chỉ cho gửi lại sau khi kiểm tra thấy chưa có", async () => {
      lostResponse(() => Response.json(paged([])));
      ui(<SupplierForm />);
      type("Tên nhà cung cấp", "Công ty A");
      await save();
      expect(await screen.findByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeTruthy();
      expect(writes()).toHaveLength(1);
      expect((screen.getByLabelText("Tên nhà cung cấp") as HTMLInputElement).disabled).toBe(true);
      expect((screen.getByRole("button", { name: "Gửi lại" }) as HTMLButtonElement).disabled).toBe(true);
      expect(sessionStorage.length).toBe(1); // nháp được giữ

      await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Kiểm tra" })));
      expect(await screen.findByText(/Chưa thấy nhà cung cấp tên này/)).toBeTruthy();
      expect(calls.at(-1)!.path).toBe("/api/suppliers?q=C%C3%B4ng+ty+A&size=100&page=0");
      expect((screen.getByLabelText("Tên nhà cung cấp") as HTMLInputElement).disabled).toBe(false);

      handler = () => Response.json({ ...supplier, id: 9, name: "Công ty A" }, { status: 201 });
      await save("Gửi lại");
      expect(writes()).toHaveLength(2);
      expect(nav.push).toHaveBeenCalledWith("/suppliers/9?notice=created");
    });

    it("thấy bản ghi trùng tên: không kết luận là của mình, đưa liên kết mở bản ghi", async () => {
      lostResponse(() => Response.json(paged([{ ...supplier, id: 12, name: "Công ty A" }])));
      ui(<SupplierForm />);
      type("Tên nhà cung cấp", "Công ty A");
      await save();
      await act(async () => void fireEvent.click(await screen.findByRole("button", { name: "Kiểm tra" })));
      expect(await screen.findByText(/Chưa thể kết luận đó là lần gửi trước của bạn hay do người khác tạo/)).toBeTruthy();
      expect(screen.getByRole("link", { name: "Mở bản ghi" }).getAttribute("href")).toBe("/suppliers/12");
      expect(nav.push).not.toHaveBeenCalled();
    });

    it("kiểm tra thất bại thì vẫn khóa, không cho gửi lại", async () => {
      lostResponse(() => problem(503, { code: "BACKEND_UNAVAILABLE", detail: "Máy chủ bận." }));
      ui(<SupplierForm />);
      type("Tên nhà cung cấp", "Công ty A");
      await save();
      await act(async () => void fireEvent.click(await screen.findByRole("button", { name: "Kiểm tra" })));
      expect(await screen.findByText("Máy chủ bận.")).toBeTruthy();
      expect((screen.getByLabelText("Tên nhà cung cấp") as HTMLInputElement).disabled).toBe(true);
      expect(writes()).toHaveLength(1);
    });

    it("500 cũng là chưa rõ kết quả", async () => {
      handler = () => problem(500, { code: "INTERNAL_ERROR", detail: "Lỗi máy chủ." });
      ui(<SupplierForm />);
      type("Tên nhà cung cấp", "Công ty A");
      await save();
      expect(await screen.findByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeTruthy();
    });
  });

  describe("nháp", () => {
    it("lưu khi gõ, khôi phục khi mở lại, bỏ nháp được; không có khóa mật khẩu", () => {
      const first = ui(<SupplierForm />);
      type("Tên nhà cung cấp", "Công ty A");
      const stored = sessionStorage.getItem("si:draft:7:supplier-new")!;
      expect(JSON.parse(stored).data).toEqual({ name: "Công ty A", leadTimeDays: "" });
      expect(stored).not.toMatch(/password/i);
      first.unmount();

      ui(<SupplierForm />);
      expect((screen.getByLabelText("Tên nhà cung cấp") as HTMLInputElement).value).toBe("Công ty A");
      expect(screen.getByText(/Đã khôi phục bản nháp/)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Bỏ nháp" }));
      expect((screen.getByLabelText("Tên nhà cung cấp") as HTMLInputElement).value).toBe("");
      expect(sessionStorage.length).toBe(0);
    });

    it("xóa hết nội dung thì xóa nháp", () => {
      ui(<SupplierForm />);
      type("Tên nhà cung cấp", "A");
      type("Tên nhà cung cấp", "  ");
      expect(sessionStorage.length).toBe(0);
    });
  });

  it("Hủy khi đã nhập thì hỏi trước, ở lại thì không rời trang", async () => {
    ui(<SupplierForm />);
    type("Tên nhà cung cấp", "A");
    fireEvent.click(screen.getByRole("button", { name: "Hủy" }));
    expect(nav.push).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Ở lại" }));
    expect(nav.push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Hủy" }));
    fireEvent.click(await screen.findByRole("button", { name: "Rời đi" }));
    expect(nav.push).toHaveBeenCalledWith("/suppliers");
  });

  it("Hủy khi chưa nhập gì thì đi ngay, không hỏi", () => {
    ui(<SupplierForm />);
    fireEvent.click(screen.getByRole("button", { name: "Hủy" }));
    expect(nav.push).toHaveBeenCalledWith("/suppliers");
  });

  it("gợi ý (không chặn) khi tên chỉ khác chữ hoa thường", async () => {
    handler = () => Response.json(paged([{ ...supplier, id: 12, name: "công ty a" }]));
    ui(<SupplierForm />);
    type("Tên nhà cung cấp", "Công ty A");
    await act(async () => void fireEvent.blur(screen.getByLabelText("Tên nhà cung cấp")));
    expect(await screen.findByText(/khác chữ hoa\/thường/)).toBeTruthy();
    expect(writes()).toHaveLength(0);
  });
});

describe("form sửa", () => {
  const current = (overrides: Partial<Supplier> = {}) => ({ ...supplier, ...overrides });

  it("khởi tạo từ chi tiết, chưa đổi gì thì không cho lưu", () => {
    ui(<SupplierForm supplier={supplier} />);
    expect((screen.getByLabelText("Tên nhà cung cấp") as HTMLInputElement).value).toBe("Công ty Sữa Việt");
    expect((screen.getByLabelText("Thời gian giao (ngày)") as HTMLInputElement).value).toBe("3");
    expect((screen.getByRole("button", { name: "Lưu" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("đọc lại rồi PUT đủ cả hai trường", async () => {
    handler = (call) => (call.method === "PUT" ? Response.json(current({ name: "Mới" })) : Response.json(current()));
    ui(<SupplierForm supplier={supplier} />);
    type("Tên nhà cung cấp", "Mới");
    await save();
    expect(calls.map((call) => call.method)).toEqual(["GET", "PUT"]);
    expect(calls[1]).toMatchObject({ path: "/api/suppliers/5", body: { name: "Mới", leadTimeDays: 3 } });
    expect(nav.push).toHaveBeenCalledWith("/suppliers/5?notice=updated");
  });

  it("để trống thời gian giao phải xác nhận xóa, rồi gửi null", async () => {
    handler = (call) => (call.method === "PUT" ? Response.json(current({ leadTimeDays: null })) : Response.json(current()));
    ui(<SupplierForm supplier={supplier} />);
    type("Thời gian giao (ngày)", "");
    await save();
    expect(calls).toHaveLength(0);
    expect(await screen.findByText(/Lưu sẽ xóa thời gian giao hiện có \(3 ngày\)/)).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Xóa và lưu" })));
    expect(calls.map((call) => call.method)).toEqual(["GET", "PUT"]);
    expect(calls[1]!.body).toEqual({ name: "Công ty Sữa Việt", leadTimeDays: null });
  });

  it("đọc lại thất bại thì không gửi PUT và nói rõ chưa gửi gì", async () => {
    handler = () => problem(404, { code: "NOT_FOUND", detail: "Không tìm thấy nhà cung cấp." });
    ui(<SupplierForm supplier={supplier} />);
    type("Tên nhà cung cấp", "Mới");
    await save();
    expect(await screen.findByText("Không tìm thấy nhà cung cấp.")).toBeTruthy();
    expect(screen.getByText(/Chưa gửi thay đổi nào/)).toBeTruthy();
    expect(writes()).toHaveLength(0);
  });

  describe("dữ liệu đã đổi bởi người khác", () => {
    it("hiện giá trị bạn nhập và giá trị hiện tại, chưa gửi PUT", async () => {
      handler = () => Response.json(current({ name: "Tên do người khác sửa", leadTimeDays: 9 }));
      ui(<SupplierForm supplier={supplier} />);
      type("Tên nhà cung cấp", "Tên của tôi");
      await save();
      const dialog = await screen.findByRole("dialog");
      const rows = within(dialog).getAllByRole("row");
      expect(within(rows[1]!).getByText("Tên của tôi")).toBeTruthy();
      expect(within(rows[1]!).getByText("Tên do người khác sửa")).toBeTruthy();
      expect(within(rows[2]!).getByText("9")).toBeTruthy();
      expect(writes()).toHaveLength(0);
    });

    it("Ghi đè: đọc lại lần nữa ngay trước khi gửi; không đổi thì gửi PUT", async () => {
      const other = current({ name: "Tên do người khác sửa" });
      handler = (call) => (call.method === "PUT" ? Response.json(current({ name: "Tên của tôi" })) : Response.json(other));
      ui(<SupplierForm supplier={supplier} />);
      type("Tên nhà cung cấp", "Tên của tôi");
      await save();
      await act(async () => void fireEvent.click(await screen.findByRole("button", { name: "Ghi đè bằng nội dung của tôi" })));
      expect(calls.map((call) => call.method)).toEqual(["GET", "GET", "PUT"]);
      expect(calls[2]!.body).toEqual({ name: "Tên của tôi", leadTimeDays: 3 });
      expect(nav.push).toHaveBeenCalledWith("/suppliers/5?notice=updated");
    });

    it("Ghi đè mà dữ liệu lại vừa đổi: hộp thoại hiện lại với giá trị mới, không gửi PUT", async () => {
      let reads = 0;
      handler = () => Response.json(current({ name: reads++ === 0 ? "Bản người khác 1" : "Bản người khác 2" }));
      ui(<SupplierForm supplier={supplier} />);
      type("Tên nhà cung cấp", "Tên của tôi");
      await save();
      await act(async () => void fireEvent.click(await screen.findByRole("button", { name: "Ghi đè bằng nội dung của tôi" })));
      expect(await screen.findByText("Bản người khác 2")).toBeTruthy();
      expect(writes()).toHaveLength(0);
    });

    it("Tải lại: bỏ nội dung của mình, lấy bản hiện tại làm mốc mới", async () => {
      handler = () => Response.json(current({ name: "Tên do người khác sửa" }));
      ui(<SupplierForm supplier={supplier} />);
      type("Tên nhà cung cấp", "Tên của tôi");
      await save();
      fireEvent.click(await screen.findByRole("button", { name: "Tải lại dữ liệu hiện tại" }));
      expect((screen.getByLabelText("Tên nhà cung cấp") as HTMLInputElement).value).toBe("Tên do người khác sửa");
      expect((screen.getByRole("button", { name: "Lưu" }) as HTMLButtonElement).disabled).toBe(true);
    });

    it("người khác sửa trùng đúng nội dung của mình thì không có gì để ghi đè, gửi luôn", async () => {
      handler = (call) => (call.method === "PUT" ? Response.json(current({ name: "Mới" })) : Response.json(current({ name: "Mới", leadTimeDays: 3 })));
      ui(<SupplierForm supplier={supplier} />);
      type("Tên nhà cung cấp", "Mới");
      await save();
      expect(calls.map((call) => call.method)).toEqual(["GET", "PUT"]);
    });
  });

  it("PUT mất phản hồi: kiểm tra thấy đã lưu thì kết thúc, không gửi lại", async () => {
    let saved = false;
    handler = (call) => {
      if (call.method === "PUT") {
        saved = true;
        throw new TypeError("Failed to fetch");
      }
      return Response.json(saved ? current({ name: "Mới" }) : current());
    };
    ui(<SupplierForm supplier={supplier} />);
    type("Tên nhà cung cấp", "Mới");
    await save();
    await act(async () => void fireEvent.click(await screen.findByRole("button", { name: "Kiểm tra" })));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/suppliers/5?notice=updated"));
    expect(writes()).toHaveLength(1);
  });

  it("PUT mất phản hồi: kiểm tra thấy chưa ghi thì cho gửi lại, có đọc lại trước khi gửi", async () => {
    let failOnce = true;
    handler = (call) => {
      if (call.method === "PUT" && failOnce) {
        failOnce = false;
        throw new TypeError("Failed to fetch");
      }
      return call.method === "PUT" ? Response.json(current({ name: "Mới" })) : Response.json(current());
    };
    ui(<SupplierForm supplier={supplier} />);
    type("Tên nhà cung cấp", "Mới");
    await save();
    await act(async () => void fireEvent.click(await screen.findByRole("button", { name: "Kiểm tra" })));
    expect(await screen.findByText(/lần gửi trước chưa được ghi/)).toBeTruthy();
    await save("Gửi lại");
    expect(calls.map((call) => call.method)).toEqual(["GET", "PUT", "GET", "GET", "PUT"]);
  });
});

describe("chi tiết nhà cung cấp", () => {
  beforeEach(() => {
    handler = () => Response.json(supplier);
  });

  it("STAFF chỉ đọc: không có Sửa hay Ngừng hoạt động", async () => {
    session.role = "STAFF";
    ui(<SupplierDetail supplierId={5} />);
    await screen.findByRole("heading", { name: "Công ty Sữa Việt" });
    expect(screen.queryByRole("link", { name: "Sửa" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Ngừng hoạt động" })).toBeNull();
  });

  it("mọi vai trò có liên kết sang danh sách SKU của nhà cung cấp này", async () => {
    for (const role of ["OWNER", "MANAGER", "STAFF"] as const) {
      session.role = role;
      const view = ui(<SupplierDetail supplierId={5} />);
      await screen.findByRole("heading", { name: "Công ty Sữa Việt" });
      expect(screen.getByRole("link", { name: "SKU của nhà cung cấp này" }).getAttribute("href")).toBe("/skus?supplierId=5");
      view.unmount();
    }
  });

  it("hiện thông báo từ ?notice= rồi gỡ tham số khỏi URL", async () => {
    nav.query = "notice=created";
    ui(<SupplierDetail supplierId={5} />);
    expect(await screen.findByRole("status", { name: "" })).toBeTruthy();
    expect(screen.getByText("Đã tạo.")).toBeTruthy();
    expect(nav.replace).toHaveBeenCalledWith("/suppliers", { scroll: false });
  });

  it("ngừng hoạt động phải xác nhận, rồi POST không body", async () => {
    handler = (call) => (call.method === "POST" ? Response.json({ ...supplier, active: false }) : Response.json(supplier));
    ui(<SupplierDetail supplierId={5} />);
    fireEvent.click(await screen.findByRole("button", { name: "Ngừng hoạt động" }));
    expect(writes()).toHaveLength(0);
    await act(async () => void fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Ngừng hoạt động" })));
    expect(writes()).toHaveLength(1);
    expect(writes()[0]).toMatchObject({ method: "POST", path: "/api/suppliers/5/deactivate", body: undefined });
    expect(writes()[0]!.headers["X-SI-User"]).toBe("7");
    expect(await screen.findByText("Đã ngừng hoạt động nhà cung cấp.")).toBeTruthy();
  });

  it("mất phản hồi: phải kiểm tra trước khi gửi lại, kiểm tra thấy đã đổi thì kết thúc", async () => {
    let applied = false;
    handler = (call) => {
      if (call.method === "POST") {
        applied = true;
        throw new TypeError("Failed to fetch");
      }
      return Response.json({ ...supplier, active: !applied });
    };
    ui(<SupplierDetail supplierId={5} />);
    fireEvent.click(await screen.findByRole("button", { name: "Ngừng hoạt động" }));
    await act(async () => void fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Ngừng hoạt động" })));
    expect(await screen.findByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Gửi lại" })).toBeNull();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Kiểm tra" })));
    expect(await screen.findByText(/Xác nhận bằng cách đọc lại dữ liệu/)).toBeTruthy();
    expect(writes()).toHaveLength(1);
  });

  it("mất phản hồi: kiểm tra thấy chưa đổi thì mới có nút Gửi lại", async () => {
    let failOnce = true;
    handler = (call) => {
      if (call.method === "POST" && failOnce) {
        failOnce = false;
        throw new TypeError("Failed to fetch");
      }
      return call.method === "POST" ? Response.json({ ...supplier, active: false }) : Response.json(supplier);
    };
    ui(<SupplierDetail supplierId={5} />);
    fireEvent.click(await screen.findByRole("button", { name: "Ngừng hoạt động" }));
    await act(async () => void fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Ngừng hoạt động" })));
    await act(async () => void fireEvent.click(await screen.findByRole("button", { name: "Kiểm tra" })));
    await act(async () => void fireEvent.click(await screen.findByRole("button", { name: "Gửi lại" })));
    expect(writes()).toHaveLength(2);
    expect(await screen.findByText("Đã ngừng hoạt động nhà cung cấp.")).toBeTruthy();
  });

  it("403 do vừa bị hạ quyền: hiện lỗi, không coi là chưa rõ", async () => {
    handler = (call) => (call.method === "POST" ? problem(403, { code: "FORBIDDEN", detail: "Bạn không có quyền." }) : Response.json(supplier));
    ui(<SupplierDetail supplierId={5} />);
    fireEvent.click(await screen.findByRole("button", { name: "Ngừng hoạt động" }));
    const invalidate = vi.spyOn(client, "invalidateQueries");
    await act(async () => void fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Ngừng hoạt động" })));
    expect(await screen.findByText("Bạn không có quyền.")).toBeTruthy();
    expect(screen.queryByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeNull();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["me"] });
  });
});
