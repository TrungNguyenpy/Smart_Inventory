import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SkuDetail } from "@/components/skus/sku-detail";
import type { Role } from "@/lib/auth";
import { exactFromText, normalizeUnitCode, scanRawUnitFactors, UNIT_CODE_PATTERN, unitFactorText } from "@/lib/skus";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), query: "" }));
const session = vi.hoisted(() => ({ role: "OWNER" as Role }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/skus/5",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ user: { id: 7, username: "u", fullName: "U", role: session.role }, logout: vi.fn() }),
}));

const suppliers = [{ id: 3, name: "Công ty Sữa Việt", leadTimeDays: 3, active: true }];
const baseDetail = {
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
const withBox = { ...baseDetail, units: [...baseDetail.units, { id: 3, code: "hộp", factor: 500 }] };
const problem = (status: number, body: object) => Response.json(body, { status, headers: { "Content-Type": "application/problem+json" } });
const jsonText = (text: string) => new Response(text, { headers: { "Content-Type": "application/json" } });
const detailText = (body: object, rawFactors: [string, string][] = []) => {
  let out = JSON.stringify(body);
  for (const [from, to] of rawFactors) out = out.replace(from, to);
  return out;
};

type Call = { method: string; path: string; body: Record<string, unknown> | undefined; headers: Record<string, string> };
let calls: Call[];
let handler: (call: Call) => Response | Promise<Response>;
const writes = () => calls.filter((call) => call.method !== "GET");
const detailReads = () => calls.filter((call) => call.method === "GET" && call.path === "/api/skus/5");

const standard = (call: Call): Response => {
  if (call.path.startsWith("/api/suppliers")) return Response.json({ items: suppliers, page: 0, size: 100, totalItems: 1, totalPages: 1 });
  if (call.method === "GET" && call.path === "/api/skus/5") return jsonText(detailText(baseDetail));
  return Response.json({});
};

beforeEach(() => {
  calls = [];
  nav.push.mockReset();
  nav.replace.mockReset();
  nav.query = "";
  session.role = "OWNER";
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
const click = (name: string | RegExp, scope: HTMLElement | Document = document) => act(async () => void fireEvent.click(within(scope as HTMLElement).getByRole("button", { name })));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } });

async function openDialog() {
  ui(<SkuDetail skuId={5} />);
  await screen.findByText("SUA-01 · Sữa tươi");
  await click("Thêm đơn vị");
  return await screen.findByRole("dialog");
}
async function toConfirm(code = "hộp", factor = "500") {
  const dialog = await openDialog();
  type("Mã đơn vị", code);
  type("Hệ số", factor);
  await click("Tiếp tục", dialog);
  await within(dialog).findByText("Xác nhận thêm đơn vị");
  return dialog;
}
const sendConfirmed = (dialog: HTMLElement) => click("Thêm đơn vị", dialog);

describe("thư viện đơn vị", () => {
  it("chuẩn hóa mã như Backend: cắt khoảng trắng, chữ thường, giữ Unicode", () => {
    expect(normalizeUnitCode("  THÙNG ")).toBe("thùng");
    for (const ok of ["a", "hộp 6", "pack.2-x_y", "x".repeat(20), "1kg"]) expect(UNIT_CODE_PATTERN.test(ok)).toBe(true);
    for (const bad of ["", "-a", " a", "x".repeat(21), "a/b", "a@b"]) expect(UNIT_CODE_PATTERN.test(bad)).toBe(false);
  });

  it("đọc hệ số nguyên văn từ JSON gốc, kể cả số quá lớn; không khớp nhầm trong chuỗi", () => {
    const text = detailText(
      { ...baseDetail, name: '{"id":9,"code":"x","factor":7}', units: [{ id: 1, code: "ml", factor: 1 }, { id: 2, code: "thùng", factor: 12000 }] },
      [['"factor":12000', '"factor":9007199254740993']],
    );
    expect(scanRawUnitFactors(text)).toEqual({ 1: "1", 2: "9007199254740993" });
    const exact = exactFromText(text);
    expect(unitFactorText(exact, exact.sku.units[1]!)).toBe("9007199254740993");
  });
});

describe("hiển thị đơn vị", () => {
  it("hệ số lớn đã tồn tại hiện đúng chữ số gốc, không làm tròn", async () => {
    handler = (call) => (call.path === "/api/skus/5" ? jsonText(detailText(baseDetail, [['"factor":12000', '"factor":9007199254740993']])) : standard(call));
    ui(<SkuDetail skuId={5} />);
    expect(await screen.findByText(/1 thùng = 9\.007\.199\.254\.740\.993 ml/)).toBeTruthy();
  });

  it("chỉ OWNER và MANAGER có nút Thêm đơn vị; STAFF chỉ đọc", async () => {
    for (const [role, expected] of [["OWNER", 1], ["MANAGER", 1], ["STAFF", 0]] as const) {
      session.role = role;
      const view = ui(<SkuDetail skuId={5} />);
      await screen.findByText("SUA-01 · Sữa tươi");
      expect(screen.queryAllByRole("button", { name: "Thêm đơn vị" })).toHaveLength(expected);
      view.unmount();
    }
  });
});

describe("nhập và kiểm tra ở trình duyệt", () => {
  it("báo lỗi đúng ô, không sang bước xác nhận, không gửi request ghi", async () => {
    const dialog = await openDialog();
    await click("Tiếp tục", dialog);
    expect(screen.getByText("Nhập mã đơn vị")).toBeTruthy();
    expect(screen.getByText("Nhập hệ số")).toBeTruthy();
    for (const [code, factor, message] of [
      ["-a", "5", /bắt đầu bằng chữ hoặc số/],
      ["x".repeat(21), "5", /1-20 ký tự/],
      ["hộp", "1", /từ 2 trở lên/],
      ["hộp", "0", /từ 2 trở lên/],
      ["hộp", "2,5", /Chỉ nhập chữ số/],
      ["hộp", "1000000000000000", /Không lớn hơn/],
    ] as const) {
      type("Mã đơn vị", code);
      type("Hệ số", factor);
      await click("Tiếp tục", dialog);
      expect(within(dialog).getAllByText(message).length).toBeGreaterThan(0);
      expect(within(dialog).queryByText("Xác nhận thêm đơn vị")).toBeNull();
    }
    expect(writes()).toHaveLength(0);
  });

  it("mã trùng đơn vị đã có, kể cả đơn vị gốc, bị chặn ngay ở trình duyệt", async () => {
    const dialog = await openDialog();
    type("Hệ số", "5");
    for (const code of ["ML", " thùng "]) {
      type("Mã đơn vị", code);
      await click("Tiếp tục", dialog);
      expect(within(dialog).getByText(/đã có ở SKU này \(kể cả đơn vị gốc\)/)).toBeTruthy();
    }
    expect(writes()).toHaveLength(0);
  });

  it("xem trước dùng mã đã chuẩn hóa và nói rõ 'Sẽ lưu là'", async () => {
    await openDialog();
    type("Mã đơn vị", "  HỘP ");
    type("Hệ số", "500");
    expect(screen.getByText("Xem trước: 1 hộp = 500 ml")).toBeTruthy();
    expect(screen.getByText("Sẽ lưu là: hộp")).toBeTruthy();
    type("Hệ số", "1234567");
    expect(screen.getByText("Xem trước: 1 hộp = 1.234.567 ml")).toBeTruthy();
  });
});

describe("xác nhận", () => {
  it("nêu mã SKU, đơn vị gốc, mã chuẩn hóa, hệ số và cảnh báo không sửa, không xóa được; Quay lại không gửi gì", async () => {
    const dialog = await toConfirm(" HỘP ", "500");
    expect(dialog.textContent).toContain("SUA-01");
    expect(dialog.textContent).toContain("Đơn vị gốc");
    expect(dialog.textContent).toContain("hộp");
    expect(dialog.textContent).not.toContain("HỘP");
    expect(dialog.textContent).toContain("500");
    expect(dialog.textContent).toContain("Sẽ thêm: 1 hộp = 500 ml");
    expect(dialog.textContent).toContain("Đơn vị không sửa và không xóa được");
    await click("Quay lại", dialog);
    expect(within(dialog).getByLabelText("Mã đơn vị", { exact: true })).toBeTruthy();
    expect(writes()).toHaveLength(0);
  });

  it("SKU đang ngừng dùng vẫn thêm được và có ghi chú", async () => {
    handler = (call) => (call.path === "/api/skus/5" ? jsonText(detailText({ ...baseDetail, active: false })) : standard(call));
    const dialog = await openDialog();
    expect(within(dialog).getByText(/đang ngừng dùng. Vẫn thêm được đơn vị/)).toBeTruthy();
    type("Mã đơn vị", "hộp");
    type("Hệ số", "500");
    await click("Tiếp tục", dialog);
    await sendConfirmed(dialog);
    await waitFor(() => expect(writes()).toHaveLength(1));
  });
});

describe("gửi", () => {
  it("POST đúng {code, factor} kèm X-SI-User; thành công thì tải lại bằng đọc gốc, không dùng phản hồi POST", async () => {
    let added = false;
    handler = (call) => {
      if (call.method === "POST") {
        added = true;
        // Phản hồi POST cố tình khác dữ liệu thật: nếu bị đưa vào cache, màn hình sẽ hiện "1 ml".
        return Response.json({ ...withBox, minStock: 1 }, { status: 201 });
      }
      return call.path === "/api/skus/5" ? jsonText(detailText(added ? withBox : baseDetail)) : standard(call);
    };
    const dialog = await toConfirm(" HỘP ", "500");
    const reads = detailReads().length;
    await sendConfirmed(dialog);
    expect(await screen.findByText("Đã thêm đơn vị.")).toBeTruthy();
    expect(writes()).toHaveLength(1);
    expect(writes()[0]).toMatchObject({ method: "POST", path: "/api/skus/5/units", body: { code: "hộp", factor: 500 } });
    expect(Object.keys(writes()[0]!.body!).sort()).toEqual(["code", "factor"]);
    expect(writes()[0]!.headers["X-SI-User"]).toBe("7");
    await waitFor(() => expect(detailReads().length).toBeGreaterThan(reads));
    expect(await screen.findByText(/1 hộp = 500 ml/)).toBeTruthy();
    expect(screen.getByText("1.000 ml")).toBeTruthy(); // tồn tối thiểu từ lần đọc gốc, không phải "1 ml" của phản hồi POST
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("bấm đúp chỉ gửi một request", async () => {
    let release!: (response: Response) => void;
    handler = (call) => (call.method === "POST" ? new Promise<Response>((resolve) => (release = resolve)) : standard(call));
    const dialog = await toConfirm();
    const button = within(dialog).getByRole("button", { name: "Thêm đơn vị" });
    await act(async () => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(writes()).toHaveLength(1);
    await act(async () => release(Response.json(withBox, { status: 201 })));
  });

  it("409 UNIT_CODE_TAKEN: lỗi ở ô mã, nội dung giữ nguyên, không kết luận là của mình", async () => {
    handler = (call) => (call.method === "POST" ? problem(409, { code: "UNIT_CODE_TAKEN", detail: "Mã đơn vị đã tồn tại" }) : standard(call));
    const dialog = await toConfirm();
    await sendConfirmed(dialog);
    expect(await within(dialog).findByText(/chưa thể kết luận đó là đơn vị của bạn/)).toBeTruthy();
    expect((within(dialog).getByLabelText("Mã đơn vị", { exact: true }) as HTMLInputElement).value).toBe("hộp");
    expect((within(dialog).getByLabelText("Hệ số", { exact: true }) as HTMLInputElement).value).toBe("500");
    expect(writes()).toHaveLength(1);
  });

  it("422 theo trường vào đúng ô", async () => {
    handler = (call) =>
      call.method === "POST" ? problem(422, { code: "VALIDATION_FAILED", detail: "x", errors: [{ field: "factor", message: "phải >= 2" }, { field: "code", message: "mã không hợp lệ" }] }) : standard(call);
    const dialog = await toConfirm();
    await sendConfirmed(dialog);
    expect(await within(dialog).findByText("phải >= 2")).toBeTruthy();
    expect(within(dialog).getByText("mã không hợp lệ")).toBeTruthy();
    expect(within(dialog).queryByRole("alert")).toBeNull();
  });

  it("403 hiện lỗi và làm mới vai trò; không tự gửi lại", async () => {
    handler = (call) => (call.method === "POST" ? problem(403, { code: "FORBIDDEN", detail: "Bạn không có quyền." }) : standard(call));
    const dialog = await toConfirm();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    await sendConfirmed(dialog);
    expect(await within(dialog).findByText("Bạn không có quyền.")).toBeTruthy();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["me"] });
    expect(writes()).toHaveLength(1);
  });
});

describe("kết quả chưa rõ", () => {
  const lost = () => {
    handler = (call) => {
      if (call.method === "POST") throw new TypeError("Failed to fetch");
      return standard(call);
    };
  };
  async function submitAndLose() {
    lost();
    const dialog = await toConfirm();
    await sendConfirmed(dialog);
    await within(dialog).findByText("Chưa biết thao tác đã được thực hiện hay chưa");
    return dialog;
  }

  it("khóa hộp thoại, không tự gửi lại, chưa thấy đơn vị thì cho gửi lại và phải xác nhận lại", async () => {
    const dialog = await submitAndLose();
    expect(writes()).toHaveLength(1);
    expect((within(dialog).getByLabelText("Mã đơn vị", { exact: true }) as HTMLInputElement).disabled).toBe(true);
    expect(within(dialog).queryByRole("button", { name: /Gửi lại/ })).toBeNull();
    await click("Kiểm tra", dialog);
    expect(await within(dialog).findByText(/Chưa thấy đơn vị này trên SKU/)).toBeTruthy();
    expect(writes()).toHaveLength(1);
    await click(/Gửi lại/, dialog);
    await within(dialog).findByText("Xác nhận thêm đơn vị");
    expect(writes()).toHaveLength(1); // vẫn chưa gửi: phải bấm xác nhận
    handler = (call) => (call.method === "POST" ? Response.json(withBox, { status: 201 }) : standard(call));
    await sendConfirmed(dialog);
    await waitFor(() => expect(writes()).toHaveLength(2));
  });

  it("thấy đúng mã và đúng hệ số: xác nhận đơn vị đã tồn tại, không khẳng định do mình tạo, không gửi lại", async () => {
    const dialog = await submitAndLose();
    handler = (call) => (call.path === "/api/skus/5" && call.method === "GET" ? jsonText(detailText(withBox)) : standard(call));
    await click("Kiểm tra", dialog);
    const notice = await screen.findByText(/Đã có đơn vị 1 hộp = 500 ml/);
    expect(notice.textContent).toContain("chưa thể khẳng định do lần gửi của bạn tạo ra");
    expect(notice.textContent).not.toMatch(/Đã thêm đơn vị\./);
    expect(writes()).toHaveLength(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("thấy cùng mã nhưng khác hệ số: báo ở ô mã, không coi là của mình, không cho gửi lại", async () => {
    const dialog = await submitAndLose();
    handler = (call) => (call.path === "/api/skus/5" && call.method === "GET" ? jsonText(detailText({ ...baseDetail, units: [...baseDetail.units, { id: 3, code: "hộp", factor: 750 }] })) : standard(call));
    await click("Kiểm tra", dialog);
    expect(await within(dialog).findByText(/với hệ số khác \(1 hộp = 750 ml\)/)).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: /Gửi lại/ })).toBeNull();
    expect(writes()).toHaveLength(1);
  });

  it("hệ số lớn đã có: so sánh theo chữ số gốc, không so với số bị làm tròn", async () => {
    lost();
    const dialog = await toConfirm("hộp", "999999999999999");
    await sendConfirmed(dialog);
    await within(dialog).findByText("Chưa biết thao tác đã được thực hiện hay chưa");
    handler = (call) =>
      call.path === "/api/skus/5" && call.method === "GET"
        ? jsonText(detailText({ ...baseDetail, units: [...baseDetail.units, { id: 3, code: "hộp", factor: 1 }] }, [['"code":"hộp","factor":1', '"code":"hộp","factor":9007199254740993']]))
        : standard(call);
    await click("Kiểm tra", dialog);
    expect(await within(dialog).findByText(/với hệ số khác \(1 hộp = 9\.007\.199\.254\.740\.993 ml\)/)).toBeTruthy();
  });
});
