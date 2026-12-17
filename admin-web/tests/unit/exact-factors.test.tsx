import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LineTable } from "@/components/documents/document-tables";
import { SkuDetail } from "@/components/inventory/sku-detail";
import { fetchDocumentExact, scanRawLineFactors, type DocumentLine } from "@/lib/documents";

/** W1 (docs/52): hệ số và số nguyên lớn phải hiển thị nguyên chữ số ở trang tồn kho và dòng hàng của phiếu. */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/inventory/7",
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ user: { id: 1, username: "u", fullName: "U", role: "OWNER" }, logout: vi.fn() }),
}));

afterEach(() => vi.unstubAllGlobals());

const BIG = "9007199254740993"; // 2^53 + 1: Number() làm tròn thành ...992

/** Trả văn bản JSON nguyên văn (có số lớn), đúng như Backend gửi. */
function serve(routes: Record<string, string>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const body = routes[input.split("?")[0]!];
      return body === undefined
        ? Response.json({ code: "NOT_FOUND", detail: "Không tìm thấy." }, { status: 404 })
        : new Response(body, { status: 200, headers: { "Content-Type": "application/json" } });
    }),
  );
}

const skuText = (extra = "") =>
  `{"id":7,"code":"SUA","name":"Sữa","category":null,"baseUnit":"ml","trackExpiry":true,"minStock":${extra || "5000"},"expiryWarnDays":7,"active":true,` +
  `"units":[{"id":1,"code":"ml","factor":1},{"id":2,"code":"siêu","factor":${BIG}}]}`;

const lineText = (id: number, factor: string, name = "Sữa") =>
  `{"id":${id},"skuId":7,"skuCode":"SUA","skuName":${JSON.stringify(name)},"lotId":3,"lotCode":"L-01","expiryDate":null,"unitId":2,"unitCode":"siêu",` +
  `"enteredQty":1,"factor":${factor},"baseQty":1,"baseUnit":"ml","unitCost":null,"fefoOverrideReason":null,"expectedOrderId":null}`;

describe("scanRawLineFactors", () => {
  it("lấy hệ số nguyên văn theo id dòng", () => {
    expect(scanRawLineFactors(`{"lines":[${lineText(11, BIG)},${lineText(12, "24")}]}`)).toEqual({ 11: BIG, 12: "24" });
  });

  it("không bị lừa bởi tên chứa dấu nháy thoát hoặc chuỗi giống JSON; dòng khó đọc thì bỏ qua", () => {
    const tricky = lineText(13, "6", 'a"id":99,"factor":1');
    expect(scanRawLineFactors(`{"lines":[${tricky}]}`)).toEqual({ 13: "6" });
    expect(scanRawLineFactors(`{"lines":[${lineText(14, BIG, "tên {ngoặc}")}]}`)).toEqual({ 14: BIG }); // trước W1-v3 rơi về Number
  });
});

describe("fetchDocumentExact", () => {
  it("gắn factorText nguyên văn vào từng dòng, giữ nguyên các trường khác", async () => {
    serve({ "/api/documents/5": `{"id":5,"lines":[${lineText(11, BIG)}],"movements":[],"warnings":[]}` });
    const doc = await fetchDocumentExact(5);
    expect(doc.lines[0]).toMatchObject({ id: 11, skuCode: "SUA", unitCode: "siêu", factorText: BIG });
  });
});

const lineBase: DocumentLine = {
  id: 11, skuId: 7, skuCode: "SUA", skuName: "Sữa", lotId: 3, lotCode: "L-01", expiryDate: null, unitId: 2, unitCode: "siêu",
  enteredQty: 1, factor: 9007199254740992, baseQty: 1, baseUnit: "ml", unitCost: null, fefoOverrideReason: null, expectedOrderId: null,
};

describe("hiển thị hệ số", () => {
  it("dòng hàng của phiếu: dùng factorText, không dùng số đã bị làm tròn", () => {
    render(<LineTable label="Dòng hàng" lines={[{ ...lineBase, factorText: BIG }]} />);
    expect(screen.getByText("9.007.199.254.740.993")).toBeTruthy();
    expect(screen.queryByText("9.007.199.254.740.992")).toBeNull();
  });

  it("dòng hàng không có factorText (dữ liệu cũ): vẫn hiển thị từ factor", () => {
    render(<LineTable label="Dòng hàng" lines={[{ ...lineBase, factor: 24 }]} />);
    expect(screen.getByText("24")).toBeTruthy();
  });

  it("trang tồn kho: hệ số đơn vị quy đổi hiển thị nguyên chữ số", async () => {
    serve({ "/api/skus/7": skuText(), "/api/inventory/stock": `{"items":[],"page":0,"size":100,"totalItems":0,"totalPages":0}` });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SkuDetail skuId={7} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/1 siêu = 9\.007\.199\.254\.740\.993 ml/)).toBeTruthy();
    expect(screen.queryByText(/9\.007\.199\.254\.740\.992/)).toBeNull();
  });

  it("trang tồn kho: tồn tối thiểu vượt 2^53 cũng nguyên chữ số", async () => {
    serve({ "/api/skus/7": skuText("9007199254740995"), "/api/inventory/stock": `{"items":[],"page":0,"size":100,"totalItems":0,"totalPages":0}` });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SkuDetail skuId={7} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("9.007.199.254.740.995 ml", { exact: false })).toBeTruthy();
  });
});
