import { describe, expect, it } from "vitest";
import { assertSafeIds, decodeExact, plainDecimal, quantitySign } from "@/lib/exact-decode";
import { JsonNumber, stringifyExact } from "@/lib/exact-json";
import { formatQuantity } from "@/lib/format";

describe("số lượng và giá", () => {
  it.each([
    ["9007199254740991", 9007199254740991],
    ["9007199254740993", "9007199254740993"],
    ["123456789012123456", "123456789012123456"],
    ["9223372036854775807", "9223372036854775807"],
    ["123456789012.123456", "123456789012.123456"],
    ["-123456789012123456", "-123456789012123456"],
    ["0.0000001", "0.0000001"],
    ["31.500000", 31.5],
    ["1.2E+3", 1200],
    ["0", 0],
  ])("giữ đúng %s", (literal, expected) => {
    expect(decodeExact<{ qty: unknown }>(`{"qty":${literal}}`).qty).toBe(expected);
  });

  it("áp dụng trong mảng lồng nhau, giữ null, chuỗi và trường không phải số lượng", () => {
    const text = '{"items":[{"quantity":9007199254740993,"unitCost":null,"lotCode":"{\\"qty\\":1}","totalItems":3,"factor":1000}]}';
    expect(decodeExact(text)).toEqual({ items: [{ quantity: "9007199254740993", unitCost: null, lotCode: '{"qty":1}', totalItems: 3, factor: 1000 }] });
  });

  it("hiển thị đúng từng chữ số sau khi giải mã", () => {
    const value = decodeExact<{ qtyDelta: string }>('{"qtyDelta":-123456789012123456}').qtyDelta;
    expect(formatQuantity(value)).toBe("-123.456.789.012.123.456");
  });

  it("đổi dạng mũ trên chuỗi, không qua Number", () => {
    expect(plainDecimal("9.007199254740993E+15")).toBe("9007199254740993");
    expect(plainDecimal("15E-3")).toBe("0.015");
    expect(plainDecimal("-0.000")).toBe("0");
  });

  it.each([
    ["-9007199254740993", -1],
    ["9007199254740993", 1],
    ["0", 0],
    ["0.000001", 1],
  ])("dấu của %s", (value, sign) => {
    expect(quantitySign(value)).toBe(sign);
  });
});

describe("ID 64 bit", () => {
  it("nhận đúng MAX_SAFE_INTEGER", () => {
    expect(decodeExact<{ id: number }>('{"id":9007199254740991}').id).toBe(9007199254740991);
  });

  it.each([
    '{"id":9007199254740992}',
    '{"id":9007199254740993}',
    '{"items":[{"skuId":9223372036854775807}]}',
    '{"createdBy":{"id":9007199254740992}}',
    '{"skuIds":[1,9007199254740992]}',
    '{"reversesDocumentId":1.0}',
    '{"lotId":1e3}',
  ])("chặn %s", (text) => {
    expect(() => decodeExact(text)).toThrow(expect.objectContaining({ code: "UNSAFE_ID" }));
    expect(() => assertSafeIds(text)).toThrow(expect.objectContaining({ code: "UNSAFE_ID" }));
  });

  it("không coi trường số lượng là ID và bỏ qua văn bản không phải JSON", () => {
    expect(() => assertSafeIds('{"quantity":9007199254740993,"skuId":null}')).not.toThrow();
    expect(() => assertSafeIds("<html>")).not.toThrow();
  });
});

describe("ghi JSON nguyên văn", () => {
  it("ghi chữ số không qua Number và bỏ undefined", () => {
    const body = { requestId: "r", lines: [{ skuId: 7, enteredQty: new JsonNumber("123456789012.123456"), note: undefined, lotId: null }], ok: true };
    expect(stringifyExact(body)).toBe('{"requestId":"r","lines":[{"skuId":7,"enteredQty":123456789012.123456,"lotId":null}],"ok":true}');
  });

  it.each([1.5, 9007199254740992, Number.NaN])("từ chối number %s", (value) => {
    expect(() => stringifyExact({ value })).toThrow(TypeError);
  });

  it.each(["1,5", "01", "1}", "", "Infinity"])("từ chối chữ %j", (literal) => {
    expect(() => stringifyExact(new JsonNumber(literal))).toThrow(TypeError);
  });
});
