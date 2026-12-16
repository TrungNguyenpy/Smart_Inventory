import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchSupplierOptions } from "@/lib/catalog";
import { canonicalDecimal, decimalToInput, parseDecimal, parseRequiredInteger } from "@/lib/form/text";
import { ApiError } from "@/lib/problem";
import { onSessionSignal } from "@/lib/session-events";
import {
  exactFromParsed,
  exactFromText,
  fetchSkuExact,
  listQuantity,
  literalIsExact,
  normalizeSkuCode,
  samePayload,
  scanRawNumbers,
  showNumber,
  SKU_CODE_PATTERN,
  toSkuPayload,
  type SkuDetail,
} from "@/lib/skus";

const base = {
  id: 5,
  code: "SUA-01",
  name: "Sữa",
  category: "Sữa",
  baseUnit: "ml",
  trackExpiry: true,
  supplierId: 3,
  leadTimeDays: 2,
  reviewDays: 7,
  safetyDays: 2,
  expiryWarnDays: 7,
  shelfLifeDays: 10,
  active: true,
  createdAt: "2026-12-01T00:00:00+07:00",
  units: [{ id: 1, code: "ml", factor: 1 }],
};

/** Văn bản JSON gốc như Backend trả: số được ghép nguyên văn, không qua `JSON.stringify` của số. */
function text(numbers: { minStock?: string; manualDailyUsage?: string | null; orderPackQty?: string | null; moqQty?: string | null }): string {
  const fields = { minStock: "1000", manualDailyUsage: "12.500", orderPackQty: "null", moqQty: "null", ...Object.fromEntries(Object.entries(numbers).map(([key, value]) => [key, value ?? "null"])) };
  return JSON.stringify(base).replace(/\}$/, `,"minStock":${fields.minStock},"manualDailyUsage":${fields.manualDailyUsage},"orderPackQty":${fields.orderPackQty},"moqQty":${fields.moqQty}}`);
}

describe("đọc số từ văn bản JSON gốc (B5)", () => {
  it("lấy nguyên văn từng số, kể cả 12.500, số lớn và null", () => {
    expect(scanRawNumbers(text({ minStock: "9007199254740993", orderPackQty: "12000" }))).toEqual({
      minStock: "9007199254740993",
      manualDailyUsage: "12.500",
      orderPackQty: "12000",
      moqQty: null,
    });
  });

  it("chữ giống tên trường nằm trong giá trị chuỗi không bị nhận nhầm", () => {
    const tricky = JSON.stringify({ name: 'x","minStock":5,"y":"', minStock: 1000 });
    expect(scanRawNumbers(tricky).minStock).toBe("1000");
    expect(scanRawNumbers("{}")).toEqual({ minStock: null, manualDailyUsage: null, orderPackQty: null, moqQty: null });
  });

  it("số nguyên: an toàn thì đúng, vượt Number.MAX_SAFE_INTEGER thì không bảo đảm", () => {
    expect(literalIsExact("minStock", "0")).toBe(true);
    expect(literalIsExact("minStock", String(Number.MAX_SAFE_INTEGER))).toBe(true);
    // 2^53 tự biểu diễn đúng nhưng 2^53 + 1 làm tròn về nó, nên cả hai đều bị chặn.
    expect(literalIsExact("minStock", "9007199254740992")).toBe(false);
    expect(literalIsExact("minStock", "9007199254740993")).toBe(false);
    expect(literalIsExact("moqQty", "9223372036854775807")).toBe(false);
  });

  it("thập phân: giữ đúng thì được, mất phần lẻ sau khi parse thì không", () => {
    expect(literalIsExact("manualDailyUsage", "12.500")).toBe(true);
    expect(literalIsExact("manualDailyUsage", "0.001")).toBe(true);
    expect(literalIsExact("manualDailyUsage", "999999999999.999")).toBe(true);
    expect(literalIsExact("manualDailyUsage", "123456789012345.123")).toBe(false);
    expect(literalIsExact("manualDailyUsage", "9007199254740993.5")).toBe(false);
  });

  it("dạng không kiểm được (mũ, chuỗi, âm) bị coi là không chính xác", () => {
    expect(literalIsExact("minStock", "1e3")).toBe(false);
    expect(literalIsExact("manualDailyUsage", '"12.5"')).toBe(false);
    expect(literalIsExact("minStock", "-5")).toBe(false);
  });

  it("exactFromText liệt kê đúng trường bị mất chính xác", () => {
    const exact = exactFromText(text({ minStock: "9007199254740993", manualDailyUsage: "123456789012345.123", orderPackQty: "5" }));
    expect(exact.inexact).toEqual(["minStock", "manualDailyUsage"]);
    expect(exact.raw.minStock).toBe("9007199254740993");
    // Đối tượng đã parse đã bị làm tròn: không được dùng để hiển thị hay gửi lại.
    expect(String(exact.sku.minStock)).not.toBe("9007199254740993");
    expect(exactFromText(text({})).inexact).toEqual([]);
  });

  it("showNumber hiển thị theo văn bản gốc, không theo số đã làm tròn", () => {
    const exact = exactFromText(text({ minStock: "9007199254740993", manualDailyUsage: "12.500" }));
    expect(showNumber(exact, "minStock", "ml")).toBe("9.007.199.254.740.993 ml");
    expect(showNumber(exact, "manualDailyUsage", "ml")).toBe("12,5 ml/ngày");
    expect(showNumber(exact, "moqQty", "ml")).toBe("—");
  });

  it("bản ghi vừa ghi (đã parse) được kiểm lại bằng chính chuỗi của nó", () => {
    const sku = { ...base, minStock: 1000, manualDailyUsage: 12.5, orderPackQty: null, moqQty: null } as unknown as SkuDetail;
    expect(exactFromParsed(sku).inexact).toEqual([]);
    expect(exactFromParsed({ ...sku, minStock: 2 ** 60 }).inexact).toEqual(["minStock"]);
  });

  it("dòng danh sách có số vượt phạm vi hiện 'Quá lớn' thay vì số sai", () => {
    expect(listQuantity(1500, "g")).toBe("1.500 g");
    expect(listQuantity(2 ** 60, "g")).toBe("Quá lớn");
  });
});

describe("fetchSkuExact", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("trả số nguyên văn và đánh dấu trường không chính xác", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(text({ minStock: "9007199254740993" }), { headers: { "Content-Type": "application/json" } })));
    const exact = await fetchSkuExact(5);
    expect(exact.raw.minStock).toBe("9007199254740993");
    expect(exact.inexact).toEqual(["minStock"]);
    expect(vi.mocked(fetch).mock.calls[0]![0]).toBe("/api/skus/5");
  });

  it("401 phát tín hiệu hết phiên như apiFetch", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ code: "UNAUTHENTICATED", detail: "Hết phiên" }, { status: 401, headers: { "Content-Type": "application/problem+json" } })));
    const seen: string[] = [];
    const off = onSessionSignal((signal) => seen.push(signal));
    await expect(fetchSkuExact(5)).rejects.toMatchObject({ status: 401, code: "UNAUTHENTICATED" });
    off();
    expect(seen).toEqual(["unauthenticated"]);
  });

  it("mất mạng là NETWORK_ERROR (chưa gửi gì nên không phải 'chưa rõ kết quả')", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    const error = await fetchSkuExact(5).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, code: "NETWORK_ERROR" });
  });
});

describe("PUT gồm đủ 12 trường", () => {
  it("toSkuPayload chỉ có 12 trường sửa được, không có code, baseUnit, trackExpiry", () => {
    const payload = toSkuPayload({ ...base, minStock: 1, manualDailyUsage: null, orderPackQty: null, moqQty: null } as unknown as SkuDetail);
    expect(Object.keys(payload).sort()).toEqual(
      ["category", "expiryWarnDays", "leadTimeDays", "manualDailyUsage", "minStock", "moqQty", "name", "orderPackQty", "reviewDays", "safetyDays", "shelfLifeDays", "supplierId"].sort(),
    );
    expect(samePayload(payload, { ...payload })).toBe(true);
    expect(samePayload(payload, { ...payload, supplierId: null })).toBe(false);
  });

  it("mã SKU: chuẩn hóa chữ hoa và biên 2/40/41 ký tự", () => {
    expect(normalizeSkuCode("  sua-01 ")).toBe("SUA-01");
    expect(SKU_CODE_PATTERN.test("A")).toBe(false);
    expect(SKU_CODE_PATTERN.test("AB")).toBe(true);
    expect(SKU_CODE_PATTERN.test("A".repeat(40))).toBe(true);
    expect(SKU_CODE_PATTERN.test("A".repeat(41))).toBe(false);
    expect(SKU_CODE_PATTERN.test("-AB")).toBe(false);
    expect(SKU_CODE_PATTERN.test("A B")).toBe(false);
  });
});

describe("nhập số (docs/43 mục 13)", () => {
  it("số nguyên bắt buộc: rỗng là lỗi, 15 chữ số được, 16 chữ số bị từ chối", () => {
    expect(parseRequiredInteger("")).toMatchObject({ ok: false });
    expect(parseRequiredInteger("0007", { min: 1 })).toEqual({ ok: true, value: 7 });
    expect(parseRequiredInteger("0", { min: 1 })).toMatchObject({ ok: false });
    expect(parseRequiredInteger("999999999999999", { max: 999_999_999_999_999 })).toEqual({ ok: true, value: 999_999_999_999_999 });
    expect(parseRequiredInteger("1000000000000000", { max: 999_999_999_999_999 })).toMatchObject({ ok: false });
  });

  it("thập phân: dấu phẩy, tối đa 3 chữ số thập phân và 15 chữ số", () => {
    expect(parseDecimal("")).toEqual({ ok: true, value: null });
    expect(parseDecimal("12,5")).toEqual({ ok: true, value: 12.5 });
    expect(parseDecimal("0,001")).toEqual({ ok: true, value: 0.001 });
    expect(parseDecimal("007,50")).toEqual({ ok: true, value: 7.5 });
    expect(parseDecimal("12,5000")).toMatchObject({ ok: false });
    expect(parseDecimal("1234567890123,45")).toMatchObject({ ok: true });
    expect(parseDecimal("12345678901234,56")).toMatchObject({ ok: false });
  });

  it("dấu chấm bị từ chối kèm gợi ý; ký tự khác chữ số bị từ chối", () => {
    expect(parseDecimal("1.000")).toMatchObject({ ok: false, message: expect.stringContaining("dấu phẩy") });
    for (const bad of ["-1", "+1", "1e3", "1 000", "abc", ",5"]) expect(parseDecimal(bad)).toMatchObject({ ok: false });
  });

  it("chuẩn hóa thập phân theo giá trị và đưa về dạng nhập vi-VN", () => {
    expect(canonicalDecimal("012.500")).toBe("12.5");
    expect(canonicalDecimal("7.000")).toBe("7");
    expect(decimalToInput("12.500")).toBe("12,5");
    expect(decimalToInput(null)).toBe("");
  });
});

describe("bảng tra nhà cung cấp", () => {
  afterEach(() => vi.unstubAllGlobals());
  const page = (n: number, totalPages: number) =>
    Response.json({ items: [{ id: n + 1, name: `NCC ${n}`, leadTimeDays: null, active: true }], page: n, size: 100, totalItems: totalPages, totalPages });

  it("gom nhiều trang cho đến trang cuối", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => page(Number(new URL(url, "http://x").searchParams.get("page")), 3)));
    const result = await fetchSupplierOptions();
    expect(result.items).toHaveLength(3);
    expect(result.complete).toBe(true);
  });

  it("vượt 20 trang thì dừng và báo chưa đầy đủ", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => page(Number(new URL(url, "http://x").searchParams.get("page")), 50)));
    const result = await fetchSupplierOptions();
    expect(result.items).toHaveLength(20);
    expect(result.complete).toBe(false);
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(20);
  });
});
