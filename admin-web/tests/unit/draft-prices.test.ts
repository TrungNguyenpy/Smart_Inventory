import { beforeEach, describe, expect, it } from "vitest";
import { loadDraft, saveDraft } from "@/lib/draft-store";
import { bodyHasPrice, stripPrices } from "@/lib/draft-prices";
import { newIntent } from "@/lib/write-intent";

const data = (price: string, at = "2026-12-18T09:00") => ({ note: "", occurredAt: at, lines: [{ skuId: 5, unitCost: price, qty: "1" }] });
const body = '{"requestId":"r","lines":[{"skuId":5,"enteredQty":1,"unitCost":31.5}]}';

beforeEach(() => sessionStorage.clear());

describe("stripPrices", () => {
  it("gỡ giá và thời điểm khỏi nháp chưa gửi của cả hai form, giữ requestId", () => {
    const a = newIntent();
    const b = newIntent();
    saveDraft(7, "receipt", data("1,5"), a);
    saveDraft(7, "opening", data("2,5"), b);
    expect(stripPrices(7).sort()).toEqual(["opening", "receipt"]);
    for (const [form, intent] of [["receipt", a], ["opening", b]] as const) {
      const draft = loadDraft<ReturnType<typeof data>>(7, form)!;
      expect(draft.data.lines[0]!.unitCost).toBe("");
      expect(draft.data.occurredAt).toBe("");
      expect(draft.data.lines[0]!.qty).toBe("1");
      expect(draft.intent.requestId).toBe(intent.requestId);
    }
  });

  it("thân đã gửi có giá: gỡ giá, đánh dấu redacted, giữ chữ số các số khác", () => {
    saveDraft(7, "opening", data(""), { ...newIntent(), unresolved: true }, { body: body.replace("1,", "1.000000000000000001,"), at: "t" });
    expect(stripPrices(7, ["opening"])).toEqual(["opening"]);
    const draft = loadDraft(7, "opening")!;
    expect(draft.sent!.redacted).toBe(true);
    expect(draft.sent!.body).not.toContain("unitCost");
    expect(draft.sent!.body).toContain("1.000000000000000001");
    expect(draft.intent.unresolved).toBe(true);
    expect(bodyHasPrice(draft.sent!.body)).toBe(false);
  });

  it("không đổi gì khi không có giá; chạy lần hai không đổi; không đụng nháp của tài khoản khác", () => {
    saveDraft(7, "opening", data("", ""), newIntent());
    saveDraft(8, "opening", data("9"), newIntent());
    expect(stripPrices(7)).toEqual([]);
    expect(stripPrices(8)).toEqual(["opening"]);
    expect(stripPrices(8)).toEqual([]);
    expect(loadDraft<ReturnType<typeof data>>(7, "opening")!.data.lines[0]!.unitCost).toBe("");
  });
});
