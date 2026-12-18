import { describe, expect, it } from "vitest";
import {
  bodyHasPrice, checkReceiptLine, emptyReceipt, previewPayload, receiptBody, receiptPayload, type ReceiptData,
} from "@/components/stock-write/receipt-form";
import { ApiError } from "@/lib/problem";
import { appendFlag, canOpenDocument, lineErrors, vietnamTime } from "@/lib/stock-write";

const data = (patch: Partial<ReceiptData["lines"][number]> = {}, header: Partial<ReceiptData> = {}): ReceiptData => {
  const base = emptyReceipt();
  return { ...base, ...header, lines: [{ ...base.lines[0]!, skuId: 5, unitId: "2", qty: "123456789012,123456", unitCost: "999999999999,999999", expiryDate: "2027-01-31", ...patch }] };
};
const tracked = () => true;

describe("thân phiếu nhập", () => {
  it("giữ nguyên 18 chữ số, không qua Number", () => {
    const body = receiptBody(receiptPayload(data(), { priced: true, trackExpiry: tracked }), false)("id-1");
    expect(body).toBe(
      '{"requestId":"id-1","lines":[{"skuId":5,"unitId":2,"enteredQty":123456789012.123456,"expiryDate":"2027-01-31","unitCost":999999999999.999999}]}',
    );
  });

  it("STAFF không gửi giá và thời điểm; quản lý gửi thời điểm theo giờ Việt Nam", () => {
    const input = data({}, { occurredAt: "2026-12-17T08:30", note: "  ghi chú " });
    const staff = receiptBody(receiptPayload(input, { priced: false, trackExpiry: tracked }), false)("a");
    expect(staff).not.toContain("unitCost");
    expect(staff).not.toContain("occurredAt");
    expect(staff).toContain('"note":"ghi chú"');
    expect(receiptPayload(input, { priced: true, trackExpiry: tracked }).occurredAt).toBe("2026-12-17T08:30:00+07:00");
    expect(vietnamTime("2026-12-17")).toBeNull();
  });

  it("SKU không theo dõi hạn thì không gửi hạn; xem trước không gửi giá, lô, ghi chú", () => {
    const payload = receiptPayload(data({ lotCode: "L-1" }, { note: "x" }), { priced: true, trackExpiry: () => false });
    expect(payload.lines[0]!.expiryDate).toBeUndefined();
    const preview = previewPayload(receiptPayload(data({ lotCode: "L-1" }, { note: "x" }), { priced: true, trackExpiry: tracked }));
    expect(Object.keys(preview.lines[0]!).sort()).toEqual(["enteredQty", "expiryDate", "skuId", "unitId"]);
    expect(Object.keys(preview)).not.toContain("note");
  });

  it("kiểm tra trước khi gửi", () => {
    const line = data({ skuId: null, unitId: "", qty: "1.5", lotCode: "-x", expiryDate: "", unitCost: "1,1234567" }).lines[0]!;
    expect(Object.keys(checkReceiptLine(line, true, true)).sort()).toEqual(["enteredQty", "expiryDate", "lotCode", "skuId", "unitCost", "unitId"]);
    expect(checkReceiptLine(line, true, false).unitCost).toBeUndefined();
    expect(checkReceiptLine(data().lines[0]!, undefined, true).skuId).toBeDefined();
    expect(checkReceiptLine(data().lines[0]!, true, true)).toEqual({});
  });

  it("thêm cờ xác nhận không đổi một byte nào khác, không thêm hai lần", () => {
    const body = receiptBody(receiptPayload(data(), { priced: true, trackExpiry: tracked }), false)("id-1");
    const confirmed = appendFlag(body, "confirmLargeQuantity");
    expect(confirmed).toBe(`${body.slice(0, -1)},"confirmLargeQuantity":true}`);
    expect(appendFlag(confirmed, "confirmLargeQuantity")).toBe(confirmed);
    expect(bodyHasPrice(confirmed)).toBe(true);
    expect(bodyHasPrice('{"lines":[{"skuId":1}]}')).toBe(false);
  });

  it("lỗi theo dòng và giới hạn route 15 chữ số khác MAX_SAFE_INTEGER", () => {
    const error = new ApiError(422, "VALIDATION_FAILED", "x", null, [
      { field: "lines[1].enteredQty", message: "a" },
      { field: "lines[1].enteredQty", message: "b" },
      { field: "occurredAt", message: "c" },
    ]);
    expect(lineErrors(error)).toEqual({ 1: { enteredQty: "a; b" } });
    expect(canOpenDocument(999_999_999_999_999)).toBe(true);
    expect(canOpenDocument(1_000_000_000_000_000)).toBe(false);
    expect(Number.isSafeInteger(1_000_000_000_000_000)).toBe(true);
  });
});
