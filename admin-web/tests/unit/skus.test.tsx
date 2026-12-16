import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SkuDetail } from "@/components/skus/sku-detail";
import { SkuForm } from "@/components/skus/sku-form";
import { SkuList } from "@/components/skus/sku-list";
import { SkuCreate, SkuEdit } from "@/components/skus/sku-pages";
import type { Role } from "@/lib/auth";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), query: "" }));
const session = vi.hoisted(() => ({ role: "OWNER" as Role }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/skus",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ user: { id: 7, username: "u", fullName: "U", role: session.role }, logout: vi.fn() }),
}));

// Dữ liệu dưới đây chỉ dùng trong test.
const suppliers = [
  { id: 3, name: "Công ty Sữa Việt", leadTimeDays: 3, active: true },
  { id: 4, name: "Nhà cung cấp Cũ", leadTimeDays: null, active: false },
  { id: 8, name: "Đại lý B", leadTimeDays: 1, active: true },
];
const detail = {
  id: 5,
  code: "SUA-01",
  name: "Sữa tươi",
  category: "Sữa",
  baseUnit: "ml",
  trackExpiry: true,
  minStock: 1000,
  supplierId: 3,
  leadTimeDays: 2,
  reviewDays: 7,
  safetyDays: 2,
  expiryWarnDays: 7,
  shelfLifeDays: 10,
  manualDailyUsage: 12.5,
  orderPackQty: 12000,
  moqQty: 24000,
  active: true,
  createdAt: "2026-12-01T00:00:00+07:00",
  units: [
    { id: 1, code: "ml", factor: 1 },
    { id: 2, code: "thùng", factor: 12000 },
  ],
};
const listItem = (over: object = {}) => ({ id: 5, code: "SUA-01", name: "Sữa tươi", category: "Sữa", baseUnit: "ml", trackExpiry: true, minStock: 1000, supplierId: 3, active: true, ...over });
const paged = <T,>(items: T[]) => ({ items, page: 0, size: 20, totalItems: items.length, totalPages: items.length ? 1 : 0 });
const problem = (status: number, body: object) => Response.json(body, { status, headers: { "Content-Type": "application/problem+json" } });

/** Văn bản JSON gốc của chi tiết SKU, số được ghép nguyên văn (12.500, số rất lớn). */
function skuText(over: Record<string, unknown> = {}, raw: Record<string, string> = {}): string {
  const body = { ...detail, ...over } as Record<string, unknown>;
  let out = JSON.stringify(body);
  const literal = { manualDailyUsage: "12.500", ...raw };
  for (const [key, value] of Object.entries(literal)) out = out.replace(new RegExp(`"${key}":[^,}]+`), `"${key}":${value}`);
  return out;
}
const skuResponse = (over: Record<string, unknown> = {}, raw: Record<string, string> = {}) => new Response(skuText(over, raw), { headers: { "Content-Type": "application/json" } });

type Call = { method: string; path: string; body: Record<string, unknown> | undefined; headers: Record<string, string> };
let calls: Call[];
let handler: (call: Call) => Response | Promise<Response>;
const writes = () => calls.filter((call) => call.method !== "GET");

/** Mặc định: bảng tra NCC và chi tiết SKU 5; từng test ghi đè phần cần khác. */
const standard = (call: Call): Response => {
  if (call.path.startsWith("/api/suppliers")) return Response.json(paged(suppliers));
  if (call.method === "GET" && call.path === "/api/skus/5") return skuResponse();
  return Response.json({});
};

beforeEach(() => {
  calls = [];
  nav.push.mockReset();
  nav.replace.mockReset();
  nav.query = "";
  session.role = "OWNER";
  sessionStorage.clear();
  handler = standard;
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

const control = (label: string | RegExp) => screen.getByLabelText(label) as HTMLInputElement & HTMLSelectElement;
const type = (label: string | RegExp, value: string) => fireEvent.change(control(label), { target: { value } });
const click = (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const save = (name: string | RegExp = "Lưu") => click(name);
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

async function fillNew(over: Record<string, string> = {}) {
  await screen.findByRole("option", { name: "Công ty Sữa Việt" });
  const values: Record<string, string> = { "Mã SKU": "sua-01", "Tên SKU": "Sữa tươi", "Đơn vị gốc": "ml", "Theo dõi hạn dùng": "yes", ...over };
  for (const [label, value] of Object.entries(values)) type(label, value);
}

describe("danh sách SKU", () => {
  beforeEach(() => {
    handler = (call) => (call.path.startsWith("/api/skus") ? Response.json(paged([listItem(), listItem({ id: 6, code: "NGU-02", name: "Gạo", category: null, baseUnit: "g", trackExpiry: false, minStock: 2 ** 60, supplierId: 99, active: false })])) : standard(call));
  });

  it("OWNER và MANAGER có nút Thêm SKU, STAFF chỉ đọc", async () => {
    for (const [role, expected] of [["OWNER", 1], ["MANAGER", 1], ["STAFF", 0]] as const) {
      session.role = role;
      const view = ui(<SkuList />);
      await screen.findByText("SUA-01");
      expect(screen.queryAllByRole("link", { name: "Thêm SKU" })).toHaveLength(expected);
      view.unmount();
    }
  });

  it("dùng đúng tham số API, hiện đơn vị, tên NCC và nhãn trạng thái", async () => {
    nav.query = "q=sua&category=S%E1%BB%AFa&supplierId=3&active=true&page=1";
    ui(<SkuList />);
    await screen.findByText("SUA-01");
    expect(calls.find((call) => call.path.startsWith("/api/skus"))!.path).toBe("/api/skus?q=sua&category=S%E1%BB%AFa&supplierId=3&active=true&page=1");
    const row = screen.getAllByRole("row")[1]!;
    expect(within(row).getByText("1.000 ml")).toBeTruthy();
    await waitFor(() => expect(within(row).getByText("Công ty Sữa Việt")).toBeTruthy());
    expect(within(row).getByText("Đang dùng")).toBeTruthy();
  });

  it("NCC chưa có tên hiện #mã, số vượt phạm vi hiện 'Quá lớn', không hiện số sai", async () => {
    ui(<SkuList />);
    await screen.findByText("NGU-02");
    const row = screen.getAllByRole("row")[2]!;
    expect(within(row).getByText("#99")).toBeTruthy();
    expect(within(row).getByText("Quá lớn")).toBeTruthy();
    expect(within(row).getByText("Ngừng dùng")).toBeTruthy();
  });

  it("bộ lọc NCC có cả NCC đã khóa và NCC chưa biết tên từ URL", async () => {
    nav.query = "supplierId=77";
    ui(<SkuList />);
    await screen.findByText("SUA-01");
    const select = screen.getByLabelText("Nhà cung cấp") as HTMLSelectElement;
    await waitFor(() => expect(within(select).getByRole("option", { name: "Nhà cung cấp Cũ (ngừng hoạt động)" })).toBeTruthy());
    expect(within(select).getByRole("option", { name: "Nhà cung cấp #77" })).toBeTruthy();
    expect(select.value).toBe("77");
  });
});

describe("quyền truy cập form", () => {
  it("STAFF vào trang tạo hoặc sửa thấy Không có quyền và không gửi request nào", () => {
    session.role = "STAFF";
    for (const node of [<SkuCreate key="a" />, <SkuEdit key="b" skuId={5} />]) {
      const view = ui(node);
      expect(screen.getByText("Không có quyền truy cập")).toBeTruthy();
      view.unmount();
    }
    expect(calls).toHaveLength(0);
  });
});

describe("chi tiết SKU", () => {
  it("ba khối, đơn vị quy đổi, thời gian giao theo NCC và liên kết liên quan", async () => {
    handler = (call) => (call.path === "/api/skus/5" ? skuResponse({ leadTimeDays: null }) : standard(call));
    ui(<SkuDetail skuId={5} />);
    await screen.findByText("SUA-01 · Sữa tươi");
    expect(screen.getByLabelText("Thông tin chung")).toBeTruthy();
    expect(screen.getByLabelText("Thông số bổ sung hàng")).toBeTruthy();
    const units = screen.getByRole("region", { name: "Đơn vị tính" });
    expect(within(units).getByText("Đơn vị gốc")).toBeTruthy();
    expect(units.textContent).toContain("1 thùng = 12.000 ml");
    expect(screen.getByText("12,5 ml/ngày")).toBeTruthy();
    expect(screen.getByText("24.000 ml")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("Theo nhà cung cấp (3 ngày)")).toBeTruthy());
    expect(screen.getByRole("link", { name: "Công ty Sữa Việt" }).getAttribute("href")).toBe("/suppliers/3");
    expect(screen.getByRole("link", { name: "Tồn kho" }).getAttribute("href")).toBe("/inventory/5");
    expect(screen.getByRole("link", { name: "Chứng từ" }).getAttribute("href")).toBe("/documents?skuId=5");
    expect(screen.getByRole("link", { name: "Cảnh báo" }).getAttribute("href")).toBe("/alerts?skuId=5");
  });

  it("STAFF không có nút Sửa, Ngừng dùng; OWNER và MANAGER có", async () => {
    for (const [role, expected] of [["OWNER", 1], ["MANAGER", 1], ["STAFF", 0]] as const) {
      session.role = role;
      const view = ui(<SkuDetail skuId={5} />);
      await screen.findByText("SUA-01 · Sữa tươi");
      expect(screen.queryAllByRole("link", { name: "Sửa" })).toHaveLength(expected);
      expect(screen.queryAllByRole("button", { name: "Ngừng dùng" })).toHaveLength(expected);
      view.unmount();
    }
  });

  it("số lớn hiện đúng theo văn bản gốc kèm cảnh báo, không hiện số đã bị làm tròn", async () => {
    handler = (call) => (call.path === "/api/skus/5" ? skuResponse({}, { minStock: "9007199254740993" }) : standard(call));
    ui(<SkuDetail skuId={5} />);
    await screen.findByText("9.007.199.254.740.993 ml");
    expect(screen.getByRole("alert").textContent).toContain("Tồn tối thiểu");
  });

  it("khóa SKU: xác nhận nêu đúng tác động, gọi deactivate kèm X-SI-User, làm mới tồn kho", async () => {
    handler = (call) => (call.method === "POST" ? Response.json({ ...detail, active: false }) : standard(call));
    ui(<SkuDetail skuId={5} />);
    await screen.findByText("SUA-01 · Sữa tươi");
    const invalidate = vi.spyOn(client, "invalidateQueries");
    await click("Ngừng dùng");
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("không nhập kho và không đặt hàng được");
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Ngừng dùng" })));
    await screen.findByText("Đã ngừng dùng SKU.");
    expect(writes()[0]).toMatchObject({ method: "POST", path: "/api/skus/5/deactivate" });
    expect(writes()[0]!.headers["X-SI-User"]).toBe("7");
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["inventory"] });
    expect(await screen.findByRole("button", { name: "Kích hoạt lại" })).toBeTruthy();
  });

  it("khóa/mở bị 403: hiện lỗi và làm mới vai trò", async () => {
    handler = (call) => (call.method === "POST" ? problem(403, { code: "FORBIDDEN", detail: "Bạn không có quyền." }) : standard(call));
    ui(<SkuDetail skuId={5} />);
    await screen.findByText("SUA-01 · Sữa tươi");
    const invalidate = vi.spyOn(client, "invalidateQueries");
    await click("Ngừng dùng");
    await act(async () => void fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Ngừng dùng" })));
    expect(await screen.findByText("Bạn không có quyền.")).toBeTruthy();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["me"] });
  });

  it("khóa/mở chưa rõ kết quả: kiểm tra bằng cách đọc lại, chưa ghi thì cho gửi lại", async () => {
    handler = (call) => {
      if (call.method === "POST") throw new TypeError("Failed to fetch");
      return standard(call);
    };
    ui(<SkuDetail skuId={5} />);
    await screen.findByText("SUA-01 · Sữa tươi");
    await click("Ngừng dùng");
    await act(async () => void fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Ngừng dùng" })));
    expect(await screen.findByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeTruthy();
    await click("Kiểm tra");
    expect(await screen.findByText(/thay đổi chưa được ghi/)).toBeTruthy();
    expect(writes()).toHaveLength(1);
  });
});

describe("form tạo", () => {
  it("không chọn sẵn đơn vị gốc và theo dõi hạn; mặc định các thông số đúng docs/42", async () => {
    ui(<SkuForm />);
    expect(control("Đơn vị gốc").value).toBe("");
    expect(control("Theo dõi hạn dùng").value).toBe("");
    expect(control(/^Tồn tối thiểu/).value).toBe("0");
    expect(control(/^Chu kỳ rà soát/).value).toBe("7");
    expect(control(/^Tồn an toàn/).value).toBe("2");
    expect(control(/^Cảnh báo cận hạn/).value).toBe("7");
  });

  it("kiểm tra ở trình duyệt: không gửi request khi còn lỗi", async () => {
    ui(<SkuForm />);
    await save();
    for (const message of ["Nhập mã SKU", "Nhập tên SKU", "Chọn đơn vị gốc", "Chọn có hay không theo dõi hạn dùng"]) expect(screen.getByText(message, { selector: "p" })).toBeTruthy();
    type("Mã SKU", "a");
    type("Tên SKU", "x".repeat(151));
    type(/^Chu kỳ rà soát/, "0");
    type(/^Mức tiêu thụ thủ công/, "1.5");
    type(/^Quy cách đặt hàng/, "0");
    type(/^Tồn tối thiểu/, "1000000000000000");
    await save();
    expect(control("Mã SKU").getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Tối đa 150 ký tự")).toBeTruthy();
    expect(screen.getAllByText("Không nhỏ hơn 1", { selector: "p" }).length).toBe(2);
    expect(screen.getByText(/Dùng dấu phẩy/)).toBeTruthy();
    expect(writes()).toHaveLength(0);
  });

  it("mã tự viết hoa khi gõ", () => {
    ui(<SkuForm />);
    type("Mã SKU", "sua-01");
    expect(control("Mã SKU").value).toBe("SUA-01");
  });

  it("hộp xác nhận nêu ba giá trị bất biến; Quay lại thì chưa gửi gì", async () => {
    ui(<SkuForm />);
    await fillNew();
    await save();
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("Mã SUA-01, đơn vị gốc ml, có theo dõi hạn dùng");
    expect(dialog.textContent).toContain("không đổi được sau khi tạo");
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Quay lại" })));
    expect(writes()).toHaveLength(0);
  });

  it("gửi đúng nội dung: mã chuẩn hóa, mặc định, số đúng kiểu, X-SI-User; rồi sang chi tiết", async () => {
    handler = (call) => (call.method === "POST" ? Response.json({ ...detail, id: 9 }, { status: 201 }) : standard(call));
    ui(<SkuForm />);
    await fillNew({ "Nhóm hàng": "  Sữa  ", "Nhà cung cấp": "8" });
    type(/^Mức tiêu thụ thủ công/, "12,5");
    type(/^Thời gian giao/, "3");
    await save();
    await act(async () => void fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Tạo SKU" })));
    expect(writes()).toHaveLength(1);
    expect(writes()[0]).toMatchObject({
      method: "POST",
      path: "/api/skus",
      body: {
        code: "SUA-01",
        name: "Sữa tươi",
        category: "Sữa",
        baseUnit: "ml",
        trackExpiry: true,
        minStock: 0,
        supplierId: 8,
        leadTimeDays: 3,
        reviewDays: 7,
        safetyDays: 2,
        expiryWarnDays: 7,
        shelfLifeDays: null,
        manualDailyUsage: 12.5,
        orderPackQty: null,
        moqQty: null,
      },
    });
    expect(writes()[0]!.headers["X-SI-User"]).toBe("7");
    expect(nav.push).toHaveBeenCalledWith("/skus/9?notice=created");
    expect(sessionStorage.length).toBe(0);
  });

  it("nhà cung cấp đã khóa không có trong danh sách chọn mới", async () => {
    ui(<SkuForm />);
    await screen.findByRole("option", { name: "Công ty Sữa Việt" });
    const options = within(control("Nhà cung cấp")).getAllByRole("option").map((option) => option.textContent);
    expect(options).toEqual(["Không có nhà cung cấp", "Công ty Sữa Việt", "Đại lý B"]);
  });

  it("bấm hai lần chỉ gửi một request", async () => {
    let release!: (response: Response) => void;
    handler = (call) => (call.method === "POST" ? new Promise<Response>((resolve) => (release = resolve)) : standard(call));
    ui(<SkuForm />);
    await fillNew();
    await save();
    const confirmButton = within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Tạo SKU" });
    await act(async () => {
      fireEvent.click(confirmButton);
      fireEvent.click(confirmButton);
    });
    expect(writes()).toHaveLength(1);
    await act(async () => release(Response.json({ ...detail, id: 9 }, { status: 201 })));
  });

  it("409 trùng mã: lỗi ở ô mã, mọi ô giữ nguyên, không kết luận lần trước thành công", async () => {
    handler = (call) => (call.method === "POST" ? problem(409, { code: "SKU_CODE_TAKEN", detail: "Mã SKU này đã được sử dụng." }) : standard(call));
    ui(<SkuForm />);
    await fillNew();
    await save();
    await act(async () => void fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Tạo SKU" })));
    expect(await screen.findByText(/chưa thể kết luận đó là bản ghi của bạn/)).toBeTruthy();
    expect(control("Tên SKU").value).toBe("Sữa tươi");
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("422 theo trường vào đúng ô, kể cả nhà cung cấp", async () => {
    handler = (call) =>
      call.method === "POST"
        ? problem(422, { code: "VALIDATION_FAILED", detail: "x", errors: [{ field: "supplierId", message: "nhà cung cấp không hoạt động" }, { field: "minStock", message: "phải >= 0" }] })
        : standard(call);
    ui(<SkuForm />);
    await fillNew();
    await save();
    await act(async () => void fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Tạo SKU" })));
    expect(await screen.findByText("nhà cung cấp không hoạt động")).toBeTruthy();
    expect(screen.getByText("phải >= 0")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("403 hiện lỗi và làm mới vai trò", async () => {
    handler = (call) => (call.method === "POST" ? problem(403, { code: "FORBIDDEN", detail: "Bạn không có quyền." }) : standard(call));
    ui(<SkuForm />);
    const invalidate = vi.spyOn(client, "invalidateQueries");
    await fillNew();
    await save();
    await act(async () => void fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Tạo SKU" })));
    expect(await screen.findByText("Bạn không có quyền.")).toBeTruthy();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["me"] });
  });

  describe("kết quả chưa rõ", () => {
    const lost = (then: (call: Call) => Response) => {
      handler = (call) => {
        if (call.method === "POST") throw new TypeError("Failed to fetch");
        return call.path.startsWith("/api/skus") ? then(call) : standard(call);
      };
    };
    async function submitAndLose() {
      await fillNew();
      await save();
      await act(async () => void fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Tạo SKU" })));
      await screen.findByText("Chưa biết thao tác đã được thực hiện hay chưa");
    }

    it("khóa form, không tự gửi lại; chưa thấy mã thì cho gửi lại (có xác nhận lại)", async () => {
      lost(() => Response.json(paged([])));
      ui(<SkuForm />);
      await submitAndLose();
      expect(writes()).toHaveLength(1);
      expect(control("Mã SKU").disabled).toBe(true);
      expect((screen.getByRole("button", { name: "Gửi lại" }) as HTMLButtonElement).disabled).toBe(true);
      await click("Kiểm tra");
      expect(await screen.findByText(/Chưa thấy SKU mã này/)).toBeTruthy();
      expect(calls.at(-1)!.path).toBe("/api/skus?q=SUA-01&size=100&page=0");
      expect(control("Mã SKU").disabled).toBe(false);
      handler = (call) => (call.method === "POST" ? Response.json({ ...detail, id: 9 }, { status: 201 }) : standard(call));
      await save("Gửi lại");
      await act(async () => void fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Tạo SKU" })));
      expect(writes()).toHaveLength(2);
      expect(nav.push).toHaveBeenCalledWith("/skus/9?notice=created");
    });

    it("thấy cùng mã: không kết luận là của mình, chỉ có liên kết, không cho gửi lại", async () => {
      lost(() => Response.json(paged([listItem({ id: 12 })])));
      ui(<SkuForm />);
      await submitAndLose();
      await click("Kiểm tra");
      expect(await screen.findByText(/Chưa thể kết luận đó là lần gửi trước của bạn hay do người khác tạo/)).toBeTruthy();
      expect(screen.getByRole("link", { name: "Mở bản ghi" }).getAttribute("href")).toBe("/skus/12");
      expect(nav.push).not.toHaveBeenCalled();
    });
  });

  it("nháp: lưu khi gõ, khôi phục khi mở lại, bỏ nháp được", async () => {
    const first = ui(<SkuForm />);
    type("Tên SKU", "Bơ");
    expect(sessionStorage.getItem("si:draft:7:sku-new")).toContain("Bơ");
    first.unmount();
    ui(<SkuForm />);
    expect(screen.getByText(/Đã khôi phục bản nháp/)).toBeTruthy();
    expect(control("Tên SKU").value).toBe("Bơ");
    await click("Bỏ nháp");
    expect(control("Tên SKU").value).toBe("");
    expect(sessionStorage.length).toBe(0);
  });
});

describe("form sửa", () => {
  const edit = async () => {
    ui(<SkuEdit skuId={5} />);
    await screen.findByDisplayValue("Sữa tươi");
  };

  it("hiện mã, đơn vị gốc, theo dõi hạn chỉ đọc kèm giải thích; giá trị lấy từ văn bản gốc", async () => {
    await edit();
    expect(screen.queryByLabelText("Mã SKU")).toBeNull();
    expect(screen.getByText("SUA-01")).toBeTruthy();
    expect(screen.getAllByText("Không đổi được sau khi tạo.").length).toBeGreaterThanOrEqual(2);
    expect(control(/^Mức tiêu thụ thủ công/).value).toBe("12,5");
    expect(control(/^Quy cách đặt hàng/).value).toBe("12000");
  });

  it("PUT đủ đúng 12 trường, không có code, baseUnit, trackExpiry, không mất trường tùy chọn hay liên kết NCC", async () => {
    handler = (call) => (call.method === "PUT" ? Response.json({ ...detail, name: "Sữa tươi 1L" }) : standard(call));
    await edit();
    type("Tên SKU", "Sữa tươi 1L");
    await save();
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toMatchObject({ method: "PUT", path: "/api/skus/5" });
    expect(writes()[0]!.body).toEqual({
      name: "Sữa tươi 1L",
      category: "Sữa",
      minStock: 1000,
      supplierId: 3,
      leadTimeDays: 2,
      reviewDays: 7,
      safetyDays: 2,
      expiryWarnDays: 7,
      shelfLifeDays: 10,
      manualDailyUsage: 12.5,
      orderPackQty: 12000,
      moqQty: 24000,
    });
    expect(nav.push).toHaveBeenCalledWith("/skus/5?notice=updated");
  });

  it("xóa trường tùy chọn: một hộp xác nhận liệt kê các trường và giá trị cũ, Hủy thì không gửi", async () => {
    await edit();
    type(/^Thời gian giao/, "");
    type(/^Quy cách đặt hàng/, "");
    await save();
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("Thời gian giao (2)");
    expect(dialog.textContent).toContain("Quy cách đặt hàng (12000)");
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Hủy" })));
    expect(writes()).toHaveLength(0);
  });

  it("xác nhận xóa rồi mới gửi null cho các trường đó", async () => {
    handler = (call) => (call.method === "PUT" ? Response.json(detail) : standard(call));
    await edit();
    type("Nhà cung cấp", "");
    await save();
    expect((await screen.findByRole("alertdialog")).textContent).toContain("Nhà cung cấp (Công ty Sữa Việt)");
    await act(async () => void fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Xóa và lưu" })));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]!.body).toMatchObject({ supplierId: null });
  });

  it("đổi qua API trong lúc đang sửa: hộp xung đột nêu trường khác nhau; Tải lại không gửi gì", async () => {
    await edit();
    type("Tên SKU", "Tên của tôi");
    handler = (call) => (call.path === "/api/skus/5" && call.method === "GET" ? skuResponse({ name: "Tên của họ", minStock: 5000 }) : standard(call));
    await save();
    const table = await screen.findByRole("table", { name: "Giá trị khác nhau" });
    expect(table.textContent).toContain("Tên của tôi");
    expect(table.textContent).toContain("Tên của họ");
    expect(table.textContent).toContain("Tồn tối thiểu");
    expect(writes()).toHaveLength(0);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Tải lại dữ liệu hiện tại" })));
    expect(control("Tên SKU").value).toBe("Tên của họ");
    expect(control(/^Tồn tối thiểu/).value).toBe("5000");
  });

  it("ghi đè: đọc lại lần nữa ngay trước PUT; đổi tiếp thì hiện lại hộp, không gửi", async () => {
    await edit();
    type("Tên SKU", "Tên của tôi");
    let reads = 0;
    handler = (call) => {
      if (call.path === "/api/skus/5" && call.method === "GET") return skuResponse({ name: reads++ === 0 ? "Tên của họ" : "Lại đổi" });
      return standard(call);
    };
    await save();
    await screen.findByRole("table", { name: "Giá trị khác nhau" });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Ghi đè bằng nội dung của tôi" })));
    expect(await screen.findByText("Lại đổi")).toBeTruthy();
    expect(writes()).toHaveLength(0);
  });

  it("đọc lại trước PUT thất bại: không gửi PUT", async () => {
    await edit();
    type("Tên SKU", "Tên mới");
    handler = (call) => (call.path === "/api/skus/5" && call.method === "GET" ? problem(503, { code: "BACKEND_UNAVAILABLE", detail: "Máy chủ bận." }) : standard(call));
    await save();
    expect(await screen.findByText(/Chưa gửi thay đổi nào/)).toBeTruthy();
    expect(writes()).toHaveLength(0);
  });

  it("số vượt phạm vi khi mở form: cảnh báo, mọi ô và nút Lưu bị khóa, không bao giờ PUT", async () => {
    handler = (call) => (call.path === "/api/skus/5" && call.method === "GET" ? skuResponse({}, { minStock: "9007199254740993" }) : standard(call));
    await edit();
    expect(screen.getByRole("alert").textContent).toContain("Tồn tối thiểu");
    expect(control(/^Tồn tối thiểu/).value).toBe("9007199254740993");
    expect(control("Tên SKU").disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Lưu" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.submit(screen.getByRole("button", { name: "Lưu" }).closest("form")!);
    await settle();
    expect(writes()).toHaveLength(0);
  });

  it("số vượt phạm vi phát hiện ở lần đọc lại ngay trước PUT: chặn PUT toàn bộ", async () => {
    await edit();
    type("Tên SKU", "Tên mới");
    handler = (call) => (call.path === "/api/skus/5" && call.method === "GET" ? skuResponse({}, { manualDailyUsage: "123456789012345.123" }) : standard(call));
    await save();
    expect((await screen.findByRole("alert")).textContent).toContain("Mức tiêu thụ thủ công / ngày");
    expect(writes()).toHaveLength(0);
    expect((screen.getByRole("button", { name: "Lưu" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("NCC đã khóa của SKU giữ được và gửi đúng id cũ; không chọn mới được NCC khóa khác", async () => {
    handler = (call) => (call.method === "PUT" ? Response.json({ ...detail, supplierId: 4 }) : call.path === "/api/skus/5" ? skuResponse({ supplierId: 4 }) : standard(call));
    await edit();
    await screen.findByRole("option", { name: "Đại lý B" });
    const options = within(control("Nhà cung cấp")).getAllByRole("option").map((option) => option.textContent);
    expect(options).toEqual(["Không có nhà cung cấp", "Nhà cung cấp Cũ (ngừng hoạt động)", "Công ty Sữa Việt", "Đại lý B"]);
    expect(control("Nhà cung cấp").value).toBe("4");
    type("Tên SKU", "Tên mới");
    await save();
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]!.body).toMatchObject({ supplierId: 4 });
  });

  it("danh sách NCC chưa đầy đủ: không đoán tên, vẫn giữ nguyên supplierId khi lưu", async () => {
    handler = (call) => {
      if (call.path.startsWith("/api/suppliers")) {
        const page = Number(new URL(call.path, "http://x").searchParams.get("page"));
        return Response.json({ items: [{ ...suppliers[2]!, id: 100 + page }], page, size: 100, totalItems: 5000, totalPages: 50 });
      }
      if (call.method === "PUT") return Response.json(detail);
      return call.path === "/api/skus/5" ? skuResponse({ supplierId: 3 }) : Response.json({});
    };
    await edit();
    await waitFor(() => expect(screen.getByText(/chưa đầy đủ/)).toBeTruthy());
    expect(within(control("Nhà cung cấp")).getByRole("option", { name: "Nhà cung cấp #3 (chưa tải được tên)" })).toBeTruthy();
    type("Tên SKU", "Tên mới");
    await save();
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]!.body).toMatchObject({ supplierId: 3 });
  });

  it("không tải được danh sách NCC: ô chọn vẫn cho lưu mà không làm mất liên kết", async () => {
    handler = (call) => {
      if (call.path.startsWith("/api/suppliers")) return problem(503, { code: "BACKEND_UNAVAILABLE", detail: "Bận" });
      if (call.method === "PUT") return Response.json(detail);
      return call.path === "/api/skus/5" ? skuResponse() : Response.json({});
    };
    await edit();
    await waitFor(() => expect(screen.getByText(/Không tải được danh sách nhà cung cấp/)).toBeTruthy());
    expect(control("Nhà cung cấp").value).toBe("3");
    type("Tên SKU", "Tên mới");
    await save();
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]!.body).toMatchObject({ supplierId: 3 });
  });

  it("chưa rõ kết quả: kiểm tra bằng đọc lại; khớp nội dung đã gửi thì coi là đã lưu", async () => {
    await edit();
    type("Tên SKU", "Tên mới");
    handler = (call) => {
      if (call.method === "PUT") throw new TypeError("Failed to fetch");
      return call.path === "/api/skus/5" ? skuResponse({ name: "Tên mới" }) : standard(call);
    };
    await save();
    expect(await screen.findByText("Chưa biết thao tác đã được thực hiện hay chưa")).toBeTruthy();
    expect(control("Tên SKU").disabled).toBe(true);
    await click("Kiểm tra");
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/skus/5?notice=updated"));
    expect(writes()).toHaveLength(1);
  });

  it("chưa rõ kết quả: nội dung hiện tại khác thì cho gửi lại, không tự gửi", async () => {
    await edit();
    type("Tên SKU", "Tên mới");
    handler = (call) => {
      if (call.method === "PUT") throw new TypeError("Failed to fetch");
      return standard(call);
    };
    await save();
    await click("Kiểm tra");
    expect(await screen.findByText(/lần gửi trước chưa được ghi/)).toBeTruthy();
    expect(writes()).toHaveLength(1);
    expect(control("Tên SKU").disabled).toBe(false);
  });

  it("Hủy khi đã sửa dở thì hỏi trước, Ở lại giữ nguyên nội dung", async () => {
    await edit();
    type("Tên SKU", "Tên mới");
    await click("Hủy");
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Ở lại" })));
    expect(control("Tên SKU").value).toBe("Tên mới");
    expect(nav.push).not.toHaveBeenCalled();
  });
});

describe("cache sau khi ghi", () => {
  it("lưu thành công làm mới tồn kho/cảnh báo/chứng từ và danh sách SKU", async () => {
    handler = (call) => (call.method === "PUT" ? Response.json(detail) : standard(call));
    ui(<SkuEdit skuId={5} />);
    await screen.findByDisplayValue("Sữa tươi");
    const invalidate = vi.spyOn(client, "invalidateQueries");
    type("Tên SKU", "Tên mới");
    await save();
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["inventory"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["catalog", "skus"] });
    expect(client.getQueryData(["catalog", "sku", 5])).toBeTruthy();
  });
});
