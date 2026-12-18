import { describe, expect, it } from "vitest";
import { checkWasteLine, newWasteLine, reasonProblem, wasteBody, wastePayload, wastePreviewPayload, type WasteData } from "@/components/stock-write/waste-form";
import { decodeExact } from "@/lib/exact-decode";
import type { WastePreview } from "@/lib/waste-preview";

const BIG = "123456789012123456";
const text = `{"occurredAt":"x","feasible":true,"lines":[],"shortages":[],"lots":[{"skuId":5,"lotId":9,"lotCode":"L","expiryDate":"2026-12-01","daysLeft":-17,"expired":true,"currentQty":${BIG},"availableAtTime":${BIG},"fefoRank":null}],"note":""}`;
const line = (patch: Partial<ReturnType<typeof newWasteLine>> = {}) => ({ ...newWasteLine(), skuId: 5, unitId: "2", qty: "1,5", lotId: 9, ...patch });

describe("giải mã xem trước hủy", () => {
  it("trường `lots`: số 18 chữ số giữ nguyên, ID lô là số an toàn, lô hết hạn vẫn có mặt", () => {
    const preview = decodeExact<WastePreview>(text);
    expect(preview.lots[0]!.currentQty).toBe(BIG);
    expect(preview.lots[0]!.lotId).toBe(9);
    expect(preview.lots[0]!.expired).toBe(true);
  });

  it("ID lô vượt phạm vi an toàn bị chặn", () => {
    expect(() => decodeExact(text.replace('"lotId":9,', '"lotId":9007199254740993,'))).toThrow(/mã định danh/);
  });
});

describe("kiểm tra dòng và thân request hủy", () => {
  it("lô bắt buộc ở mọi dòng; lý do 3-200 sau khi cắt khoảng trắng", () => {
    expect(checkWasteLine(line(), true)).toEqual({});
    expect(checkWasteLine(line({ lotId: null }), true).lotId).toBe("Chọn lô cần hủy");
    expect(checkWasteLine(line({ skuId: null }), false).skuId).toBe("Chọn SKU");
    expect(reasonProblem("  ab  ")).toBeTruthy();
    expect(reasonProblem("abc")).toBeUndefined();
    expect(reasonProblem("x".repeat(200))).toBeUndefined();
    expect(reasonProblem("x".repeat(201))).toBeTruthy();
  });

  const data: WasteData = { reason: "  Hết hạn dùng ", occurredAt: "2026-12-17T09:30", lines: [line({ qty: "123456789012,123456" })] };

  it("thân ghi sổ: lô, lý do đã cắt, thời điểm giờ Việt Nam, số nguyên văn; không FEFO/ghi chú", () => {
    const body = wasteBody(wastePayload(data))("r-1");
    expect(body).toContain('"enteredQty":123456789012.123456');
    expect(body).toContain('"lotId":9');
    expect(body).toContain('"reason":"Hết hạn dùng"');
    expect(body).toContain('"occurredAt":"2026-12-17T09:30:00+07:00"');
    for (const absent of ["fefoOverrideReason", "note"]) expect(body).not.toContain(absent);
  });

  it("chữ ký xem trước không có lý do: đổi lý do không đổi, đổi SKU/đơn vị/số lượng/lô/thời điểm thì đổi", () => {
    const sig = (d: WasteData) => JSON.stringify(wastePreviewPayload(d));
    expect(sig(data)).not.toContain("Hết hạn");
    expect(sig({ ...data, reason: "Lý do khác hẳn" })).toBe(sig(data));
    const change = (patch: Partial<ReturnType<typeof line>>) => sig({ ...data, lines: [{ ...data.lines[0]!, ...patch }] });
    for (const patch of [{ qty: "2" }, { unitId: "1" }, { skuId: 6 }, { lotId: 10 }]) expect(change(patch)).not.toBe(sig(data));
    expect(sig({ ...data, occurredAt: "2026-12-17T10:30" })).not.toBe(sig(data));
  });
});
