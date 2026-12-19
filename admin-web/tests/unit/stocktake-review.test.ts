// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeExact } from "@/lib/exact-decode";
import { ApiError } from "@/lib/problem";
import {
  buildLotIndex,
  conflictLotIds,
  conflictOf,
  conflictRemainder,
  lotLabel,
  reviewPath,
  toApprovalResult,
  toReviewView,
  type LotIndex,
} from "@/lib/stocktake-review";

const sku = (id: number, code = `SKU${id}`) => ({ id, code, name: `Tên ${code}`, baseUnit: "g" });
const lot = (id: number, code = `L${id}`) => ({ id, code, expiryDate: null });
const approval = {
  postedAt: "2026-12-19T05:00:00Z",
  postedBy: { id: 7, fullName: "Quản lý" },
  reason: "Kiểm kê cuối tháng",
  summary: { lines: 3, adjusted: 2, unchanged: 1, increasedLines: 1, decreasedLines: 1 },
  bySku: [{ sku: sku(1), adjustedLines: 2, increasedLines: 1, decreasedLines: 1, increaseBaseQty: 3, decreaseBaseQty: "__BIG__" }],
};

/** JSON thật có số vượt 2^53: dựng bằng thay chuỗi vì literal JS đã bị làm tròn. */
const raw = (value: unknown): string =>
  JSON.stringify(value).replace('"__BIG__"', "9007199254740993").replace('"__NEG__"', "-9007199254740986").replace('"__PCT__"', "12.50");

const view = (extra: Record<string, unknown> = {}) =>
  raw({
    id: 5,
    status: "DRAFT",
    reason: "Kiểm kê",
    locationCode: "MAIN",
    createdAt: "2026-12-18T03:00:00Z",
    createdBy: { id: 2, fullName: "A" },
    summary: { lines: 3, counted: 2, uncounted: 1, withVariance: 1 },
    lines: {
      items: [
        { id: 11, sku: sku(1), lot: lot(100), systemQty: "__BIG__", countedQty: 7, variance: "__NEG__", variancePercent: "__PCT__", countedAt: "2026-12-18T04:00:00Z", countedBy: { id: 3, fullName: "B" }, note: null, countCount: 1, currentQty: 10 },
        { id: 12, sku: sku(2), lot: lot(200), systemQty: null, countedQty: null, variance: null, variancePercent: null, countedAt: null, countedBy: null, note: null, countCount: 0, currentQty: 4 },
      ],
      page: 0, size: 100, totalItems: 2, totalPages: 1,
    },
    unlistedLots: [{ sku: sku(3), lot: lot(300), currentQty: 12 }],
    unlistedTotal: 1,
    unlistedLimit: 100,
    ...extra,
  });

describe("bộ đọc đối chiếu giữ nguyên chữ số", () => {
  it("số lượng vượt 2^53 giữ chuỗi chữ số gốc; phần trăm giữ dạng thập phân; null vẫn là null", () => {
    const parsed = toReviewView(decodeExact(view()));
    const first = parsed.lines.items[0]!;
    expect(first.systemQty).toBe("9007199254740993");
    expect(first.variance).toBe("-9007199254740986");
    expect(first.variancePercent).toBe("12.5");
    expect(first.currentQty).toBe("10");
    const second = parsed.lines.items[1]!;
    expect([second.systemQty, second.countedQty, second.variance, second.variancePercent]).toEqual([null, null, null, null]);
    expect(parsed.unlisted[0]).toMatchObject({ skuId: 3, lotId: 300, currentQty: "12" });
    expect(parsed.approval).toBeNull();
  });

  it("phản hồi duyệt: tồn lúc đếm, tồn trước duyệt, biến động và điều chỉnh là bốn số riêng; thiếu thì null chứ không phải 0", () => {
    const text = raw({
      id: 5,
      status: "POSTED",
      approval,
      adjustments: [
        { sku: sku(1), lot: lot(100), systemQty: 10, countedQty: 7, delta: -3, occurredAt: "2026-12-18T04:00:00Z", preQty: 12, driftQty: 2 },
        { sku: sku(2), lot: lot(200), systemQty: 5, countedQty: 8, delta: 3, occurredAt: "2026-12-18T04:01:00Z", preQty: null, driftQty: null },
      ],
    });
    const result = toApprovalResult(decodeExact(text));
    const [a, b] = result.adjustments;
    expect(a).toMatchObject({ systemQty: "10", preQty: "12", driftQty: "2", countedQty: "7", delta: "-3" });
    // preQty - systemQty = driftQty; countedQty - systemQty = delta: hai quan hệ khác nhau, không lẫn.
    expect(Number(a!.preQty) - Number(a!.systemQty)).toBe(Number(a!.driftQty));
    expect(Number(a!.countedQty) - Number(a!.systemQty)).toBe(Number(a!.delta));
    expect(b).toMatchObject({ preQty: null, driftQty: null });
    expect(result.approval.bySku[0]!.decreaseBaseQty).toBe("9007199254740993");
    expect(result.approval.summary).toEqual({ lines: 3, adjusted: 2, unchanged: 1, increasedLines: 1, decreasedLines: 1 });
  });

  it("phản hồi hỏng báo BAD_RESPONSE thay vì hiện số sai", () => {
    expect(() => toApprovalResult({ id: 1, status: "POSTED" })).toThrow(/không đọc được/);
    expect(() => toReviewView(decodeExact(JSON.stringify({ id: 1, status: "DRAFT", summary: {} })))).toThrow(/không đọc được/);
  });
});

describe("đường dẫn đối chiếu", () => {
  it("mặc định chỉ dòng có chênh lệch, 100 dòng mỗi trang; tất cả dòng thì không gửi hasVariance", () => {
    expect(reviewPath(5, { onlyVariance: true, skuId: null, page: 0 })).toBe("/api/stocktakes/5?hasVariance=true&page=0&size=100");
    expect(reviewPath(5, { onlyVariance: false, skuId: 9, page: 2 })).toBe("/api/stocktakes/5?skuId=9&page=2&size=100");
  });
});

describe("danh sách lỗi duyệt (mã lỗi đầy đủ của Backend)", () => {
  const fail = (code: string, extensions: Record<string, unknown>) => new ApiError(409, code, "Chi tiết của Backend", null, [], null, extensions);

  it("STOCKTAKE_INCOMPLETE: tổng thật, danh sách bị cắt và lô chưa có dòng", () => {
    const conflict = conflictOf(
      fail("STOCKTAKE_INCOMPLETE", {
        uncountedTotal: 120,
        uncountedLines: [{ lineId: 1, skuId: 2, lotId: 3 }],
        unlistedTotal: 1,
        unlistedLots: [{ skuId: 4, lotId: 5, currentQty: "9007199254740993" }],
        limit: 50,
      }),
    );
    expect(conflict).toMatchObject({ code: "STOCKTAKE_INCOMPLETE", uncountedTotal: 120, unlistedTotal: 1, limit: 50 });
    if (conflict?.code !== "STOCKTAKE_INCOMPLETE") throw new Error("sai loại");
    expect(conflict.unlistedLots[0]!.currentQty).toBe("9007199254740993");
    expect(conflictRemainder(conflict.uncountedTotal, conflict.uncountedLines.length)).toBe(119);
    expect([...conflictLotIds(conflict)].sort()).toEqual([3, 5]);
  });

  it("STOCKTAKE_RETROACTIVE và STOCKTAKE_HISTORY_NEGATIVE", () => {
    const retro = conflictOf(fail("STOCKTAKE_RETROACTIVE", { total: 2, lines: [{ lineId: 1, skuId: 2, lotId: 3 }, { lineId: 4, skuId: 5, lotId: 6 }], limit: 50 }));
    expect(retro).toMatchObject({ code: "STOCKTAKE_RETROACTIVE", total: 2 });
    const negative = conflictOf(fail("STOCKTAKE_HISTORY_NEGATIVE", { total: 1, items: [{ skuId: 2, lotId: 3, at: "2026-12-18T04:00:00Z", running: -5 }], limit: 50 }));
    expect(negative).toMatchObject({ code: "STOCKTAKE_HISTORY_NEGATIVE", items: [{ lotId: 3, running: "-5" }] });
  });

  it("hình dạng không đọc được hoặc mã khác thì trả null (hiện detail của Backend)", () => {
    expect(conflictOf(fail("STOCKTAKE_INCOMPLETE", { uncountedLines: "x" }))).toBeNull();
    expect(conflictOf(fail("STATE_CONFLICT", {}))).toBeNull();
    expect(conflictOf(new Error("x"))).toBeNull();
  });
});

describe("nhãn SKU/lô: tra theo lotId và đối chiếu skuId, không theo vị trí", () => {
  const index: LotIndex = new Map([[200, { skuId: 2, skuCode: "TRA", skuName: "Trà", baseUnit: "g", lotId: 200, lotCode: "L2" }]]);
  it("khớp cả hai thì hiện mã; lệch skuId hoặc không có thì hiện ID chính xác", () => {
    expect(lotLabel(index, 2, 200)).toBe("TRA · lô L2");
    expect(lotLabel(index, 9, 200)).toBe("Lô #200 (SKU #9)");
    expect(lotLabel(index, 2, 201)).toBe("Lô #201 (SKU #2)");
    expect(lotLabel(null, 2, 200)).toBe("Lô #200 (SKU #2)");
  });
});

describe("chỉ mục lô dựng từ toàn đợt", () => {
  afterEach(() => vi.unstubAllGlobals());
  const page = (n: number, totalPages: number, lotIds: number[]) =>
    Response.json({
      id: 5, status: "DRAFT", reason: null, locationCode: "MAIN", createdAt: "x", createdBy: null,
      summary: { lines: 300, counted: 0, uncounted: 300, withVariance: 0 },
      lines: { items: lotIds.map((lotId) => ({ id: lotId, sku: sku(lotId + 1000), lot: lot(lotId), systemQty: 1, countedQty: null, variance: null, variancePercent: null, countedAt: null, countedBy: null, note: null, countCount: 0, currentQty: 1 })), page: n, size: 100, totalItems: 300, totalPages },
      unlistedLots: n === 0 ? [{ sku: sku(7), lot: lot(777), currentQty: 3 }] : [], unlistedTotal: n === 0 ? 1 : 0, unlistedLimit: 100,
    });

  it("không lọc theo bộ lọc đang xem, tuần tự theo trang và dừng khi đã đủ", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      urls.push(url);
      const n = Number(new URL(url, "http://x").searchParams.get("page"));
      return page(n, 3, n === 0 ? [1] : n === 1 ? [2, 150] : [3]);
    }));
    const index = await buildLotIndex(5, new Set([150, 777]));
    expect(urls).toHaveLength(2); // trang 0 và 1: đã tìm đủ 150 và lô chưa có dòng 777
    expect(urls.every((url) => !url.includes("hasVariance") && !url.includes("skuId"))).toBe(true);
    expect(index.get(150)).toMatchObject({ skuId: 1150, lotId: 150 });
    expect(index.get(777)).toMatchObject({ skuId: 7 });
  });

  it("tối đa 20 trang; lô không tìm thấy thì không có trong chỉ mục (nhãn rơi về ID)", async () => {
    const fetchMock = vi.fn(async (url: string) => page(Number(new URL(url, "http://x").searchParams.get("page")), 50, [1]));
    vi.stubGlobal("fetch", fetchMock);
    const index = await buildLotIndex(5, new Set([424242]));
    expect(fetchMock).toHaveBeenCalledTimes(20);
    expect(index.has(424242)).toBe(false);
    expect(lotLabel(index, 1, 424242)).toBe("Lô #424242 (SKU #1)");
  });
});

describe("tách biệt với màn đếm (QĐ-B1 là quy ước giao diện)", () => {
  const SRC = new URL("../../src", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
  const read = (path: string) => readFileSync(join(SRC, path), "utf8");

  it("không module nào của màn đếm import bộ đọc đối chiếu/duyệt hay khóa cache của chúng", () => {
    const countFiles = ["lib/stocktake-count.ts", "lib/count-drafts.ts", ...readdirSync(join(SRC, "components/stocktakes")).filter((name) => name.startsWith("count-")).map((name) => `components/stocktakes/${name}`)];
    expect(countFiles.length).toBeGreaterThanOrEqual(6);
    for (const file of countFiles) {
      const text = read(file);
      expect(text, file).not.toMatch(/stocktake-review|stocktake-approve|REVIEW_KEY|RESULT_KEY|stocktake-review"/);
    }
  });

  it("bộ đọc đếm mù vẫn không có số hệ thống; bộ đọc đối chiếu dùng khóa cache riêng", () => {
    expect(read("lib/stocktake-count.ts")).not.toMatch(/systemQty:|variance:|currentQty:/);
    const review = read("lib/stocktake-review.ts");
    expect(review).toContain('REVIEW_KEY = "stocktake-review"');
    expect(read("components/stocktakes/review-screen.tsx")).toMatch(/gcTime: 0/);
  });
});
