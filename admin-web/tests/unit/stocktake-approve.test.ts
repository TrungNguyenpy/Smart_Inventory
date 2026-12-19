import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadDraft } from "@/lib/draft-store";
import { ApiError } from "@/lib/problem";
import {
  approveForm,
  approvedForm,
  countUnresolvedApprovals,
  discardApprove,
  forgetResults,
  isReplayForm,
  loadApproved,
  loadApprove,
  parseApproveForm,
  recalledResult,
  replayApproval,
  resendApprove,
  submitApprove,
  unresolvedApprove,
  type Post,
} from "@/lib/stocktake-approve";
import type { ApprovalResult } from "@/lib/stocktake-review";

const USER = 7;
const ID = 60;
const result: ApprovalResult = {
  id: ID,
  status: "POSTED",
  approval: { postedAt: "2026-12-19T05:00:00Z", postedBy: { id: USER, name: "Quản lý" }, reason: "Kiểm kê cuối tháng", summary: { lines: 1, adjusted: 1, unchanged: 0, increasedLines: 0, decreasedLines: 1 }, bySku: [] },
  adjustments: [{ skuId: 1, skuCode: "TRA", skuName: "Trà", baseUnit: "g", lotId: 9, lotCode: "L9", expiryDate: null, systemQty: "10", countedQty: "7", delta: "-3", occurredAt: "2026-12-18T04:00:00Z", preQty: "12", driftQty: "2" }],
};
const ok: Post = async () => ({ result, status: 200 });
const reject = (status: number, code: string): Post => async () => {
  throw new ApiError(status, code, `Lỗi ${code}`);
};
const bodies = (post: ReturnType<typeof vi.fn>) => post.mock.calls.map((call) => String(call[1]));
const idOf = (body: string) => (JSON.parse(body) as { requestId: string }).requestId;

beforeEach(() => {
  sessionStorage.clear();
  forgetResults();
});

describe("tên nháp", () => {
  it("phân biệt nháp chưa rõ kết quả (approve:) với thông tin replay (approved:)", () => {
    expect(approveForm(5)).toBe("approve:5");
    expect(approvedForm(5)).toBe("approved:5");
    expect(parseApproveForm("approve:5")).toBe(5);
    expect(parseApproveForm("approved:5")).toBeNull();
    expect(parseApproveForm("approve:0")).toBeNull();
    expect(isReplayForm("approved:5")).toBe(true);
    expect(isReplayForm("approve:5")).toBe(false);
  });
});

describe("gửi duyệt thành công", () => {
  it("lưu nháp TRƯỚC khi gửi, rồi chỉ giữ requestId + lý do; không lưu phản hồi; chi tiết nằm trong bộ nhớ trang", async () => {
    let storedWhileSending: string | null = null;
    const post: Post = async () => {
      storedWhileSending = sessionStorage.getItem(`si:draft:${USER}:${approveForm(ID)}`);
      return { result, status: 200 };
    };
    const outcome = await submitApprove({ userId: USER, stocktakeId: ID, reason: "  Kiểm kê cuối tháng  ", post });
    expect(outcome.status).toBe("sent");
    expect(storedWhileSending).toContain('"unresolved":true');
    expect(storedWhileSending).toContain("Kiểm kê cuối tháng");
    expect(loadApprove(USER, ID)).toBeNull();
    const info = loadApproved(USER, ID);
    expect(info?.reason).toBe("Kiểm kê cuối tháng");
    expect(info?.requestId).toMatch(/^[0-9a-f-]{36}$/);
    const everything = Object.values(sessionStorage).join("\n");
    expect(everything).not.toMatch(/adjustments|preQty|driftQty|"delta"|systemQty/);
    expect(recalledResult(USER, ID)?.adjustments).toHaveLength(1);
    expect(recalledResult(USER + 1, ID)).toBeNull();
  });

  it("thông tin replay không phải lần duyệt chưa rõ kết quả (không kích hoạt cảnh báo đăng xuất)", async () => {
    await submitApprove({ userId: USER, stocktakeId: ID, reason: "Kiểm kê cuối tháng", post: ok });
    expect(loadDraft(USER, approvedForm(ID))?.intent.unresolved).toBe(false);
    expect(unresolvedApprove(USER, ID)).toBeNull();
    expect(countUnresolvedApprovals(USER)).toBe(0);
  });

  it("tài khoản khác không đọc được thông tin replay của tài khoản này", async () => {
    await submitApprove({ userId: USER, stocktakeId: ID, reason: "Kiểm kê cuối tháng", post: ok });
    expect(loadApproved(USER + 1, ID)).toBeNull();
  });
});

describe("lần gửi chưa rõ kết quả", () => {
  const down: Post = async () => {
    throw new ApiError(0, "NETWORK_ERROR", "Mất kết nối");
  };

  it("giữ nguyên người gửi, requestId và đúng chuỗi thân khi gửi lại; thành công mới được coi là xong", async () => {
    await expect(submitApprove({ userId: USER, stocktakeId: ID, reason: "Kiểm kê cuối tháng", post: down })).rejects.toBeDefined();
    const first = unresolvedApprove(USER, ID)!;
    expect(first.intent.unresolved).toBe(true);
    const post = vi.fn(ok);
    const outcome = await resendApprove({ userId: USER, stocktakeId: ID, post });
    expect(outcome.status).toBe("sent");
    expect(bodies(post)).toEqual([first.sent!.body]);
    expect(post.mock.calls[0]![2]).toBe(USER);
    expect(unresolvedApprove(USER, ID)).toBeNull();
    expect(loadApproved(USER, ID)?.requestId).toBe(first.intent.requestId);
  });

  it("đổi lý do khi lần trước chưa rõ kết quả bị chặn, không gửi gì", async () => {
    await expect(submitApprove({ userId: USER, stocktakeId: ID, reason: "Lý do A", post: down })).rejects.toBeDefined();
    const post = vi.fn(ok);
    expect((await submitApprove({ userId: USER, stocktakeId: ID, reason: "Lý do B", post })).status).toBe("blocked");
    expect(post).not.toHaveBeenCalled();
    expect(loadApprove(USER, ID)?.data.reason).toBe("Lý do A");
  });

  it("đợt đã POSTED không phải bằng chứng thành công: chỉ phản hồi 200 của yêu cầu gửi lại mới tính; STATE_CONFLICT chứng minh lần cũ chưa ghi", async () => {
    await expect(submitApprove({ userId: USER, stocktakeId: ID, reason: "Kiểm kê cuối tháng", post: down })).rejects.toBeDefined();
    await expect(resendApprove({ userId: USER, stocktakeId: ID, post: reject(409, "STATE_CONFLICT") })).rejects.toBeDefined();
    expect(loadApproved(USER, ID)).toBeNull(); // không có "thành công" nào được ghi nhận
    const after = loadApprove(USER, ID)!;
    expect(after.intent.unresolved).toBe(false);
    expect(after.data.reason).toBe("Kiểm kê cuối tháng"); // giữ lý do
    expect(after.sent).toBeUndefined();
  });

  it("PERMISSION_DENIED hay mất mạng khi gửi lại KHÔNG chứng minh gì: vẫn chưa rõ", async () => {
    await expect(submitApprove({ userId: USER, stocktakeId: ID, reason: "Kiểm kê cuối tháng", post: down })).rejects.toBeDefined();
    const body = unresolvedApprove(USER, ID)!.sent!.body;
    await expect(resendApprove({ userId: USER, stocktakeId: ID, post: reject(403, "PERMISSION_DENIED") })).rejects.toBeDefined();
    await expect(resendApprove({ userId: USER, stocktakeId: ID, post: down })).rejects.toBeDefined();
    expect(unresolvedApprove(USER, ID)?.sent?.body).toBe(body);
  });

  it("IDEMPOTENCY_CONFLICT: giữ nguyên requestId và chưa rõ, ghi mã lỗi; không tự sinh requestId mới", async () => {
    await expect(submitApprove({ userId: USER, stocktakeId: ID, reason: "Kiểm kê cuối tháng", post: down })).rejects.toBeDefined();
    const before = unresolvedApprove(USER, ID)!;
    const post = vi.fn(reject(409, "IDEMPOTENCY_CONFLICT"));
    await expect(resendApprove({ userId: USER, stocktakeId: ID, post })).rejects.toBeDefined();
    const after = unresolvedApprove(USER, ID)!;
    expect(after.intent.requestId).toBe(before.intent.requestId);
    expect(after.sent?.body).toBe(before.sent!.body);
    expect(after.data.lastCode).toBe("IDEMPOTENCY_CONFLICT");
    // gửi lần đầu bằng submit cũng không đổi requestId
    const post2 = vi.fn(reject(409, "IDEMPOTENCY_CONFLICT"));
    await expect(submitApprove({ userId: USER, stocktakeId: ID, reason: "Kiểm kê cuối tháng", post: post2 })).rejects.toBeDefined();
    expect(idOf(bodies(post2)[0]!)).toBe(before.intent.requestId);
    expect(unresolvedApprove(USER, ID)?.intent.requestId).toBe(before.intent.requestId);
  });

  it("chỉ 'Bỏ yêu cầu cũ' mới đổi requestId, và giữ lý do", async () => {
    await expect(submitApprove({ userId: USER, stocktakeId: ID, reason: "Kiểm kê cuối tháng", post: down })).rejects.toBeDefined();
    const old = unresolvedApprove(USER, ID)!.intent.requestId;
    discardApprove(USER, ID);
    const fresh = loadApprove(USER, ID)!;
    expect(fresh.intent.requestId).not.toBe(old);
    expect(fresh.intent.unresolved).toBe(false);
    expect(fresh.data.reason).toBe("Kiểm kê cuối tháng");
    expect(countUnresolvedApprovals(USER)).toBe(0);
  });
});

describe("bị từ chối rõ ràng", () => {
  it("cùng lý do giữ requestId; sửa lý do sau từ chối rõ ràng mới sinh requestId mới", async () => {
    const post = vi.fn(reject(409, "STOCKTAKE_INCOMPLETE"));
    await expect(submitApprove({ userId: USER, stocktakeId: ID, reason: "Lý do A", post })).rejects.toBeDefined();
    await expect(submitApprove({ userId: USER, stocktakeId: ID, reason: "Lý do A", post })).rejects.toBeDefined();
    await expect(submitApprove({ userId: USER, stocktakeId: ID, reason: "Lý do B", post })).rejects.toBeDefined();
    const ids = bodies(post).map(idOf);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[2]).not.toBe(ids[0]);
    expect(unresolvedApprove(USER, ID)).toBeNull(); // từ chối rõ ràng: không có gì chưa rõ
    expect(loadApprove(USER, ID)?.data.reason).toBe("Lý do B");
  });

  it("gửi đồng thời hai lần cho cùng đợt: lần hai bị bỏ (busy), chỉ một request bay", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const post = vi.fn(async () => {
      await gate;
      return { result, status: 200 };
    });
    const first = submitApprove({ userId: USER, stocktakeId: ID, reason: "Kiểm kê cuối tháng", post });
    expect((await submitApprove({ userId: USER, stocktakeId: ID, reason: "Kiểm kê cuối tháng", post })).status).toBe("busy");
    release();
    expect((await first).status).toBe("sent");
    expect(post).toHaveBeenCalledTimes(1);
  });
});

describe("tải lại chi tiết điều chỉnh (replay do người dùng chủ động)", () => {
  it("gửi đúng requestId + lý do đã thành công; không tự chạy; không đổi thông tin replay", async () => {
    await submitApprove({ userId: USER, stocktakeId: ID, reason: "Kiểm kê cuối tháng", post: ok });
    const info = loadApproved(USER, ID)!;
    forgetResults(); // mô phỏng tải lại trang: mất chi tiết trong bộ nhớ
    expect(recalledResult(USER, ID)).toBeNull();
    const post = vi.fn(ok);
    const response = await replayApproval({ userId: USER, stocktakeId: ID, post });
    expect(JSON.parse(bodies(post)[0]!)).toEqual({ requestId: info.requestId, reason: "Kiểm kê cuối tháng" });
    expect(response.result.adjustments[0]).toMatchObject({ preQty: "12", driftQty: "2" });
    expect(recalledResult(USER, ID)?.adjustments).toHaveLength(1);
    expect(loadApproved(USER, ID)).toEqual(info);
  });

  it("thất bại thì giữ nguyên thông tin replay; không có thông tin thì không gửi gì", async () => {
    const none = vi.fn(ok);
    await expect(replayApproval({ userId: USER, stocktakeId: ID, post: none })).rejects.toMatchObject({ code: "NO_REPLAY" });
    expect(none).not.toHaveBeenCalled();
    await submitApprove({ userId: USER, stocktakeId: ID, reason: "Kiểm kê cuối tháng", post: ok });
    await expect(replayApproval({ userId: USER, stocktakeId: ID, post: reject(403, "PERMISSION_DENIED") })).rejects.toBeDefined();
    expect(loadApproved(USER, ID)).not.toBeNull();
  });
});
