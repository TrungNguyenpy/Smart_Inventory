import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { fetchDocumentExact, lineFactorText, scanRawLineFactors, type DocumentLine } from "@/lib/documents";
import { field, JsonNumber, literalOf, parseJsonExact } from "@/lib/exact-json";
import { applySku, exactFromParsed, exactFromText, scanRawNumbers, scanRawUnitFactors, skuKey, unitFactorText, type SkuDetail } from "@/lib/skus";

/** W1 v3 (docs/52): đọc số nguyên văn bằng bộ phân tích JSON, không phụ thuộc thứ tự trường hay nội dung chuỗi. */
const BIG = "9007199254740993"; // 2^53 + 1
const BIG2 = "9007199254740995";
const HUGE = "123456789012345678"; // 18 chữ số

describe("parseJsonExact", () => {
  it("giữ nguyên văn mọi dạng số", () => {
    const root = parseJsonExact(`[${BIG}, -0, 12.500, 1e3, 0.1, 2E+2, ${HUGE}]`);
    expect((root as JsonNumber[]).map((node) => node.literal)).toEqual([BIG, "-0", "12.500", "1e3", "0.1", "2E+2", HUGE]);
  });

  it("đọc đúng chuỗi có dấu nháy thoát, ngoặc, unicode và chuỗi giống JSON", () => {
    const name = 'a"b\\c {"id":1,"factor":9} [x] \u00e9 \n tab\t';
    const root = parseJsonExact(JSON.stringify({ name, list: [1, { k: "}" }] }));
    expect(field(root, "name")).toBe(name);
    expect(field(root, "list")).toHaveLength(2);
  });

  it("chấp nhận khoảng trắng tùy ý, object/mảng rỗng, true/false/null; khóa trùng thì giá trị sau thắng", () => {
    const root = parseJsonExact(' \n{ "a" : [ ] , "b":{ }, "c":true,"d":false ,"e":null,"x":1,"x":2 }\t');
    expect(field(root, "a")).toEqual([]);
    expect(field(root, "c")).toBe(true);
    expect(field(root, "e")).toBeNull();
    expect(literalOf(field(root, "x"))).toBe("2");
  });

  it.each(["", "{", "[1,]", '{"a":}', '{"a":1,}', "01", "1.", ".5", "+1", "NaN", "tru", '"abc', '{"a":1} x', "[1 2]", '{a:1}', '"\u0001"'])(
    "văn bản sai cú pháp %j thì ném SyntaxError",
    (text) => {
      expect(() => parseJsonExact(text)).toThrow(SyntaxError);
    },
  );

  it("chặn lồng quá sâu thay vì tràn ngăn xếp", () => {
    expect(() => parseJsonExact("[".repeat(500) + "]".repeat(500))).toThrow(SyntaxError);
  });
});

const sku = (units: string, tail = "") =>
  `{"name":"Sữa {x}","units":${units},"minStock":${BIG},"orderPackQty":null,"manualDailyUsage":12.500,"moqQty":${BIG2},"id":7,"code":"A","category":null,"baseUnit":"ml","trackExpiry":true${tail}}`;

describe("scanRawNumbers / scanRawUnitFactors không phụ thuộc thứ tự trường", () => {
  it("đổi thứ tự trường, tên chứa ngoặc nhọn: vẫn đúng", () => {
    expect(scanRawNumbers(sku("[]"))).toEqual({ minStock: BIG, orderPackQty: null, manualDailyUsage: "12.500", moqQty: BIG2 });
  });

  it("trường số lồng trong object khác hoặc trong chuỗi không bị nhận nhầm", () => {
    const text = JSON.stringify({ name: '"minStock":5', extra: { minStock: 6 }, list: [{ minStock: 7 }] }).replace(/\}$/, `,"minStock":${BIG}}`);
    expect(scanRawNumbers(text).minStock).toBe(BIG);
  });

  it("minStock dạng chuỗi hoặc boolean: không coi là số nguyên văn", () => {
    expect(scanRawNumbers('{"minStock":"5"}').minStock).toBe('"5"');
    expect(scanRawNumbers('{"minStock":true}').minStock).toBeNull();
  });

  it("hệ số đơn vị: đảo thứ tự trường trong từng đơn vị và giữa các đơn vị", () => {
    const units = `[{"factor":${BIG},"code":"siêu","id":2},{"code":"ml","id":1,"factor":1},{"id":3,"factor":${BIG2},"code":"x\\"}{"}]`;
    expect(scanRawUnitFactors(sku(units))).toEqual({ 1: "1", 2: BIG, 3: BIG2 });
    const exact = exactFromText(sku(units));
    expect(unitFactorText(exact, exact.sku.units.find((unit) => unit.id === 3)!)).toBe(BIG2);
  });

  it("văn bản sai cú pháp thì ném lỗi, không trả giá trị đoán", () => {
    expect(() => scanRawNumbers('{"minStock":9007199254740993')).toThrow(SyntaxError);
    expect(() => exactFromText("not json")).toThrow(SyntaxError);
  });
});

const line = (parts: { id: number; factor: string; name?: string; reorder?: boolean }) => {
  const fields: [string, unknown][] = [
    ["id", parts.id], ["skuId", 7], ["skuCode", "SUA"], ["skuName", parts.name ?? "Sữa"], ["lotId", 3], ["lotCode", "L"], ["expiryDate", null], ["unitId", 2],
    ["unitCode", "siêu"], ["enteredQty", 1], ["factor", `RAW${parts.factor}`], ["baseQty", 1], ["baseUnit", "ml"], ["unitCost", null], ["fefoOverrideReason", null], ["expectedOrderId", null],
  ];
  if (parts.reorder) fields.reverse();
  return `{${fields.map(([key, value]) => `${JSON.stringify(key)}:${JSON.stringify(value)}`).join(",").replace(`"RAW${parts.factor}"`, parts.factor)}}`;
};

describe("scanRawLineFactors / fetchDocumentExact", () => {
  it("nhiều dòng hàng hệ số lớn, thứ tự trường đảo, tên chứa {} \" và chuỗi giống JSON", () => {
    const lines = [
      line({ id: 11, factor: BIG, name: "Tên {có ngoặc}" }),
      line({ id: 12, factor: BIG2, name: 'Tên "nháy" và {"id":99,"factor":1}', reorder: true }),
      line({ id: 13, factor: HUGE, name: "}{", reorder: true }),
      line({ id: 14, factor: "24" }),
    ];
    const text = `{"id":5,"lines":[${lines.join(",")}],"movements":[],"warnings":[]}`;
    expect(scanRawLineFactors(text)).toEqual({ 11: BIG, 12: BIG2, 13: HUGE, 14: "24" });
  });

  it("chỉ lấy dòng hàng của phiếu, không lấy object khác có id và factor", () => {
    const text = `{"id":5,"decision":{"id":11,"factor":1},"lines":[${line({ id: 11, factor: BIG })}],"movements":[{"id":11,"factor":2}]}`;
    expect(scanRawLineFactors(text)).toEqual({ 11: BIG });
  });

  it("fetchDocumentExact gắn factorText cho mọi dòng, kể cả tên chứa ngoặc nhọn", async () => {
    const body = `{"id":5,"lines":[${line({ id: 11, factor: BIG, name: "{" })},${line({ id: 12, factor: BIG2, reorder: true })}],"movements":[],"warnings":[]}`;
    const original = globalThis.fetch;
    globalThis.fetch = (async () => new Response(body, { status: 200 })) as typeof fetch;
    try {
      const doc = await fetchDocumentExact(5);
      expect(doc.lines.map((entry) => entry.factorText)).toEqual([BIG, BIG2]);
    } finally {
      globalThis.fetch = original;
    }
  });
});

const base = { id: 11, skuId: 7, skuCode: "S", skuName: "S", lotId: 3, lotCode: "L", expiryDate: null, unitId: 2, unitCode: "u", enteredQty: 1, baseQty: 1, baseUnit: "ml", unitCost: null, fefoOverrideReason: null, expectedOrderId: null } as const;

describe("không bao giờ đưa số đã làm tròn như thể chính xác", () => {
  it("lineFactorText: nguyên văn > số an toàn > null", () => {
    expect(lineFactorText({ ...base, factor: 9007199254740992, factorText: BIG } as DocumentLine)).toBe(BIG);
    expect(lineFactorText({ ...base, factor: 24 } as DocumentLine)).toBe("24");
    expect(lineFactorText({ ...base, factor: 9007199254740992 } as DocumentLine)).toBeNull();
  });

  it("unitFactorText: không có nguyên văn và số không an toàn thì trả '?'", () => {
    const small = { id: 2, code: "a", factor: 24 };
    const big = { id: 3, code: "b", factor: 9007199254740992 };
    const exact = exactFromParsed({ id: 7, units: [small, big], minStock: 1, orderPackQty: null, moqQty: null, manualDailyUsage: null } as unknown as SkuDetail);
    expect(unitFactorText(exact, small)).toBe("24");
    expect(unitFactorText(exact, big)).toBe("?");
  });

  it("applySku: phản hồi có số có thể đã làm tròn thì làm mới chi tiết để đọc lại nguyên văn; số nhỏ thì không", () => {
    const client = new QueryClient();
    const calls: unknown[] = [];
    client.invalidateQueries = ((filters: { queryKey: unknown }) => {
      calls.push(filters.queryKey);
      return Promise.resolve();
    }) as typeof client.invalidateQueries;
    const small = { id: 7, units: [{ id: 1, code: "ml", factor: 1 }], minStock: 5, orderPackQty: null, moqQty: null, manualDailyUsage: 12.5 } as unknown as SkuDetail;
    applySku(client, small);
    expect(calls).not.toContainEqual(skuKey(7));
    calls.length = 0;
    applySku(client, { ...small, units: [{ id: 2, code: "siêu", factor: 9007199254740992 }] });
    expect(calls).toContainEqual(skuKey(7));
    calls.length = 0;
    applySku(client, { ...small, minStock: 2 ** 60 });
    expect(calls).toContainEqual(skuKey(7));
  });
});
