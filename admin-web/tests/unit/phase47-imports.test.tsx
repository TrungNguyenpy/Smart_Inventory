import { readFileSync } from "node:fs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseCsv, sendImport } from "@/lib/imports";
import { ImportScreen } from "@/components/imports/import-screen";
import type { Role } from "@/lib/auth";

const session = vi.hoisted(() => ({ role: "OWNER" as Role }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/session/session-provider", () => ({ useSession: () => ({ user: { id: 7, role: session.role } }) }));
const encode = (text: string) => new TextEncoder().encode(text);
const ok = { rows: 1, valid: true, errors: [], created: 0, documentId: null };
const result = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const csv = "code,name,baseUnit,trackExpiry\nTEST,Sữa,ml,false\n";

describe("đọc file CSV", () => {
  it.each(["skus", "openings"])("file mẫu %s khớp nội dung ops và đọc được", kind => {
    const sample = readFileSync(`public/import-samples/${kind}.csv`);
    expect(sample.toString("utf8").replace(/\r\n/g, "\n")).toBe(readFileSync(`../ops/samples/excel-check/${kind}.csv`, "utf8").replace(/\r\n/g, "\n"));
    const parsed = parseCsv(sample);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.warnings).toEqual([]);
  });

  it("UTF-8 BOM, UTF-8 tiếng Việt và dấu nháy", () => {
    const parsed = parseCsv(encode('\uFEFFcode,name\r\nA,"Sữa, ""tươi"""\r\n'));
    expect(parsed.rows).toEqual([{ row: 2, fields: ["A", 'Sữa, "tươi"'] }]);
  });
  it.each([";", "\t"])("phân cách %s và ô nhiều dòng", delimiter => {
    const parsed = parseCsv(encode(`code${delimiter}name\nA${delimiter}"a\nb"\n\nB${delimiter}c\n`));
    expect(parsed.rows).toEqual([{ row: 2, fields: ["A", "a\nb"] }, { row: 4, fields: ["B", "c"] }]);
  });
  it.each([true, false])("UTF-16 có BOM (LE=%s)", le => {
    const content = "code\tname\nA\tĐường";
    const bytes = new Uint8Array(2 + 2 * content.length);
    const view = new DataView(bytes.buffer);
    view.setUint16(0, 0xfeff, le);
    for (let i = 0; i < content.length; i++) view.setUint16(2 + 2 * i, content.charCodeAt(i), le);
    expect(parseCsv(bytes).rows[0]?.fields).toEqual(["A", "Đường"]);
  });
  it("cảnh báo lỗi font, không sửa ô", () => {
    const parsed = parseCsv(encode("code,name,category,supplierName\nA,S?a,OK,X??\nB,Ổn,OK,OK"));
    expect(parsed.warnings).toEqual([2]);
    expect(parsed.rows[0]?.fields[1]).toBe("S?a");
  });
  it.each(["code,name\nA,\"abc", "code,name\nA,\"abc\"x", "\ncode,name\nA,abc", "code,name\nA,\0"])("từ chối file hỏng %s", text => {
    expect(() => parseCsv(encode(text))).toThrow();
  });
  it("từ chối UTF-8 lỗi", () => expect(() => parseCsv(new Uint8Array([0xff, 0xff]))).toThrow());
});

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => { session.role = "OWNER"; fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => vi.unstubAllGlobals());

function show() {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ImportScreen /></QueryClientProvider>);
}
async function choose(text = csv) {
  const f = new File([text], "test.csv", { type: "text/csv" });
  fireEvent.change(screen.getByLabelText("File CSV"), { target: { files: [f] } });
  await screen.findByRole("table", { name: "Dữ liệu CSV" });
  return f;
}
async function preview() {
  fireEvent.click(screen.getByRole("button", { name: "Kiểm tra file" }));
  await screen.findByText("File hợp lệ: 1 dòng.");
}
function commit() {
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Import chính thức" }));
}

describe("import qua multipart và UI", () => {
  it("STAFF bị chặn trước khi gửi", () => {
    session.role = "STAFF"; show();
    expect(screen.getByText("Không có quyền truy cập")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("preview không ghi, xác nhận bắt buộc và dùng nguyên File", async () => {
    fetchMock.mockResolvedValueOnce(result(ok)).mockResolvedValueOnce(result({ ...ok, created: 1 }, 201));
    show(); const f = await choose(); await preview();
    const button = screen.getByRole("button", { name: "Import chính thức" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    commit();
    await screen.findByText("Import thành công: 1 dòng.");
    expect(fetchMock.mock.calls.map(c => c[0])).toEqual(["/api/imports/skus/preview", "/api/imports/skus"]);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init.body.get("file")).toBe(f);
      expect(init.body.has("requestId")).toBe(false);
      expect(init.headers["X-SI-User"]).toBe("7");
      expect(init.headers["Content-Type"]).toBeUndefined();
    }
  });
  it("preview sai hiện dòng lỗi, không có nút ghi", async () => {
    fetchMock.mockResolvedValueOnce(result({ ...ok, valid: false, errors: [{ row: 2, field: "name", message: "bắt buộc" }] }));
    show(); await choose();
    fireEvent.click(screen.getByRole("button", { name: "Kiểm tra file" }));
    await screen.findByText("bắt buộc");
    expect(screen.queryByRole("button", { name: "Import chính thức" })).toBeNull();
  });
  it("tồn đầu mất phản hồi: kiểm tra rồi replay nguyên File và requestId", async () => {
    fetchMock.mockResolvedValueOnce(result(ok)).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(result({ ...ok, valid: false, errors: [{ row: 2, field: "skuCode", message: "đã có tồn đầu" }] })).mockResolvedValueOnce(result({ ...ok, created: 1, documentId: 12 }));
    show(); fireEvent.change(screen.getByLabelText("Loại import"), { target: { value: "openings" } });
    const f = await choose("skuCode,unitCode,quantity\nTEST,ml,7");
    await preview(); commit();
    await screen.findByText(/Chưa rõ lần import/);
    expect((screen.getByLabelText("File CSV") as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Kiểm tra lại" }));
    await screen.findByText("đã có tồn đầu");
    fireEvent.click(screen.getByRole("button", { name: "Gửi lại đúng nội dung cũ" }));
    await screen.findByText(/Import thành công: 1 dòng/);
    const sent = fetchMock.mock.calls[1]![1].body as FormData;
    const replay = fetchMock.mock.calls[3]![1].body as FormData;
    expect(sent.get("requestId")).toBeTruthy();
    expect(replay.get("requestId")).toBe(sent.get("requestId"));
    expect(replay.get("file")).toBe(f);
  });
  it("SKU chưa rõ kết quả và mã đã tồn tại thì không gửi lại", async () => {
    fetchMock.mockResolvedValueOnce(result(ok)).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(result({ ...ok, valid: false, errors: [{ row: 2, field: "code", message: "đã tồn tại" }] }));
    show(); await choose(); await preview(); commit();
    await screen.findByText(/Chưa rõ lần import/);
    fireEvent.click(screen.getByRole("button", { name: "Kiểm tra lại" }));
    await screen.findByText("đã tồn tại");
    expect((screen.getByRole("button", { name: "Gửi lại đúng nội dung cũ" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("ID vượt giới hạn an toàn không bị làm tròn", async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"rows":1,"valid":true,"errors":[],"created":1,"documentId":9007199254740993}', { status: 201 }));
    await expect(sendImport("openings", false, new File(["x"], "x.csv"), 7, { requestId: "test" })).rejects.toMatchObject({ code: "UNSAFE_ID" });
  });
  it("đổi file làm mất preview cũ", async () => {
    fetchMock.mockResolvedValueOnce(result(ok)); show(); await choose(); await preview();
    await choose("code,name\nB,New");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Import chính thức" })).toBeNull());
  });
});
