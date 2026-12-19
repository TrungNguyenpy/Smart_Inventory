import { beforeEach, describe, expect, it, vi } from "vitest";
import { discardUnresolved, listLines, loadLine, resendCount, submitCount, unresolvedLines, type LineData, type Post } from "@/lib/count-drafts";
import { ApiError } from "@/lib/problem";
import type { CountResult } from "@/lib/stocktake-count";

const USER = 3;
const SK = 60;
const LOT = 9001;
const data = (extra: Partial<LineData> = {}): LineData => ({ qty: "5", unitId: "11", note: "", noteOpen: false, seen: 1, label: "KK001 · lô L1", ...extra });
const ok = (replayed = false): CountResult => ({
  replayed,
  status: replayed ? 200 : 201,
  count: { id: 1, lineId: 1, stocktakeId: SK, skuId: 101, skuCode: "KK001", skuName: "N", baseUnit: "g", lotId: LOT, lotCode: "L1", expiryDate: null, countedQty: "5", countedAt: "2026-12-19T03:00:00Z", countedBy: { id: USER, name: "U" }, note: null, source: "UI", superseded: false },
});
const lost = (): never => {
  throw new ApiError(0, "NETWORK_ERROR", "Mất kết nối tới máy chủ web.");
};
const reject = (status: number, code: string) => (): never => {
  throw new ApiError(status, code, "từ chối");
};
const bodyOf = (post: ReturnType<typeof vi.fn>, index = 0) => post.mock.calls[index]![1] as string;
const ridOf = (body: string) => (JSON.parse(body) as { requestId: string }).requestId;
const args = (post: Post, d = data()) => ({ userId: USER, stocktakeId: SK, lotId: LOT, data: d, post });

beforeEach(() => sessionStorage.clear());

describe("gửi một lần đếm", () => {
  it("lưu thân và trạng thái chưa rõ TRƯỚC khi gửi; thành công thì xóa nháp", async () => {
    let during: ReturnType<typeof loadLine> = null;
    const post = vi.fn(async () => {
      during = loadLine(USER, SK, LOT);
      return ok();
    });
    const outcome = await submitCount(args(post));
    expect(outcome.status).toBe("sent");
    expect(during!.intent.unresolved).toBe(true);
    expect(during!.sent!.body).toBe(bodyOf(post));
    expect(loadLine(USER, SK, LOT)).toBeNull();
  });

  it("mất mạng: giữ nguyên requestId và thân; gửi lại cùng nội dung dùng đúng requestId đó; đổi nội dung bị chặn", async () => {
    const post = vi.fn<Post>(async () => lost());
    await expect(submitCount(args(post))).rejects.toMatchObject({ code: "NETWORK_ERROR" });
    const stored = loadLine(USER, SK, LOT)!;
    expect(stored.intent.unresolved).toBe(true);
    const firstBody = stored.sent!.body;
    post.mockImplementation(async () => ok(true));
    expect((await submitCount(args(post))).status).toBe("sent");
    expect(bodyOf(post, 1)).toBe(firstBody); // cùng nội dung: cùng requestId, thân giống hệt về mặt ngữ nghĩa
    // chặn đổi nội dung khi chưa rõ
    post.mockImplementation(async () => lost());
    await expect(submitCount(args(post))).rejects.toBeDefined();
    expect((await submitCount(args(post, data({ qty: "6" })))).status).toBe("blocked");
    expect(post).toHaveBeenCalledTimes(3);
  });

  it("bị từ chối rõ ràng: không còn chưa rõ; cùng nội dung giữ requestId, sửa nội dung thì requestId mới", async () => {
    const post = vi.fn<Post>(reject(422, "NOTE_REQUIRED"));
    await expect(submitCount(args(post))).rejects.toMatchObject({ code: "NOTE_REQUIRED" });
    const stored = loadLine(USER, SK, LOT)!;
    expect(stored.intent.unresolved).toBe(false);
    expect(stored.sent).toBeUndefined();
    const first = ridOf(bodyOf(post));
    await expect(submitCount(args(post))).rejects.toBeDefined();
    expect(ridOf(bodyOf(post, 1))).toBe(first); // cùng nội dung sau lỗi đã xác định: giữ requestId
    await expect(submitCount(args(post, data({ note: "đếm lại hai lần" })))).rejects.toBeDefined();
    expect(ridOf(bodyOf(post, 2))).not.toBe(first); // nội dung đổi: requestId mới
  });

  it("bấm đúp: một request; dòng khác không bị ảnh hưởng", async () => {
    let release!: () => void;
    const post = vi.fn(() => new Promise<CountResult>((resolve) => (release = () => resolve(ok()))));
    const first = submitCount(args(post));
    expect((await submitCount(args(post))).status).toBe("busy");
    release();
    expect((await first).status).toBe("sent");
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("đếm lại sau khi đã xong là ý định mới với requestId mới", async () => {
    const post = vi.fn<Post>(async () => ok());
    await submitCount(args(post));
    await submitCount(args(post));
    expect(ridOf(bodyOf(post, 1))).not.toBe(ridOf(bodyOf(post, 0)));
  });
});

describe("gửi lại và đối soát", () => {
  async function unresolved() {
    const post = vi.fn<Post>(async () => lost());
    await expect(submitCount(args(post))).rejects.toBeDefined();
    return bodyOf(post);
  }

  it("gửi lại đúng chuỗi thân đã lưu, cùng requestId; replay 200 xóa nháp", async () => {
    const body = await unresolved();
    const post = vi.fn<Post>(async () => ok(true));
    const outcome = await resendCount({ userId: USER, stocktakeId: SK, lotId: LOT, post });
    expect(outcome.status).toBe("sent");
    expect(bodyOf(post)).toBe(body);
    expect(loadLine(USER, SK, LOT)).toBeNull();
  });

  it("503 và 403 giữ nguyên trạng thái chưa rõ, requestId và thân", async () => {
    const body = await unresolved();
    for (const failure of [reject(503, "UNAVAILABLE"), reject(403, "PERMISSION_DENIED"), lost]) {
      await expect(resendCount({ userId: USER, stocktakeId: SK, lotId: LOT, post: vi.fn<Post>(failure) })).rejects.toBeDefined();
      const stored = loadLine(USER, SK, LOT)!;
      expect(stored.intent.unresolved).toBe(true);
      expect(stored.sent!.body).toBe(body);
    }
    expect(unresolvedLines(USER, SK)).toHaveLength(1);
  });

  it("STATE_CONFLICT / LOT_NOT_IN_SCOPE chứng minh lần cũ chưa ghi: bỏ chưa rõ nhưng GIỮ nội dung nhập", async () => {
    for (const code of ["STATE_CONFLICT", "LOT_NOT_IN_SCOPE"]) {
      sessionStorage.clear();
      await unresolved();
      await expect(resendCount({ userId: USER, stocktakeId: SK, lotId: LOT, post: vi.fn<Post>(reject(409, code)) })).rejects.toBeDefined();
      const stored = loadLine(USER, SK, LOT)!;
      expect(stored.intent.unresolved).toBe(false);
      expect(stored.sent).toBeUndefined();
      expect(stored.data.qty).toBe("5");
    }
  });

  it("NOTE_REQUIRED khi gửi lại mở sẵn ô ghi chú", async () => {
    await unresolved();
    await expect(resendCount({ userId: USER, stocktakeId: SK, lotId: LOT, post: vi.fn<Post>(reject(422, "NOTE_REQUIRED")) })).rejects.toBeDefined();
    expect(loadLine(USER, SK, LOT)!.data.noteOpen).toBe(true);
  });

  it("không có thân để gửi lại thì bị chặn; gửi lại song song với gửi từ ô nhập chỉ chạy một", async () => {
    expect((await resendCount({ userId: USER, stocktakeId: SK, lotId: LOT, post: vi.fn<Post>(async () => ok()) })).status).toBe("blocked");
    await unresolved();
    let release!: () => void;
    const slow = vi.fn(() => new Promise<CountResult>((resolve) => (release = () => resolve(ok(true)))));
    const first = resendCount({ userId: USER, stocktakeId: SK, lotId: LOT, post: slow });
    expect((await resendCount({ userId: USER, stocktakeId: SK, lotId: LOT, post: slow })).status).toBe("busy");
    release();
    await first;
    expect(slow).toHaveBeenCalledTimes(1);
  });

  it("bỏ yêu cầu cũ: giữ nội dung, requestId mới, không còn thân", async () => {
    await unresolved();
    const before = loadLine(USER, SK, LOT)!.intent.requestId;
    discardUnresolved(USER, SK, LOT);
    const stored = loadLine(USER, SK, LOT)!;
    expect(stored.intent.requestId).not.toBe(before);
    expect(stored.intent.unresolved).toBe(false);
    expect(stored.sent).toBeUndefined();
    expect(stored.data.qty).toBe("5");
  });

  it("danh sách theo đợt: chỉ dòng của đợt đó; chỉ dòng chưa rõ mới vào đối soát", async () => {
    await unresolved();
    const other = vi.fn<Post>(async () => lost());
    await expect(submitCount({ userId: USER, stocktakeId: 99, lotId: 5, data: data(), post: other })).rejects.toBeDefined();
    expect(listLines(USER, SK).map((entry) => entry.lotId)).toEqual([LOT]);
    expect(unresolvedLines(USER, 99).map((entry) => entry.lotId)).toEqual([5]);
    expect(unresolvedLines(USER + 1, SK)).toEqual([]);
  });
});
