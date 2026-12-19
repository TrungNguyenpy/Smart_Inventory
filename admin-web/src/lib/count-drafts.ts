import { listDraftForms, loadDraft, removeDraft, saveDraft, type Draft, type SentRequest } from "./draft-store";
import { ApiError } from "./problem";
import { countBody, countForm, countPayload, parseCountForm, postCount, type CountInput, type CountResult } from "./stocktake-count";
import { StaleSessionError } from "./session-events";
import { newIntent, prepareSend, settleFailure, type WriteIntent } from "./write-intent";

/**
 * Nháp và ý định ghi của TỪNG dòng đếm (đợt 4.5d, docs/72 N9). Mỗi dòng (đợt, lô) là một "form" riêng trong kho nháp chung
 * (`draft-store`, kho nháp của tab), nên cảnh báo khi đăng xuất và `clearDrafts` dùng nguyên cơ chế sẵn có.
 *
 * Quy tắc `requestId` (yêu cầu bổ sung 3):
 * - lần gửi chưa rõ kết quả giữ NGUYÊN `requestId` và đúng chuỗi thân đã gửi; gửi lại dùng đúng chuỗi đó;
 * - `requestId` mới chỉ khi bắt đầu ý định đếm mới (sau khi lần trước xong), hoặc khi Backend đã từ chối rõ ràng
 *   (4xx) và nội dung được sửa (`prepareSend` so nội dung chuẩn hóa);
 * - sửa nội dung khi lần gửi trước chưa rõ kết quả bị chặn (`blocked`).
 */

/** Dữ liệu nháp của một dòng: nội dung nhập, và số lần đếm của dòng lúc bắt đầu nhập (để phát hiện người khác đếm cùng lúc). */
export type LineData = CountInput & { seen: number | null; /** Nhãn "MÃ-SKU · lô MÃ-LÔ" để khung đối soát nhận ra dòng khi bảng không hiện. */ label: string };
export type LineDraft = Draft<LineData>;

export const loadLine = (userId: number, stocktakeId: number, lotId: number): LineDraft | null => loadDraft<LineData>(userId, countForm(stocktakeId, lotId));

export const removeLine = (userId: number, stocktakeId: number, lotId: number): void => {
  removeDraft(userId, countForm(stocktakeId, lotId));
  notify();
};

export function saveLine(userId: number, stocktakeId: number, lotId: number, data: LineData, intent: WriteIntent, sent?: SentRequest): boolean {
  const stored = saveDraft(userId, countForm(stocktakeId, lotId), data, intent, sent);
  notify();
  return stored;
}

export type Pending = { lotId: number; draft: LineDraft };

/** Mọi dòng của đợt còn nháp trong kho, đã chọn lọc theo `unresolved` nếu cần. */
export function listLines(userId: number, stocktakeId: number): Pending[] {
  const out: Pending[] = [];
  for (const form of listDraftForms(userId)) {
    const parsed = parseCountForm(form);
    if (!parsed || parsed.stocktakeId !== stocktakeId) continue;
    const draft = loadDraft<LineData>(userId, form);
    if (draft) out.push({ lotId: parsed.lotId, draft });
  }
  return out.sort((a, b) => a.lotId - b.lotId);
}

/** Dòng có lần gửi chưa rõ kết quả và còn thân để gửi lại. */
export const unresolvedLines = (userId: number, stocktakeId: number): Pending[] =>
  listLines(userId, stocktakeId).filter((entry) => entry.draft.intent.unresolved && entry.draft.sent !== undefined);

// ---------------------------------------------------------------- thông báo thay đổi (cho màn hình đang mở)

const listeners = new Set<() => void>();
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
let version = 0;
export const snapshot = (): number => version;
function notify(): void {
  version += 1;
  for (const listener of [...listeners]) listener();
}

// ---------------------------------------------------------------- gửi

export type Post = (stocktakeId: number, body: string, userId: number) => Promise<CountResult>;

export type SendOutcome = { status: "sent"; result: CountResult } | { status: "blocked" } | { status: "busy" };

/** Một dòng chỉ có một request bay tại một thời điểm, dù bấm từ ô nhập hay từ khung đối soát. */
const inFlight = new Set<string>();
export const isSending = (stocktakeId: number, lotId: number): boolean => inFlight.has(countForm(stocktakeId, lotId));

/**
 * Lưu trạng thái "chưa rõ" cùng thân request TRƯỚC khi gửi (đóng trang giữa chừng vẫn còn), rồi gửi.
 * Ném lại lỗi đã lọc (`blindError`) sau khi cập nhật nháp.
 */
export async function submitCount(args: { userId: number; stocktakeId: number; lotId: number; data: LineData; post?: Post }): Promise<SendOutcome> {
  const { userId, stocktakeId, lotId, data, post = postCount } = args;
  const key = countForm(stocktakeId, lotId);
  if (inFlight.has(key)) return { status: "busy" };
  const stored = loadLine(userId, stocktakeId, lotId);
  const payload = countPayload(lotId, data);
  const prepared = prepareSend(stored?.intent ?? newIntent(), payload);
  if (prepared.blocked) return { status: "blocked" };
  const sent: SentRequest = { body: countBody(payload)(prepared.intent.requestId), at: new Date().toISOString() };
  inFlight.add(key);
  saveLine(userId, stocktakeId, lotId, data, prepared.intent, sent);
  try {
    const result = await post(stocktakeId, sent.body, userId);
    removeLine(userId, stocktakeId, lotId);
    return { status: "sent", result };
  } catch (error) {
    // Phiên đã bỏ: trạng thái "chưa rõ" đã lưu trước khi gửi, giữ nguyên.
    if (!(error instanceof StaleSessionError)) {
      const intent = settleFailure(prepared, error);
      saveLine(userId, stocktakeId, lotId, data, intent, intent.unresolved ? sent : undefined);
    }
    throw error;
  } finally {
    inFlight.delete(key);
    notify();
  }
}

/** Backend từ chối bằng các mã này TRƯỚC khi ghi và SAU khi kiểm replay (hoặc không thể xảy ra với lần đã ghi): lần gửi cũ chắc chắn không ghi gì. */
const NOT_RECORDED = new Set(["STATE_CONFLICT", "LOT_NOT_IN_SCOPE", "NOTE_REQUIRED", "VALIDATION_FAILED", "NOT_FOUND"]);
const provesNotRecorded = (error: unknown): boolean => error instanceof ApiError && (NOT_RECORDED.has(error.code) || error.status === 404);

/**
 * Gửi lại ĐÚNG thân và `requestId` đã lưu. Thành công (kể cả replay 200): xóa nháp. Backend từ chối rõ ràng thì lần cũ chưa ghi
 * (`provesNotRecorded`): bỏ trạng thái chưa rõ nhưng GIỮ nội dung nhập để sửa. Lỗi khác (mất mạng, 5xx, 403...) giữ nguyên chưa rõ.
 */
export async function resendCount(args: { userId: number; stocktakeId: number; lotId: number; post?: Post }): Promise<SendOutcome> {
  const { userId, stocktakeId, lotId, post = postCount } = args;
  const key = countForm(stocktakeId, lotId);
  if (inFlight.has(key)) return { status: "busy" };
  const stored = loadLine(userId, stocktakeId, lotId);
  if (!stored?.sent) return { status: "blocked" };
  const sent = stored.sent;
  inFlight.add(key);
  notify();
  try {
    const result = await post(stocktakeId, sent.body, userId);
    removeLine(userId, stocktakeId, lotId);
    return { status: "sent", result };
  } catch (error) {
    if (provesNotRecorded(error)) {
      const data: LineData = error instanceof ApiError && error.code === "NOTE_REQUIRED" ? { ...stored.data, noteOpen: true } : stored.data;
      saveLine(userId, stocktakeId, lotId, data, { ...stored.intent, unresolved: false }, undefined);
    }
    throw error;
  } finally {
    inFlight.delete(key);
    notify();
  }
}

/** Bỏ yêu cầu cũ (người dùng đã xác nhận): giữ nội dung nhập, bắt đầu ý định mới với `requestId` mới. */
export function discardUnresolved(userId: number, stocktakeId: number, lotId: number): void {
  const stored = loadLine(userId, stocktakeId, lotId);
  if (!stored) return;
  saveLine(userId, stocktakeId, lotId, stored.data, newIntent(), undefined);
}
