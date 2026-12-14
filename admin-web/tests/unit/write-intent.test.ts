import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearDrafts, listDraftForms, loadDraft, saveDraft } from "@/lib/draft-store";
import { ApiError } from "@/lib/problem";
import { uuid } from "@/lib/uuid";
import { canonicalPayload, newIntent, prepareSend, settleFailure, type Prepared, type WriteIntent } from "@/lib/write-intent";

const error = (status: number, code: string) => new ApiError(status, code, code);

function sent(intent: WriteIntent, payload: unknown) {
  const prepared = prepareSend(intent, payload);
  if (prepared.blocked) throw new Error("bị chặn");
  return prepared as Extract<Prepared, { blocked: false }>;
}

describe("requestId", () => {
  const first = { lines: [{ skuId: 1, enteredQty: "2" }], note: "a" };
  const edited = { lines: [{ skuId: 1, enteredQty: "3" }], note: "a" };

  it("thứ tự khóa và confirmLargeQuantity không làm đổi nội dung", () => {
    expect(canonicalPayload({ note: "a", lines: first.lines, confirmLargeQuantity: true, requestId: "x" })).toBe(canonicalPayload(first));
  });

  it("gửi lại cùng nội dung giữ requestId, kể cả sau CONFIRMATION_REQUIRED", () => {
    const attempt = sent(newIntent(), first);
    const rejected = settleFailure(attempt, error(409, "CONFIRMATION_REQUIRED"));
    expect(sent(rejected, { ...first, confirmLargeQuantity: true }).intent.requestId).toBe(attempt.intent.requestId);
  });

  it("đổi nội dung sau khi bị từ chối thì sinh requestId mới", () => {
    const attempt = sent(newIntent(), first);
    const rejected = settleFailure(attempt, error(422, "VALIDATION_FAILED"));
    expect(sent(rejected, edited).intent.requestId).not.toBe(attempt.intent.requestId);
  });

  it.each([
    error(0, "NETWORK_ERROR"),
    error(504, "BACKEND_TIMEOUT"),
    error(503, "RETRY_LATER"),
    error(500, "INTERNAL_ERROR"),
    error(409, "IDEMPOTENCY_CONFLICT"),
    new Error("khác"),
  ])("chưa rõ kết quả (%s) thì chặn gửi nội dung đã đổi", (failure) => {
    const attempt = sent(newIntent(), first);
    const unknown = settleFailure(attempt, failure);
    expect(prepareSend(unknown, edited).blocked).toBe(true);
    expect(sent(unknown, first).intent.requestId).toBe(attempt.intent.requestId);
  });

  it("lần gửi lại bị từ chối không xóa trạng thái chưa rõ trước đó", () => {
    const unknown = settleFailure(sent(newIntent(), first), error(0, "NETWORK_ERROR"));
    const again = settleFailure(sent(unknown, first), error(401, "UNAUTHENTICATED"));
    expect(prepareSend(again, edited).blocked).toBe(true);
  });

  it("trang đóng khi đang gửi được coi là chưa rõ", () => {
    expect(prepareSend(sent(newIntent(), first).intent, edited).blocked).toBe(true);
  });

  it("uuid vẫn đúng dạng khi không có randomUUID (HTTP qua LAN)", () => {
    const real = crypto;
    vi.stubGlobal("crypto", { getRandomValues: real.getRandomValues.bind(real) });
    expect(uuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    vi.unstubAllGlobals();
  });
});

describe("bản nháp", () => {
  beforeEach(() => sessionStorage.clear());

  it("chỉ khôi phục cho đúng tài khoản tạo", () => {
    saveDraft(7, "receipt", { note: "của owner" }, newIntent());
    expect(loadDraft(7, "receipt")?.data).toEqual({ note: "của owner" });
    expect(loadDraft(9, "receipt")).toBeNull();
    clearDrafts(9);
    expect(listDraftForms(7)).toEqual(["receipt"]);
  });

  it.each(["password", "accessToken", "newPassword"])("từ chối lưu trường %s", (key) => {
    expect(() => saveDraft(7, "x", { [key]: "abc" }, newIntent())).toThrow();
    expect(sessionStorage.length).toBe(0);
  });

  it("dữ liệu hỏng thì bỏ qua", () => {
    sessionStorage.setItem("si:draft:7:receipt", "{hỏng");
    expect(loadDraft(7, "receipt")).toBeNull();
  });
});
