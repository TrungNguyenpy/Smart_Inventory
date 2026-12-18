import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadDraft, saveDraft } from "@/lib/draft-store";
import { ApiError } from "@/lib/problem";
import { StaleSessionError } from "@/lib/session-events";
import { useDraft } from "@/lib/use-draft";
import { withoutKey } from "@/lib/stock-write";
import { newIntent } from "@/lib/write-intent";

const lost = new ApiError(0, "NETWORK_ERROR", "mất");
const rejected = (code: string, status = 409) => new ApiError(status, code, "x");
const mount = (userId = 7, form = "receipt") => renderHook(() => useDraft(userId, form, { qty: "" }));
const bodyOf = (requestId: string) => `{"requestId":"${requestId}","qty":123456789012.123456}`;
type Post = (body: string) => Promise<string>;
const fail = (error: Error) => vi.fn<Post>(async () => Promise.reject(error));

async function submit(hook: ReturnType<typeof mount>, post: (body: string) => Promise<string>, qty = "1") {
  await act(async () => void (await hook.result.current.submit({ qty }, bodyOf, post).catch(() => {})));
}

describe("useDraft: lần gửi chưa rõ kết quả", () => {
  beforeEach(() => sessionStorage.clear());

  it("lưu thân request trước khi gửi; mở lại trang vẫn chưa rõ và gửi lại đúng từng byte", async () => {
    const first = mount();
    const post = vi.fn(async (body: string): Promise<string> => {
      expect(loadDraft(7, "receipt")?.sent?.body).toBe(body);
      expect(loadDraft(7, "receipt")?.intent.unresolved).toBe(true);
      throw lost;
    });
    await submit(first, post);
    first.unmount();

    const again = mount();
    expect(again.result.current.unresolved).toBe(true);
    const resent = vi.fn<Post>(async () => "ok");
    await act(async () => void (await again.result.current.resend(resent)));
    expect(resent.mock.calls[0]![0]).toBe(post.mock.calls[0]![0]);
    expect(loadDraft(7, "receipt")).toBeNull();
  });

  it("đóng giữa chừng (phiên bị bỏ) vẫn giữ trạng thái chưa rõ", async () => {
    const hook = mount();
    await submit(hook, fail(new StaleSessionError()));
    expect(hook.result.current.unresolved).toBe(true);
    expect(hook.result.current.sent?.body).toContain(hook.result.current.requestId);
  });

  it("gửi lại bị từ chối (hết phiên, hết quyền) không biến thành đã rõ", async () => {
    const hook = mount();
    await submit(hook, fail(lost));
    for (const error of [rejected("UNAUTHENTICATED", 401), rejected("PERMISSION_DENIED", 403)]) {
      await act(async () => void (await hook.result.current.resend(fail(error)).catch(() => {})));
      expect(hook.result.current.unresolved).toBe(true);
    }
  });

  it("bị từ chối rõ ràng thì không giữ thân request", async () => {
    const hook = mount();
    await submit(hook, fail(rejected("LOT_CONFLICT")));
    expect(hook.result.current.unresolved).toBe(false);
    expect(loadDraft(7, "receipt")?.sent).toBeUndefined();
  });

  it("xác nhận số lượng lớn: cùng requestId, lưu thân mới trước khi gửi, mất phản hồi thì gửi lại thân mới", async () => {
    const hook = mount();
    await submit(hook, fail(rejected("CONFIRMATION_REQUIRED")));
    const id = hook.result.current.requestId;
    const amended = vi.fn(async (body: string): Promise<string> => {
      expect(loadDraft(7, "receipt")?.sent?.body).toBe(body);
      throw lost;
    });
    await act(async () => void (await hook.result.current.resend(amended, (body) => `${body.slice(0, -1)},"confirmLargeQuantity":true}`).catch(() => {})));
    const next = vi.fn<Post>(async () => "ok");
    await act(async () => void (await hook.result.current.resend(next)));
    expect(next.mock.calls[0]![0]).toBe(amended.mock.calls[0]![0]);
    expect(next.mock.calls[0]![0]).toContain(`"requestId":"${id}"`);
    expect(next.mock.calls[0]![0]).toContain('"confirmLargeQuantity":true');
  });

  it("bấm đúp chỉ gửi một; gửi lại cũng vậy", async () => {
    const hook = mount();
    const post = vi.fn<Post>(async () => new Promise<string>((...[, reject]) => setTimeout(() => reject(lost), 5)));
    await act(async () => {
      await Promise.allSettled([hook.result.current.submit({ qty: "1" }, bodyOf, post), hook.result.current.submit({ qty: "1" }, bodyOf, post)]);
    });
    await act(async () => {
      await Promise.allSettled([hook.result.current.resend(post), hook.result.current.resend(post)]);
    });
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("không khôi phục sang tài khoản hoặc loại chứng từ khác", async () => {
    await submit(mount(), fail(lost));
    expect(mount(8).result.current.unresolved).toBe(false);
    expect(mount(7, "issue").result.current.unresolved).toBe(false);
    sessionStorage.setItem("si:draft:7:issue", sessionStorage.getItem("si:draft:7:receipt")!);
    expect(loadDraft(7, "issue")).toBeNull();
  });

  it("không lưu bí mật, kể cả nằm trong thân request", () => {
    for (const key of ["password", "accessToken", "Authorization"]) {
      expect(() => saveDraft(7, "receipt", {}, newIntent(), { body: `{"${key}":"x"}`, at: "" })).toThrow();
    }
    expect(saveDraft(7, "receipt", {}, newIntent(), { body: '{"note":"đổi \\"password\\": sau"}', at: "" })).toBe(true);
  });

  it("gỡ giá: giữ requestId, chặn gửi lại, nội dung còn lại nguyên văn", async () => {
    const hook = mount();
    await submit(hook, fail(lost));
    const id = hook.result.current.requestId;
    const body = '{"requestId":"a","lines":[{"enteredQty":123456789012.123456,"unitCost":31.5}]}';
    expect(withoutKey(body, "unitCost")).toBe('{"requestId":"a","lines":[{"enteredQty":123456789012.123456}]}');
    act(() => hook.result.current.redact(withoutKey(body, "unitCost")));
    expect(hook.result.current.sent).toMatchObject({ redacted: true });
    expect(hook.result.current.requestId).toBe(id);
    expect(hook.result.current.unresolved).toBe(true);
    const post = vi.fn<Post>(async () => "ok");
    await act(async () => void expect(await hook.result.current.resend(post)).toEqual({ status: "blocked" }));
    expect(post).not.toHaveBeenCalled();
    expect(loadDraft(7, "receipt")?.sent?.redacted).toBe(true);
  });
});
