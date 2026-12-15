import { beforeEach, describe, expect, it } from "vitest";
import { samePayload } from "@/lib/catalog";
import { classifyFailure, splitErrors } from "@/lib/form/failure";
import { canManageCatalog } from "@/lib/form/roles";
import { parseOptionalInteger } from "@/lib/form/text";
import { ApiError } from "@/lib/problem";
import { StaleSessionError } from "@/lib/session-events";
import { listDraftForms, loadDraft } from "@/lib/draft-store";
import { renderHook } from "@testing-library/react";
import { useFormDraft } from "@/lib/use-form-draft";

describe("parseOptionalInteger", () => {
  it("rỗng là null", () => {
    expect(parseOptionalInteger("")).toEqual({ ok: true, value: null });
    expect(parseOptionalInteger("   ")).toEqual({ ok: true, value: null });
  });

  it("nhận chữ số, bỏ số 0 đầu", () => {
    expect(parseOptionalInteger("0")).toEqual({ ok: true, value: 0 });
    expect(parseOptionalInteger(" 007 ")).toEqual({ ok: true, value: 7 });
    expect(parseOptionalInteger("2147483647")).toEqual({ ok: true, value: 2_147_483_647 });
  });

  it.each(["1.5", "1,5", "1e3", "-1", "+1", "1 2", "abc", "١٢"])("từ chối %s", (text) => {
    expect(parseOptionalInteger(text).ok).toBe(false);
  });

  it("từ chối số vượt int 32 bit và số quá dài", () => {
    expect(parseOptionalInteger("2147483648").ok).toBe(false);
    expect(parseOptionalInteger("99999999999999999999").ok).toBe(false);
  });

  it("áp dụng giới hạn dưới tùy chọn", () => {
    expect(parseOptionalInteger("0", { min: 1 }).ok).toBe(false);
    expect(parseOptionalInteger("1", { min: 1 }).ok).toBe(true);
  });
});

describe("classifyFailure", () => {
  const error = (status: number, code = "X") => new ApiError(status, code, "d");

  it("phiên hết hạn hoặc đã đổi: im lặng, request chưa ghi gì", () => {
    expect(classifyFailure(error(401, "UNAUTHENTICATED"))).toBe("silent");
    expect(classifyFailure(error(409, "SESSION_CHANGED"))).toBe("silent");
    expect(classifyFailure(new StaleSessionError())).toBe("silent");
  });

  it("4xx khác là bị từ chối rõ ràng", () => {
    for (const status of [400, 403, 404, 409, 413, 415, 422, 429]) expect(classifyFailure(error(status))).toBe("rejected");
  });

  it("mất mạng, hết giờ và 5xx là chưa rõ kết quả", () => {
    for (const status of [0, 500, 502, 503, 504]) expect(classifyFailure(error(status))).toBe("unknown");
    expect(classifyFailure(new Error("lạ"))).toBe("unknown");
  });
});

describe("splitErrors", () => {
  const fields = ["name", "leadTimeDays"] as const;
  const taken = { code: "SUPPLIER_NAME_TAKEN", field: "name", message: "trùng" };

  it("mã trùng khóa vào ô khóa, không còn lỗi chung", () => {
    const result = splitErrors(new ApiError(409, "SUPPLIER_NAME_TAKEN", "d"), fields, taken);
    expect(result).toEqual({ byField: { name: "trùng" }, general: null });
  });

  it("lỗi 422 theo trường vào đúng ô", () => {
    const failure = new ApiError(422, "VALIDATION_FAILED", "d", null, [
      { field: "name", message: "a" },
      { field: "leadTimeDays", message: "b" },
    ]);
    expect(splitErrors(failure, fields, taken)).toEqual({ byField: { name: "a", leadTimeDays: "b" }, general: null });
  });

  it("trường lạ hoặc không có lỗi theo trường thì giữ làm lỗi chung", () => {
    const unknownField = new ApiError(422, "VALIDATION_FAILED", "d", null, [{ field: "khac", message: "x" }]);
    expect(splitErrors(unknownField, fields).general).toBe(unknownField);
    const plain = new ApiError(404, "NOT_FOUND", "d");
    expect(splitErrors(plain, fields).general).toBe(plain);
  });

  it("gộp nhiều lỗi cùng một trường", () => {
    const failure = new ApiError(422, "VALIDATION_FAILED", "d", null, [
      { field: "name", message: "a" },
      { field: "name", message: "b" },
    ]);
    expect(splitErrors(failure, fields).byField.name).toBe("a; b");
  });
});

describe("quyền danh mục và so sánh", () => {
  it("OWNER và MANAGER ghi, STAFF chỉ đọc", () => {
    expect(canManageCatalog("OWNER")).toBe(true);
    expect(canManageCatalog("MANAGER")).toBe(true);
    expect(canManageCatalog("STAFF")).toBe(false);
  });

  it("samePayload so cả tên lẫn thời gian giao, null khác 0", () => {
    expect(samePayload({ name: "A", leadTimeDays: null }, { name: "A", leadTimeDays: null })).toBe(true);
    expect(samePayload({ name: "A", leadTimeDays: null }, { name: "A", leadTimeDays: 0 })).toBe(false);
    expect(samePayload({ name: "A", leadTimeDays: 1 }, { name: "a", leadTimeDays: 1 })).toBe(false);
  });
});

describe("useFormDraft", () => {
  beforeEach(() => sessionStorage.clear());

  it("lưu theo tài khoản và biểu mẫu, đọc lại được, xóa được", () => {
    const { result } = renderHook(() => useFormDraft<{ name: string }>(7, "supplier-new"));
    result.current.save({ name: "A" });
    expect(loadDraft<{ name: string }>(7, "supplier-new")?.data).toEqual({ name: "A" });
    expect(loadDraft(8, "supplier-new")).toBeNull();
    expect(result.current.load()?.data).toEqual({ name: "A" });
    result.current.clear();
    expect(listDraftForms(7)).toEqual([]);
  });

  it("từ chối lưu bất kỳ khóa nào giống mật khẩu", () => {
    const { result } = renderHook(() => useFormDraft<Record<string, string>>(7, "user-new"));
    expect(() => result.current.save({ password: "x" })).toThrow();
    expect(() => result.current.save({ newPassword: "x" })).toThrow();
    expect(listDraftForms(7)).toEqual([]);
  });
});
