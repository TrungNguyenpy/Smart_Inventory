import { afterEach, describe, expect, it, vi } from "vitest";
import {
  blindError,
  countBody,
  countingFinished,
  countPayload,
  emptyInput,
  expectedTotal,
  inputProblems,
  NOTE_REQUIRED_TEXT,
  postCount,
  reconcile,
  stocktakeViewPath,
  toBlindHistory,
  toBlindStocktake,
  type BlindStocktake,
} from "@/lib/stocktake-count";
import { ApiError } from "@/lib/problem";

/** Số "mồi": nếu bất kỳ con số nào trong đây lọt ra khỏi bộ đọc đếm mù, test dưới đây báo lỗi. */
const DECOYS = ["987654", "424242", "777777", "555555", "31.75"];

const lineJson = (extra = "") =>
  `{"id":5001,"sku":{"id":101,"code":"KK001","name":"Nguyên liệu 1","baseUnit":"g"},"lot":{"id":9001,"code":"L1","expiryDate":"2027-01-31"},` +
  `"systemQty":987654,"countedQty":120,"variance":424242,"variancePercent":31.75,"countedAt":"2026-12-19T03:00:00Z","countedBy":{"id":3,"fullName":"Lan"},` +
  `"note":"đếm lại","countCount":2,"currentQty":777777${extra}}`;

const stocktakeJson = (status = "DRAFT", lines = lineJson()) =>
  `{"id":60,"status":"${status}","reason":"Cuối tuần","locationCode":"MAIN","createdAt":"2026-12-19T01:00:00Z","createdBy":{"id":1,"fullName":"Chủ"},` +
  `"summary":{"lines":4,"counted":3,"uncounted":1,"withVariance":555555},` +
  `"lines":{"items":[${lines}],"page":0,"size":50,"totalItems":4,"totalPages":1},` +
  `"unlistedLots":[{"sku":{"id":102,"code":"KK002","name":"Nguyên liệu 2","baseUnit":"ml"},"lot":{"id":9002,"code":"L9","expiryDate":null},"currentQty":777777}],` +
  `"unlistedTotal":3,"unlistedLimit":100}`;

const noDecoys = (value: unknown) => {
  const text = JSON.stringify(value);
  for (const decoy of DECOYS) expect(text).not.toContain(decoy);
  for (const key of ["systemQty", "currentQty", "variance", "variancePercent", "withVariance"]) expect(text).not.toContain(key);
};

describe("bộ đọc đếm mù", () => {
  it("đợt DRAFT: không có số hệ thống, tồn hiện tại, chênh lệch hay withVariance trong kết quả", () => {
    const view = toBlindStocktake(stocktakeJson("DRAFT"));
    noDecoys(view);
    expect(view.summary).toEqual({ lines: 4, counted: 3, uncounted: 1 });
    expect(view.lines.items[0]).toMatchObject({ lotId: 9001, skuCode: "KK001", countedQty: "120", countedBy: { id: 3, name: "Lan" }, countCount: 2, note: "đếm lại" });
    expect(view.unlisted).toEqual([{ skuId: 102, skuCode: "KK002", skuName: "Nguyên liệu 2", baseUnit: "ml", lotId: 9002, lotCode: "L9", expiryDate: null }]);
    expect(view.unlistedTotal).toBe(3);
  });

  it("đợt đã chốt (POSTED, CANCELLED): withVariance của tóm tắt được giữ, số hệ thống vẫn bị bỏ", () => {
    for (const status of ["POSTED", "CANCELLED"]) {
      const view = toBlindStocktake(stocktakeJson(status));
      expect(view.summary.withVariance).toBe(555555);
      expect(JSON.stringify(view.lines)).not.toMatch(/systemQty|currentQty|variance/);
    }
  });

  it("bỏ hẳn bảng dòng khi chỉ cần tóm tắt (khối trên trang chứng từ)", () => {
    const view = toBlindStocktake(stocktakeJson("DRAFT"), false);
    expect(view.lines.items).toEqual([]);
    expect(view.unlisted).toEqual([]);
    noDecoys(view);
  });

  it("số đếm lớn được giữ đúng từng chữ số; dòng chưa đếm có countedQty null (khác 0)", () => {
    const big = toBlindStocktake(stocktakeJson("DRAFT", lineJson().replace('"countedQty":120', '"countedQty":9007199254740993')));
    expect(big.lines.items[0]!.countedQty).toBe("9007199254740993");
    const none = toBlindStocktake(stocktakeJson("DRAFT", lineJson().replace('"countedQty":120', '"countedQty":null')));
    expect(none.lines.items[0]!.countedQty).toBeNull();
    const zero = toBlindStocktake(stocktakeJson("DRAFT", lineJson().replace('"countedQty":120', '"countedQty":0')));
    expect(zero.lines.items[0]!.countedQty).toBe("0");
  });

  it("ID vượt giới hạn an toàn không bị ép sang Number", () => {
    expect(() => toBlindStocktake(stocktakeJson("DRAFT", lineJson().replace('"id":9001', '"id":9007199254740993')))).toThrowError(ApiError);
  });

  it("lịch sử đếm: không systemQty, variance, variancePercent; giữ nhãn đã bị thay thế", () => {
    const item = (id: number, superseded: boolean) =>
      `{"id":${id},"lineId":5001,"stocktakeId":60,"sku":{"id":101,"code":"KK001","name":"N","baseUnit":"g"},"lot":{"id":9001,"code":"L1","expiryDate":null},` +
      `"countedQty":${id},"systemQty":987654,"variance":424242,"variancePercent":31.75,"countedAt":"2026-12-19T03:00:00Z","countedBy":{"id":3,"fullName":"Lan"},"note":null,"source":"UI","superseded":${superseded}}`;
    const history = toBlindHistory(`{"items":[${item(2, false)},${item(1, true)}],"page":0,"size":20,"totalItems":2,"totalPages":1}`);
    noDecoys(history);
    expect(history.items.map((entry) => [entry.countedQty, entry.superseded])).toEqual([["2", false], ["1", true]]);
  });
});

describe("lỗi và phản hồi ghi", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("blindError: NOTE_REQUIRED bỏ extras, dùng câu cố định không số", () => {
    const raw = new ApiError(422, "NOTE_REQUIRED", "Lệch 31% so với tồn hệ thống 987654", "cid", [], null, { field: "note", systemQty: 987654, countedQty: 5, variance: 424242 });
    const clean = blindError(raw) as ApiError;
    expect(clean.detail).toBe(NOTE_REQUIRED_TEXT);
    expect(clean.extensions).toEqual({ field: "note" });
    noDecoys({ detail: clean.detail, extensions: clean.extensions, errors: clean.errors, message: clean.message });
  });

  it("blindError: mọi lỗi khác chỉ giữ trường mở rộng trong danh sách trắng", () => {
    const raw = new ApiError(422, "LOT_NOT_IN_SCOPE", "Lô ngoài phạm vi", null, [], null, { lotId: 9, skuId: 3, systemQty: 987654, variance: 424242 });
    expect((blindError(raw) as ApiError).extensions).toEqual({ lotId: 9, skuId: 3 });
    const other = new Error("x");
    expect(blindError(other)).toBe(other);
  });

  it("postCount: phản hồi 201 mang số hệ thống được rút gọn ngay, số đếm lớn giữ nguyên", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          `{"id":7,"lineId":5001,"stocktakeId":60,"sku":{"id":101,"code":"KK001","name":"N","baseUnit":"g"},"lot":{"id":9001,"code":"L1","expiryDate":null},"countedQty":9007199254740993,` +
            `"systemQty":987654,"variance":424242,"variancePercent":31.75,"countedAt":"2026-12-19T03:00:00Z","countedBy":{"id":3,"fullName":"Lan"},"note":null,"source":"UI","superseded":false}`,
          { status: 201, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    const result = await postCount(60, "{}", 3);
    expect(result.status).toBe(201);
    expect(result.count.countedQty).toBe("9007199254740993");
    noDecoys(result);
  });

  it("postCount: lỗi NOTE_REQUIRED của Backend được lọc trước khi ném ra", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json(
          { status: 422, code: "NOTE_REQUIRED", title: "t", detail: "Lệch trên 10% so với tồn hệ thống", field: "note", systemQty: 987654, countedQty: 5, variance: 424242 },
          { status: 422, headers: { "Content-Type": "application/problem+json" } },
        ),
      ),
    );
    const error = (await postCount(60, "{}", 3).catch((caught: unknown) => caught)) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.code).toBe("NOTE_REQUIRED");
    noDecoys({ detail: error.detail, extensions: error.extensions, errors: error.errors, message: error.message });
  });
});

describe("đường dẫn, nội dung gửi và đối soát", () => {
  const filters = { counted: "all", skuId: null, page: 0 } as const;

  it("không bao giờ gửi hasVariance; ánh xạ counted", () => {
    expect(stocktakeViewPath(60, filters)).toBe("/api/stocktakes/60?page=0&size=50");
    expect(stocktakeViewPath(60, { counted: "no", skuId: 7, page: 2 })).toBe("/api/stocktakes/60?counted=false&skuId=7&page=2&size=50");
    expect(stocktakeViewPath(60, { counted: "yes", skuId: null, page: 0 })).toContain("counted=true");
    for (const f of [filters, { counted: "no", skuId: 7, page: 2 } as const]) expect(stocktakeViewPath(60, f)).not.toContain("hasVariance");
  });

  it("thân gửi: requestId đứng đầu, số đúng từng chữ số, 0 hợp lệ, ghi chú rỗng thì bỏ", () => {
    const input = { ...emptyInput("11"), qty: "123456789012,123456", unitId: "12" };
    expect(countBody(countPayload(9001, input))("rid")).toBe('{"requestId":"rid","lotId":9001,"unitId":12,"enteredQty":123456789012.123456}');
    expect(countBody(countPayload(9001, { ...input, qty: "0", note: "  đếm lại  " }))("rid")).toBe('{"requestId":"rid","lotId":9001,"unitId":12,"enteredQty":0,"note":"đếm lại"}');
  });

  it("kiểm tra nhập: trống, dấu chấm, quá giới hạn, ghi chú ngắn/dài; 0 hợp lệ", () => {
    const base = emptyInput("1");
    expect(inputProblems({ ...base, qty: "" }).qty).toBeTruthy();
    expect(inputProblems({ ...base, qty: "0" })).toEqual({});
    expect(inputProblems({ ...base, qty: "1.5" }).qty).toMatch(/dấu phẩy/);
    expect(inputProblems({ ...base, qty: "1,1234567" }).qty).toMatch(/6 chữ số thập phân/);
    expect(inputProblems({ ...base, qty: "5", note: "ab" }).note).toBeTruthy();
    expect(inputProblems({ ...base, qty: "5", note: "a".repeat(201) }).note).toBeTruthy();
    expect(inputProblems({ ...base, qty: "5", note: "abc" })).toEqual({});
    expect(inputProblems({ ...base, qty: "5", noteOpen: true, note: "" }).note).toBeTruthy();
  });

  const view = (summary: BlindStocktake["summary"], totalItems: number, unlistedTotal = 0): BlindStocktake =>
    ({ summary, lines: { items: [], page: 0, size: 50, totalItems, totalPages: 1 }, unlistedTotal }) as unknown as BlindStocktake;
  const summary = { lines: 100, counted: 30, uncounted: 70 };

  it("tổng cần so theo bộ lọc; lọc theo SKU thì không so với tổng toàn đợt", () => {
    expect(expectedTotal(summary, { counted: "all", skuId: null })).toBe(100);
    expect(expectedTotal(summary, { counted: "yes", skuId: null })).toBe(30);
    expect(expectedTotal(summary, { counted: "no", skuId: null })).toBe(70);
    expect(expectedTotal(summary, { counted: "all", skuId: 5 })).toBeNull();
    expect(expectedTotal(summary, { counted: "no", skuId: 5 })).toBeNull();
  });

  it("reconcile: khớp, lệch, và bộ lọc SKU với 2 dòng không bị báo lệch so với 100", () => {
    expect(reconcile(view(summary, 100), { counted: "all", skuId: null })).toEqual({ ok: true });
    expect(reconcile(view(summary, 99), { counted: "all", skuId: null })).toEqual({ ok: false, expected: 100, actual: 99 });
    expect(reconcile(view(summary, 70), { counted: "no", skuId: null })).toEqual({ ok: true });
    expect(reconcile(view(summary, 69), { counted: "no", skuId: null })).toEqual({ ok: false, expected: 70, actual: 69 });
    expect(reconcile(view(summary, 2), { counted: "all", skuId: 5 })).toEqual({ ok: true });
  });

  it("đã đếm xong chỉ khi hết dòng chưa đếm và hết lô chưa có dòng", () => {
    expect(countingFinished(view({ lines: 3, counted: 3, uncounted: 0 }, 3, 0))).toBe(true);
    expect(countingFinished(view({ lines: 3, counted: 3, uncounted: 0 }, 3, 2))).toBe(false);
    expect(countingFinished(view({ lines: 3, counted: 2, uncounted: 1 }, 3, 0))).toBe(false);
  });
});
