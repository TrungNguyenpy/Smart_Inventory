import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listDraftForms } from "@/lib/draft-store";
import { ApiError } from "@/lib/problem";
import { useDraft } from "@/lib/use-draft";

const timeout = new ApiError(504, "BACKEND_TIMEOUT", "quá lâu");
const mount = () => renderHook(() => useDraft(7, "receipt", { qty: "" }));

describe("useDraft", () => {
  beforeEach(() => sessionStorage.clear());

  it("lưu nháp và giữ requestId khi mở lại trang", async () => {
    const first = mount();
    act(() => first.result.current.setData({ qty: "2" }));
    await act(async () => {
      await expect(first.result.current.send({ qty: "2" }, () => Promise.reject(timeout))).rejects.toBe(timeout);
    });
    const id = first.result.current.requestId;
    first.unmount();

    const again = mount();
    expect(again.result.current.data).toEqual({ qty: "2" });
    expect(again.result.current.requestId).toBe(id);
  });

  it("chặn nội dung đã đổi khi chưa rõ kết quả, cho gửi sau khi người dùng xác nhận", async () => {
    const hook = mount();
    await act(async () => {
      await hook.result.current.send({ qty: "2" }, () => Promise.reject(timeout)).catch(() => {});
    });
    const id = hook.result.current.requestId;
    const request = vi.fn(async (requestId: string) => requestId);

    await act(async () => expect(await hook.result.current.send({ qty: "3" }, request)).toEqual({ status: "blocked" }));
    expect(hook.result.current.blocked).toBe(true);
    expect(request).not.toHaveBeenCalled();

    act(() => hook.result.current.startNewRequest());
    await act(async () => {
      await hook.result.current.send({ qty: "3" }, request);
    });
    expect(request.mock.calls[0]![0]).not.toBe(id);
  });

  it("thành công thì xóa nháp; bấm hai lần chỉ gửi một", async () => {
    const hook = mount();
    act(() => hook.result.current.setData({ qty: "2" }));
    const request = vi.fn(() => new Promise<string>((resolve) => setTimeout(() => resolve("ok"), 5)));
    await act(async () => {
      const results = await Promise.all([hook.result.current.send({ qty: "2" }, request), hook.result.current.send({ qty: "2" }, request)]);
      expect(results.map((result) => result.status)).toEqual(["sent", "busy"]);
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(listDraftForms(7)).toEqual([]);
    expect(hook.result.current.data).toEqual({ qty: "" });
  });
});
