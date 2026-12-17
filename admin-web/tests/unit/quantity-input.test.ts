import { describe, expect, it } from "vitest";
import { parsePriceInput, parseQuantityInput } from "@/lib/form/quantity";

describe("ô số lượng và giá", () => {
  it.each([
    ["1", "1"],
    [" 007,500 ", "7.5"],
    ["123456789012,123456", "123456789012.123456"],
    ["999999999999,999999", "999999999999.999999"],
    ["0,000001", "0.000001"],
    ["1,0000000", "1"],
  ])("nhận %j", (text, literal) => {
    expect(parseQuantityInput(text)).toEqual({ ok: true, literal });
  });

  it.each(["", "1.5", "1.000", "-1", "1e3", "1 000", ",5", "5,", "1,2,3", "1234567890123", "1,1234567", "0", "0,0"])("từ chối %j", (text) => {
    expect(parseQuantityInput(text).ok).toBe(false);
  });

  it("giá nhập nhận 0, số lượng thì không", () => {
    expect(parsePriceInput("0")).toEqual({ ok: true, literal: "0" });
    expect(parseQuantityInput("0").ok).toBe(false);
  });
});
