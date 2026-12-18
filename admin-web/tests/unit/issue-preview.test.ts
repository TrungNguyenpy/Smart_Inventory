import { describe, expect, it } from "vitest";
import { decodeExact } from "@/lib/exact-decode";
import { bodyHasOverride, checkIssueLine, issueBody, issuePayload, issuePreviewPayload, newIssueLine, type IssueData } from "@/components/stock-write/issue-form";
import { selectable, shortagesOf, type IssuePreview } from "@/lib/issue-preview";

const BIG = "123456789012123456";
const line = (patch: Partial<ReturnType<typeof newIssueLine>> = {}) => ({ ...newIssueLine(), skuId: 5, unitId: "2", qty: "1,5", ...patch });

describe("giải mã xem trước xuất", () => {
  const text = `{"occurredAt":"x","feasible":false,"lines":[],"shortages":[{"code":"INSUFFICIENT_STOCK","skuId":5,"skuCode":"A","lotId":9,"lotCode":"L","requested":${BIG},"availableAtTime":1,"availableNow":${BIG},"baseUnit":"ml"}],"candidates":[{"skuId":5,"lotId":9,"lotCode":"L","expiryDate":null,"daysLeft":null,"expired":false,"currentQty":${BIG},"availableAtTime":${BIG},"fefoRank":1},{"skuId":5,"lotId":10,"lotCode":"M","expiryDate":null,"daysLeft":null,"expired":true,"currentQty":2,"availableAtTime":0,"fefoRank":null}],"note":""}`;

  it("giữ nguyên số 18 chữ số, ID lô là số an toàn", () => {
    const preview = decodeExact<IssuePreview>(text);
    expect(preview.shortages[0]!.requested).toBe(BIG);
    expect(preview.candidates[0]!.currentQty).toBe(BIG);
    expect(preview.candidates[0]!.lotId).toBe(9);
  });

  it("ID lô vượt phạm vi an toàn bị chặn", () => {
    expect(() => decodeExact(text.replace('"lotId":9,', '"lotId":9007199254740993,'))).toThrow(/mã định danh/);
  });

  it("chỉ lô có thứ hạng FEFO và chưa hết hạn mới chọn được", () => {
    const preview = decodeExact<IssuePreview>(text);
    expect(preview.candidates.map(selectable)).toEqual([true, false]);
  });

  it("mục thiếu hàng của lỗi 409: lấy đúng mã, bỏ mục lạ", () => {
    expect(shortagesOf({ items: [{ code: "INSUFFICIENT_STOCK_AT_TIME" }, { code: "KHAC" }, null] })).toHaveLength(1);
    expect(shortagesOf({})).toEqual([]);
  });
});

describe("kiểm tra dòng và thân request xuất", () => {
  it("chỉ kiểm hình thức; lô chỉ định cần lý do 3-200", () => {
    expect(checkIssueLine(line(), true)).toEqual({});
    expect(checkIssueLine(line({ skuId: null }), false).skuId).toBe("Chọn SKU");
    expect(checkIssueLine(line(), false).skuId).toBe("Chưa tải xong thông tin SKU");
    expect(checkIssueLine(line({ qty: "" }), true).enteredQty).toBe("Nhập số lượng");
    expect(checkIssueLine(line({ lotId: 9, reason: " ab " }), true).reason).toBeTruthy();
    expect(checkIssueLine(line({ lotId: 9, reason: "x".repeat(201) }), true).reason).toBeTruthy();
    expect(checkIssueLine(line({ lotId: 9, reason: "abc" }), true)).toEqual({});
  });

  const data: IssueData = { note: "ghi chú", occurredAt: "2026-12-17T09:30", lines: [line({ qty: "123456789012,123456", lotId: 9, reason: " Lý do " })] };

  it("quản lý: gửi lô, lý do đã cắt khoảng trắng, thời điểm giờ Việt Nam, số nguyên văn", () => {
    const body = issueBody(issuePayload(data, true))("r-1");
    expect(body).toContain('"enteredQty":123456789012.123456');
    expect(body).toContain('"lotId":9');
    expect(body).toContain('"fefoOverrideReason":"Lý do"');
    expect(body).toContain('"occurredAt":"2026-12-17T09:30:00+07:00"');
    expect(bodyHasOverride(body)).toBe(true);
  });

  it("nhân viên: không bao giờ có lô, lý do hay thời điểm dù nháp còn dữ liệu", () => {
    const body = issueBody(issuePayload(data, false))("r-1");
    for (const absent of ["lotId", "fefoOverrideReason", "occurredAt"]) expect(body).not.toContain(absent);
    expect(bodyHasOverride(body)).toBe(false);
  });

  it("xem trước không có ghi chú; mọi trường của dòng nằm trong chữ ký nên đổi trường nào cũng bỏ bản cũ", () => {
    const base = issuePreviewPayload(issuePayload(data, true));
    expect(JSON.stringify(base)).not.toContain("ghi chú");
    const sig = (d: IssueData) => JSON.stringify(issuePreviewPayload(issuePayload(d, true)));
    const change = (patch: Partial<ReturnType<typeof line>>) => sig({ ...data, lines: [{ ...data.lines[0]!, ...patch }] });
    expect(change({ qty: "2" })).not.toBe(sig(data));
    expect(change({ unitId: "1" })).not.toBe(sig(data));
    expect(change({ skuId: 6 })).not.toBe(sig(data));
    expect(change({ lotId: 10 })).not.toBe(sig(data));
    expect(change({ reason: "Lý do khác" })).not.toBe(sig(data));
    expect(sig({ ...data, occurredAt: "2026-12-17T10:30" })).not.toBe(sig(data));
  });
});
