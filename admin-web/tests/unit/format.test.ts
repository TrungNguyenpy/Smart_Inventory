import { describe, expect, it } from "vitest";
import { EMPTY, baseUnitLabel, formatDate, formatDateTime, formatQuantity, formatWithUnit } from "@/lib/format";

describe("formatDate", () => {
  it("đổi yyyy-MM-dd sang dd/MM/yyyy", () => {
    expect(formatDate("2026-12-14")).toBe("14/12/2026");
  });

  it.each([null, undefined, "", "14/12/2026", "2026-02-30", "2026-13-01"])("trả dấu gạch với %s", (value) => {
    expect(formatDate(value)).toBe(EMPTY);
  });
});

describe("formatDateTime", () => {
  it("hiển thị theo giờ Việt Nam, kể cả khi sang ngày mới", () => {
    expect(formatDateTime("2026-12-13T17:05:00Z")).toBe("14/12/2026 00:05");
    expect(formatDateTime("2026-12-14T12:32:00+07:00")).toBe("14/12/2026 12:32");
  });

  it.each([null, "2026-12-14T12:32:00", "không phải ngày"])("trả dấu gạch với %s", (value) => {
    expect(formatDateTime(value)).toBe(EMPTY);
  });
});

describe("formatQuantity", () => {
  it.each([
    [0, "0"],
    [999, "999"],
    [144000, "144.000"],
    [-12000, "-12.000"],
    [1.5, "1,5"],
    ["1234567.125", "1.234.567,125"],
    ["12345678901234567890.000001", "12.345.678.901.234.567.890,000001"],
  ])("định dạng %s thành %s, không làm tròn", (input, expected) => {
    expect(formatQuantity(input)).toBe(expected);
  });

  it.each([null, undefined, "", "1,5", "abc", Number.NaN, Number.POSITIVE_INFINITY])(
    "không biến %s thành 0",
    (value) => {
      expect(formatQuantity(value)).toBe(EMPTY);
    },
  );
});

describe("đơn vị tính", () => {
  it("dùng nhãn tiếng Việt cho đơn vị gốc và giữ mã đơn vị quy đổi", () => {
    expect(baseUnitLabel("piece")).toBe("cái");
    expect(formatWithUnit(144000, "ml")).toBe("144.000 ml");
    expect(formatWithUnit(12, "thung")).toBe("12 thung");
    expect(formatWithUnit(null, "g")).toBe(EMPTY);
  });
});
