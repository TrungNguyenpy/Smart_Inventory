import { ApiError } from "./problem";
import { uuid } from "./uuid";

/**
 * `requestId` idempotency cho một ý định ghi (docs/28 mục 1.5, docs/30).
 * - Nội dung không đổi: giữ `requestId` (gửi lại an toàn).
 * - Đổi nội dung sau khi Backend từ chối rõ ràng: `requestId` mới.
 * - Đổi nội dung khi một lần gửi trước chưa rõ kết quả: chặn, người dùng phải kiểm tra Chứng từ trước.
 */
export type WriteIntent = {
  requestId: string;
  /** Nội dung của lần gửi gần nhất, dạng chuẩn hóa. */
  sentPayload: string | null;
  /** Có lần gửi chưa biết Backend đã ghi hay chưa. */
  unresolved: boolean;
};

export function newIntent(): WriteIntent {
  return { requestId: uuid(), sentPayload: null, unresolved: false };
}

/** `confirmLargeQuantity` chỉ là lời xác nhận cho cùng một ý định, nên không tính là đổi nội dung. */
const IGNORED_KEYS = new Set(["requestId", "confirmLargeQuantity"]);

export function canonicalPayload(payload: unknown): string {
  return JSON.stringify(payload, (key, value: unknown) => {
    if (IGNORED_KEYS.has(key)) return undefined;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    }
    return value;
  });
}

export type Prepared =
  | { blocked: true }
  | { blocked: false; intent: WriteIntent; previouslyUnresolved: boolean };

/** Gọi trước khi gửi và lưu `intent` ngay: nếu trang đóng giữa chừng, lần gửi đó được coi là chưa rõ. */
export function prepareSend(intent: WriteIntent, payload: unknown): Prepared {
  const next = canonicalPayload(payload);
  const changed = intent.sentPayload !== null && intent.sentPayload !== next;
  if (changed && intent.unresolved) return { blocked: true };
  return {
    blocked: false,
    previouslyUnresolved: intent.unresolved,
    intent: { requestId: changed ? uuid() : intent.requestId, sentPayload: next, unresolved: true },
  };
}

/** Lỗi 4xx nghĩa là lần gửi này không ghi gì. Mất mạng, 5xx, 503 và xung đột idempotency thì không kết luận được. */
export function isDefinitiveRejection(error: unknown): boolean {
  return error instanceof ApiError && error.status >= 400 && error.status < 500 && error.code !== "IDEMPOTENCY_CONFLICT";
}

/** Bị từ chối ở lần gửi lại không chứng minh lần gửi trước đó thất bại, nên giữ nguyên trạng thái cũ. */
export function settleFailure(prepared: Extract<Prepared, { blocked: false }>, error: unknown): WriteIntent {
  return { ...prepared.intent, unresolved: isDefinitiveRejection(error) ? prepared.previouslyUnresolved : true };
}
