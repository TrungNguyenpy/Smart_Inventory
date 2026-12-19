import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentView } from "@/components/documents/document-detail";
import { DocumentList } from "@/components/documents/document-list";
import { breadcrumbsFor } from "@/components/shell/nav";
import type { Role } from "@/lib/auth";
import { hasOwnLines, statusLabel, stockNotice, type DocumentDetail } from "@/lib/documents";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), query: "" }));
const session = vi.hoisted(() => ({ role: "OWNER" as Role }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/documents",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ user: { id: 1, username: "u", fullName: "U", role: session.role }, logout: vi.fn() }),
}));

// Dữ liệu dưới đây chỉ dùng trong test.
const item = {
  id: 41, type: "RECEIPT", status: "POSTED", locationCode: "MAIN", occurredAt: "2026-12-14T03:05:00Z", createdAt: "2026-12-14T03:05:00Z",
  createdBy: { id: 2, fullName: "Trần Kho" }, postedAt: "2026-12-14T03:05:00Z", reason: null, lineCount: 1,
};
const line = {
  id: 1, skuId: 7, skuCode: "SUA", skuName: "Sữa tươi", lotId: 3, lotCode: "L-01", expiryDate: "2026-12-17", unitId: 2, unitCode: "thung",
  enteredQty: 1, factor: 12000, baseQty: 12000, baseUnit: "ml" as const, unitCost: 31.5, fefoOverrideReason: null, expectedOrderId: null,
};
const movement = { id: 9, skuId: 7, lotId: 3, lotCode: "L-01", qtyDelta: 12000, occurredAt: item.occurredAt, createdAt: item.createdAt };
const receipt: DocumentDetail = {
  ...item, type: "RECEIPT", status: "POSTED", postedBy: item.createdBy, reversesDocumentId: null, reversal: null, decision: null,
  lines: [line], movements: [movement], warnings: [{ code: "NEAR_EXPIRY", skuId: 7, lotCode: "L-01", expiryDate: "2026-12-17", daysLeft: 3 }],
};
const reversal: DocumentDetail = {
  ...receipt, id: 50, type: "REVERSAL", status: "DRAFT", postedAt: null, postedBy: null, reason: "Nhập nhầm", reversesDocumentId: 41,
  lines: [], movements: [], warnings: [],
};
const sku = { id: 7, code: "SUA", name: "Sữa tươi", baseUnit: "ml", units: [] };
const paged = <T,>(items: T[]) => ({ items, page: 0, size: 20, totalItems: items.length, totalPages: items.length ? 1 : 0 });

let requests: string[] = [];
function backend(routes: Record<string, unknown>, status = 404) {
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    requests.push(input);
    const body = routes[input.split("?")[0]!];
    return body ? Response.json(body) : Response.json({ code: "NOT_FOUND", detail: "Không tìm thấy." }, { status });
  }));
}

function show(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

const table = (name: string) => screen.getByRole("table", { name });
const headers = (name: string) => within(table(name)).getAllByRole("columnheader").map((cell) => cell.textContent);

beforeEach(() => {
  requests = [];
  nav.query = "";
  session.role = "OWNER";
});
afterEach(() => {
  nav.push.mockReset();
  nav.replace.mockReset();
  vi.unstubAllGlobals();
});

describe("quy tắc hiển thị chứng từ", () => {
  it("DRAFT đổi tên theo loại phiếu", () => {
    expect([statusLabel("DRAFT", "REVERSAL"), statusLabel("DRAFT", "STOCKTAKE"), statusLabel("DRAFT", "RECEIPT"), statusLabel("DRAFT")])
      .toEqual(["Chờ duyệt", "Đang kiểm", "Nháp", "Chờ duyệt / Đang kiểm"]);
    expect(statusLabel("REVERSED", "RECEIPT")).toBe("Đã đảo");
  });

  it("chỉ kiểm kê và đảo là không có dòng hàng", () => {
    expect((["OPENING", "RECEIPT", "ISSUE", "WASTE", "STOCKTAKE", "REVERSAL"] as const).filter((type) => !hasOwnLines(type)))
      .toEqual(["STOCKTAKE", "REVERSAL"]);
  });

  it("phiếu chưa ghi sổ luôn nói rõ tồn chưa đổi; phiếu đã ghi sổ thì không cảnh báo", () => {
    expect(stockNotice({ type: "REVERSAL", status: "DRAFT", reversal: null })).toContain("CHƯA ghi sổ");
    expect(stockNotice({ type: "STOCKTAKE", status: "DRAFT", reversal: null })).toContain("CHƯA ghi sổ");
    expect(stockNotice({ type: "REVERSAL", status: "CANCELLED", reversal: null })).toContain("không thay đổi");
    expect(stockNotice({ type: "RECEIPT", status: "REVERSED", reversal: { id: 50, status: "POSTED" } })).toContain("#50");
    expect(stockNotice({ type: "RECEIPT", status: "POSTED", reversal: null })).toBeNull();
  });

  it("breadcrumb trang chứng từ", () => {
    expect(breadcrumbsFor("/documents")).toEqual(["Tra cứu", "Chứng từ"]);
    expect(breadcrumbsFor("/documents/41")).toEqual(["Tra cứu", "Chứng từ", "Chi tiết phiếu"]);
  });
});

describe("danh sách chứng từ", () => {
  it("gửi bộ lọc và trang trên URL; Enter mở chi tiết", async () => {
    nav.query = "type=RECEIPT&status=POSTED&from=2026-12-01&to=2026-12-14&page=2";
    backend({ "/api/documents": paged([item]) });
    show(<DocumentList />);
    const row = (await screen.findByText("Trần Kho")).closest("tr")!;
    expect(requests[0]).toBe("/api/documents?type=RECEIPT&status=POSTED&from=2026-12-01&to=2026-12-14&page=2");
    expect(within(row).getByText("14/12/2026 10:05")).toBeTruthy();
    expect(within(row).getByRole("link", { name: "#41" }).getAttribute("href")).toBe("/documents/41");
    fireEvent.keyDown(row, { key: "Enter" });
    expect(nav.push).toHaveBeenCalledWith("/documents/41");
  });

  it("bấm người tạo thì lọc, không mở phiếu", async () => {
    backend({ "/api/documents": paged([item]) });
    show(<DocumentList />);
    fireEvent.click(await screen.findByRole("button", { name: "Trần Kho" }));
    expect(nav.replace).toHaveBeenCalledWith("/documents?createdBy=2", { scroll: false });
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("phiếu đảo không hiện số dòng; DRAFT ghi theo loại", async () => {
    backend({ "/api/documents": paged([{ ...item, type: "REVERSAL", status: "DRAFT", lineCount: 0, reason: "Nhập nhầm" }]) });
    show(<DocumentList />);
    const row = (await screen.findByText("Nhập nhầm")).closest("tr")!;
    expect(within(row).getByText("Chờ duyệt")).toBeTruthy();
    expect(within(row).getByText("—")).toBeTruthy();
  });

  it("lọc theo SKU và lô: hiện chip, ghi chú giới hạn và bỏ lọc được", async () => {
    nav.query = "skuId=7&lotId=3&createdBy=2";
    backend({ "/api/documents": paged([item]), "/api/skus/7": sku });
    show(<DocumentList />);
    expect(await screen.findByRole("button", { name: "Bỏ lọc SKU" })).toBeTruthy();
    expect((await screen.findByText("SUA", { exact: false })).textContent).toContain("SKU: SUA");
    expect(screen.getByRole("button", { name: "Bỏ lọc Lô" }).textContent).toContain("#3");
    await screen.findByRole("button", { name: "Trần Kho" });
    expect(screen.getByRole("button", { name: "Bỏ lọc Người tạo" }).textContent).toContain("Trần Kho");
    expect(screen.getByRole("note").textContent).toContain("không gồm phiếu kiểm kê và phiếu đảo");
    fireEvent.click(screen.getByRole("button", { name: "Bỏ lọc Lô" }));
    expect(nav.replace).toHaveBeenCalledWith("/documents?skuId=7&createdBy=2", { scroll: false });
  });

  it("đang tải: bảng báo bận; rỗng: thông báo theo bộ lọc", async () => {
    nav.query = "status=CANCELLED";
    backend({ "/api/documents": paged([]) });
    show(<DocumentList />);
    expect(table("Danh sách chứng từ").getAttribute("aria-busy")).toBe("true");
    expect(await screen.findByText("Không có chứng từ khớp bộ lọc")).toBeTruthy();
  });

  it("lỗi máy chủ hiện thông báo và thử lại được", async () => {
    backend({}, 500);
    show(<DocumentList />);
    expect((await screen.findByRole("alert")).textContent).toContain("Không tìm thấy.");
    backend({ "/api/documents": paged([item]) });
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByRole("link", { name: "#41" })).toBeTruthy();
  });
});

describe("chi tiết chứng từ", () => {
  it("phiếu nhập: dòng hàng quy đổi, giá, cảnh báo tại thời điểm nhập, liên kết hai chiều", async () => {
    backend({ "/api/documents/41": receipt });
    show(<DocumentView documentId={41} />);
    expect(await screen.findByRole("heading", { name: "Chứng từ #41 · Nhập kho" })).toBeTruthy();
    const row = within(table("Dòng hàng")).getByText("Sữa tươi").closest("tr")!;
    for (const text of ["1 thung", "12.000 ml", "31,5", "17/12/2026"]) expect(within(row).getByText(text)).toBeTruthy();
    expect(within(row).getByRole("link", { name: "SUA" }).getAttribute("href")).toBe("/inventory/7");
    expect(within(row).getByRole("link", { name: "L-01" }).getAttribute("href")).toBe("/documents?skuId=7&lotId=3");
    expect(within(table("Biến động tồn kho")).getByRole("link", { name: "SUA" }).getAttribute("href")).toBe("/inventory/7?view=ledger");
    expect(screen.getByRole("list", { name: "Cảnh báo" }).textContent).toContain("Cận hạn tại thời điểm nhập: SUA, lô L-01");
    expect(screen.queryByRole("note")).toBeNull();
    // Mã SKU đã có trong dòng hàng nên không gọi thêm, và không tự tính tổng tiền.
    expect(requests).toEqual(["/api/documents/41"]);
    expect(screen.queryByText("378.000")).toBeNull();
  });

  it("nhân viên không có cột giá nhập, kể cả khi dữ liệu lỡ có giá", async () => {
    session.role = "STAFF";
    backend({ "/api/documents/41": receipt });
    show(<DocumentView documentId={41} />);
    await screen.findByRole("table", { name: "Dòng hàng" });
    expect(headers("Dòng hàng")).not.toContain("Giá nhập / ĐVT gốc");
    expect(screen.queryByText("31,5")).toBeNull();
  });

  it("cột lý do FEFO và đơn đã đặt chỉ hiện khi có dữ liệu", async () => {
    backend({ "/api/documents/41": receipt, "/api/documents/42": { ...receipt, id: 42, lines: [{ ...line, fefoOverrideReason: "Lô cũ móp", expectedOrderId: 8 }] } });
    const first = show(<DocumentView documentId={41} />);
    await screen.findByRole("table", { name: "Dòng hàng" });
    expect(headers("Dòng hàng")).not.toContain("Đơn đã đặt");
    first.unmount();
    show(<DocumentView documentId={42} />);
    expect(await screen.findByText("Lô cũ móp")).toBeTruthy();
    expect(headers("Dòng hàng")).toContain("Lý do chọn khác FEFO");
    expect(screen.getByText("#8")).toBeTruthy();
  });

  it("yêu cầu đảo chưa duyệt: nói rõ chưa ghi sổ, dòng gốc chỉ để tham chiếu, không có biến động", async () => {
    backend({ "/api/documents/50": reversal, "/api/documents/41": receipt });
    show(<DocumentView documentId={50} />);
    expect((await screen.findByRole("note")).textContent).toContain("CHƯA ghi sổ");
    expect(screen.queryByRole("table", { name: "Dòng hàng" })).toBeNull();
    const section = await screen.findByRole("region", { name: "Nội dung tham chiếu từ phiếu gốc #41" });
    expect(section.textContent).toContain("không phải biến động của phiếu đảo");
    expect(await within(section).findByText("Sữa tươi")).toBeTruthy();
    expect(screen.getByText("Chưa có biến động: phiếu chưa ghi sổ")).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Phiếu liên quan" })).getByRole("link", { name: "#41" }).getAttribute("href")).toBe("/documents/41");
  });

  it("phiếu đảo đã ghi sổ: chỉ biến động, không lấy dòng phiếu gốc; tra mã SKU qua skuId", async () => {
    backend({
      "/api/documents/50": {
        ...reversal, status: "POSTED", movements: [{ ...movement, qtyDelta: -12000 }],
        decision: { action: "APPROVE", by: { id: 1, fullName: "Chủ Kho" }, at: item.occurredAt, reason: "Đúng là nhập nhầm" },
      },
      "/api/skus/7": sku,
    });
    show(<DocumentView documentId={50} />);
    expect(await screen.findByRole("link", { name: "SUA" })).toBeTruthy();
    expect(within(table("Biến động tồn kho")).getByText("-12.000")).toBeTruthy();
    expect(screen.getByText("Duyệt bởi Chủ Kho lúc 14/12/2026 10:05: Đúng là nhập nhầm")).toBeTruthy();
    expect(screen.queryByRole("note")).toBeNull();
    expect(screen.queryByRole("region", { name: /Nội dung tham chiếu/ })).toBeNull();
    expect(requests).toEqual(["/api/documents/50", "/api/skus/7"]);
  });

  it("phiếu gốc đang có yêu cầu đảo: có nhãn chờ duyệt và liên kết sang yêu cầu", async () => {
    backend({ "/api/documents/41": { ...receipt, reversal: { id: 50, status: "DRAFT" } } });
    show(<DocumentView documentId={41} />);
    expect(await screen.findByText("Đang chờ duyệt đảo")).toBeTruthy();
    const related = screen.getByRole("list", { name: "Phiếu liên quan" });
    expect(related.textContent).toContain("Yêu cầu đảo (chưa ghi sổ)");
    expect(within(related).getByRole("link", { name: "#50" }).getAttribute("href")).toBe("/documents/50");
  });

  it("kiểm kê đang kiểm (DRAFT): chỉ lấy phần tổng hợp, KHÔNG hiện số chênh lệch (đếm mù, đợt 4.5d)", async () => {
    backend({
      "/api/documents/60": { ...reversal, id: 60, type: "STOCKTAKE", reversesDocumentId: null },
      // Phản hồi thật của Backend còn mang số hệ thống ở từng dòng; số mồi dưới đây không được xuất hiện ở bất kỳ đâu.
      "/api/stocktakes/60": {
        id: 60, status: "DRAFT", summary: { lines: 4, counted: 3, uncounted: 1, withVariance: 2 },
        lines: { items: [{ id: 1, systemQty: 987654, variance: 424242, currentQty: 777777 }], page: 0, size: 1, totalItems: 4, totalPages: 4 },
        unlistedLots: [], unlistedTotal: 0, unlistedLimit: 100,
      },
    });
    const { container } = show(<DocumentView documentId={60} />);
    const facts = await screen.findByLabelText("Số liệu kiểm kê");
    expect(facts.textContent).toBe("Tổng dòng4Đã đếm3Chưa đếm1");
    expect(screen.getByText("Đang kiểm")).toBeTruthy();
    expect(requests).toContain("/api/stocktakes/60?size=1");
    expect(screen.getByRole("link", { name: "Mở màn đếm" }).getAttribute("href")).toBe("/stocktakes/60");
    expect(screen.queryByText("Có chênh lệch")).toBeNull();
    for (const decoy of ["987654", "424242", "777777"]) expect(container.textContent).not.toContain(decoy);
  });

  it("kiểm kê đã ghi sổ (POSTED): giữ nguyên tóm tắt, có \"Có chênh lệch\"", async () => {
    backend({
      "/api/documents/61": { ...reversal, id: 61, type: "STOCKTAKE", status: "POSTED", reversesDocumentId: null },
      "/api/stocktakes/61": { id: 61, status: "POSTED", summary: { lines: 4, counted: 4, uncounted: 0, withVariance: 2 } },
    });
    show(<DocumentView documentId={61} />);
    const facts = await screen.findByLabelText("Số liệu kiểm kê");
    expect(facts.textContent).toBe("Tổng dòng4Đã đếm4Chưa đếm0Có chênh lệch2");
    expect(screen.queryByRole("link", { name: "Mở màn đếm" })).toBeNull();
  });

  it("biến động dài được phân trang tại trình duyệt", async () => {
    nav.query = "page=1";
    const many = Array.from({ length: 25 }, (_, index) => ({ ...movement, id: index + 1, lotCode: `LO-${index + 1}` }));
    backend({ "/api/documents/41": { ...receipt, movements: many } });
    show(<DocumentView documentId={41} />);
    await screen.findByText("LO-21");
    expect(within(table("Biến động tồn kho")).getAllByRole("row")).toHaveLength(6);
    expect(screen.queryByText("LO-20")).toBeNull();
    expect(screen.getByText("Trang 2/2 · 25 dòng")).toBeTruthy();
  });

  it("đang tải rồi phiếu không tồn tại", async () => {
    backend({});
    show(<DocumentView documentId={99} />);
    expect(screen.getByRole("status", { name: "Đang tải" })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Không tìm thấy trang" })).toBeTruthy();
  });

  it("lỗi khác 404 có nút thử lại", async () => {
    backend({}, 500);
    show(<DocumentView documentId={41} />);
    expect(await screen.findByRole("button", { name: "Thử lại" })).toBeTruthy();
  });
});
