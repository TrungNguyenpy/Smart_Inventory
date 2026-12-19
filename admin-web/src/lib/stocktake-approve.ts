import type { QueryClient } from "@tanstack/react-query";
import { INVENTORY_KEY } from "./inventory";
import { listDraftForms, loadDraft, removeDraft, saveDraft, type Draft, type SentRequest } from "./draft-store";
import { stringifyExact } from "./exact-json";
import { ApiError } from "./problem";
import { sendBody } from "./raw-fetch";
import { StaleSessionError } from "./session-events";
import { toApprovalResult, type ApprovalResult } from "./stocktake-review";
import { newIntent, prepareSend, settleFailure, type WriteIntent } from "./write-intent";

/**
 * Duyệt đợt kiểm kê: ý định ghi, nháp và đối soát (đợt 4.5e, docs/74 N5, N9, N10).
 *
 * Hai loại bản ghi trong kho nháp của tab (`draft-store`, gắn với tài khoản):
 * - `approve:<id>`: lần duyệt CHƯA RÕ KẾT QUẢ hoặc nháp lý do. Giữ `requestId`, lý do và đúng chuỗi thân đã gửi. Có `intent.unresolved` thì
 *   cảnh báo khi đăng xuất. Không tự gửi lại sau khi tải lại trang.
 * - `approved:<id>`: lần duyệt ĐÃ THÀNH CÔNG, chỉ để gửi lại (replay) lấy chi tiết điều chỉnh. Chỉ giữ `requestId` + lý do, KHÔNG giữ phản hồi.
 *   Không bao giờ `unresolved`, nên không kích hoạt cảnh báo đăng xuất.
 *
 * Quy tắc `requestId`: giữ nguyên khi gửi lại; chỉ có `requestId` mới khi Backend từ chối rõ ràng VÀ lý do được sửa (`prepareSend`),
 * hoặc khi người dùng chủ động "Bỏ yêu cầu cũ". `IDEMPOTENCY_CONFLICT` không bao giờ tự sinh `requestId` mới.
 */

export const approveForm = (stocktakeId: number): string => `approve:${stocktakeId}`;
export const approvedForm = (stocktakeId: number): string => `approved:${stocktakeId}`;
const ID = "[1-9]\\d{0,14}";
export const parseApproveForm = (form: string): number | null => {
  const match = new RegExp(`^approve:(${ID})$`).exec(form);
  return match ? Number(match[1]) : null;
};
/** Thông tin replay: không phải "bản nháp chưa gửi", nên bị loại khỏi cảnh báo đăng xuất. */
export const isReplayForm = (form: string): boolean => new RegExp(`^approved:${ID}$`).test(form);

export type ApproveData = { reason: string; /** Mã lỗi gần nhất để khung đối soát nói đúng nguyên nhân. */ lastCode?: string };
export type ApproveDraft = Draft<ApproveData>;
export type ApprovedInfo = { requestId: string; reason: string };

export const loadApprove = (userId: number, stocktakeId: number): ApproveDraft | null => loadDraft<ApproveData>(userId, approveForm(stocktakeId));

/** Lần duyệt chưa rõ kết quả và còn thân để gửi lại. */
export function unresolvedApprove(userId: number, stocktakeId: number): ApproveDraft | null {
  const draft = loadApprove(userId, stocktakeId);
  return draft && draft.intent.unresolved && draft.sent !== undefined ? draft : null;
}

/** Số đợt có lần duyệt chưa rõ kết quả (cho cảnh báo đăng xuất). */
export function countUnresolvedApprovals(userId: number): number {
  return listDraftForms(userId).filter((form) => {
    const id = parseApproveForm(form);
    return id !== null && unresolvedApprove(userId, id) !== null;
  }).length;
}

export function loadApproved(userId: number, stocktakeId: number): ApprovedInfo | null {
  const draft = loadDraft<{ reason: string }>(userId, approvedForm(stocktakeId));
  return draft && typeof draft.data?.reason === "string" ? { requestId: draft.intent.requestId, reason: draft.data.reason } : null;
}

function keepApproved(userId: number, stocktakeId: number, info: ApprovedInfo): void {
  const intent: WriteIntent = { requestId: info.requestId, sentPayload: null, unresolved: false };
  saveDraft(userId, approvedForm(stocktakeId), { reason: info.reason }, intent);
}

export const forgetApproved = (userId: number, stocktakeId: number): void => removeDraft(userId, approvedForm(stocktakeId));

// ---------------------------------------------------------------- thông báo thay đổi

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

function saveApprove(userId: number, stocktakeId: number, data: ApproveData, intent: WriteIntent, sent?: SentRequest): void {
  saveDraft(userId, approveForm(stocktakeId), data, intent, sent);
  notify();
}

export function removeApprove(userId: number, stocktakeId: number): void {
  removeDraft(userId, approveForm(stocktakeId));
  notify();
}

// ---------------------------------------------------------------- kết quả trong bộ nhớ (không vào kho lưu trữ)

const results = new Map<string, ApprovalResult>();
const resultKey = (userId: number, stocktakeId: number): string => `${userId}:${stocktakeId}`;
/** Chi tiết điều chỉnh của lần duyệt/replay gần nhất trong tab này. Chỉ nằm trong bộ nhớ trang: tải lại là mất (N10). */
export const rememberResult = (userId: number, stocktakeId: number, result: ApprovalResult): void => void results.set(resultKey(userId, stocktakeId), result);
export const recalledResult = (userId: number, stocktakeId: number): ApprovalResult | null => results.get(resultKey(userId, stocktakeId)) ?? null;
export const forgetResults = (): void => results.clear();

// ---------------------------------------------------------------- gửi

export type ApproveResponse = { result: ApprovalResult; status: number };
export type Post = (stocktakeId: number, body: string, userId: number) => Promise<ApproveResponse>;

export async function postApprove(stocktakeId: number, body: string, userId: number): Promise<ApproveResponse> {
  const { data, status } = await sendBody<unknown>(`/api/stocktakes/${stocktakeId}/approve`, body, { userId });
  return { result: toApprovalResult(data), status };
}

export const approvePayload = (stocktakeId: number, reason: string) => ({ stocktakeId, reason });
export const approveBody = (requestId: string, reason: string): string => stringifyExact({ requestId, reason });

export type SendOutcome = { status: "sent"; response: ApproveResponse } | { status: "blocked" } | { status: "busy" };

const inFlight = new Set<number>();
export const isSending = (stocktakeId: number): boolean => inFlight.has(stocktakeId);

/** Backend từ chối bằng các mã này SAU khi kiểm replay: lần gửi cũ chắc chắn không ghi. `PERMISSION_DENIED` không nằm đây (vai trò kiểm trước replay). */
const NOT_RECORDED = new Set(["STATE_CONFLICT", "STOCKTAKE_INCOMPLETE", "STOCKTAKE_RETROACTIVE", "STOCKTAKE_HISTORY_NEGATIVE", "STOCKTAKE_CONFLICT", "VALIDATION_FAILED"]);
export const provesNotRecorded = (error: unknown): boolean => error instanceof ApiError && NOT_RECORDED.has(error.code);

function succeed(userId: number, stocktakeId: number, requestId: string, reason: string, response: ApproveResponse): void {
  removeApprove(userId, stocktakeId);
  keepApproved(userId, stocktakeId, { requestId, reason });
  rememberResult(userId, stocktakeId, response.result);
}

const codeOf = (error: unknown): string | undefined => (error instanceof ApiError ? error.code : undefined);

/**
 * Lưu "chưa rõ kết quả" cùng thân request TRƯỚC khi gửi (đóng trang giữa chừng vẫn còn), rồi gửi. Ném lại lỗi sau khi cập nhật nháp.
 * Lý do đổi khi lần trước chưa rõ kết quả thì bị chặn (`blocked`): phải đối soát trước.
 */
export async function submitApprove(args: { userId: number; stocktakeId: number; reason: string; post?: Post }): Promise<SendOutcome> {
  const { userId, stocktakeId, post = postApprove } = args;
  const reason = args.reason.trim();
  if (inFlight.has(stocktakeId)) return { status: "busy" };
  const stored = loadApprove(userId, stocktakeId);
  const prepared = prepareSend(stored?.intent ?? newIntent(), approvePayload(stocktakeId, reason));
  if (prepared.blocked) return { status: "blocked" };
  const sent: SentRequest = { body: approveBody(prepared.intent.requestId, reason), at: new Date().toISOString() };
  inFlight.add(stocktakeId);
  saveApprove(userId, stocktakeId, { reason }, prepared.intent, sent);
  try {
    const response = await post(stocktakeId, sent.body, userId);
    succeed(userId, stocktakeId, prepared.intent.requestId, reason, response);
    return { status: "sent", response };
  } catch (error) {
    if (!(error instanceof StaleSessionError)) {
      const intent = settleFailure(prepared, error);
      saveApprove(userId, stocktakeId, { reason, lastCode: codeOf(error) }, intent, intent.unresolved ? sent : undefined);
    }
    throw error;
  } finally {
    inFlight.delete(stocktakeId);
    notify();
  }
}

/**
 * Gửi lại ĐÚNG thân và `requestId` đã lưu (cùng người gửi: kho nháp gắn với tài khoản). Không kết luận gì từ trạng thái đợt:
 * thành công (kể cả replay) chỉ khi Backend trả 200. Backend từ chối bằng mã trong `NOT_RECORDED` thì lần cũ chưa ghi: bỏ trạng thái
 * "chưa rõ", GIỮ lý do. Lỗi khác (mạng, 5xx, 403, `IDEMPOTENCY_CONFLICT`) giữ nguyên chưa rõ.
 */
export async function resendApprove(args: { userId: number; stocktakeId: number; post?: Post }): Promise<SendOutcome> {
  const { userId, stocktakeId, post = postApprove } = args;
  if (inFlight.has(stocktakeId)) return { status: "busy" };
  const stored = loadApprove(userId, stocktakeId);
  if (!stored?.sent) return { status: "blocked" };
  inFlight.add(stocktakeId);
  notify();
  try {
    const response = await post(stocktakeId, stored.sent.body, userId);
    succeed(userId, stocktakeId, stored.intent.requestId, stored.data.reason, response);
    return { status: "sent", response };
  } catch (error) {
    if (provesNotRecorded(error)) saveApprove(userId, stocktakeId, { reason: stored.data.reason, lastCode: codeOf(error) }, { ...stored.intent, unresolved: false }, undefined);
    else if (!(error instanceof StaleSessionError)) saveApprove(userId, stocktakeId, { ...stored.data, lastCode: codeOf(error) }, stored.intent, stored.sent);
    throw error;
  } finally {
    inFlight.delete(stocktakeId);
    notify();
  }
}

/** Người dùng chủ động bỏ yêu cầu cũ: giữ lý do, `requestId` mới. Không tự gọi ở đâu khác. */
export function discardApprove(userId: number, stocktakeId: number): void {
  const stored = loadApprove(userId, stocktakeId);
  if (!stored) return;
  saveApprove(userId, stocktakeId, { reason: stored.data.reason }, newIntent(), undefined);
}

/**
 * Gửi lại lần duyệt ĐÃ THÀNH CÔNG để lấy chi tiết điều chỉnh. Chỉ chạy khi người dùng bấm. Thành công thì chi tiết nằm trong bộ nhớ trang;
 * thất bại thì giữ nguyên thông tin replay (không tự xóa), trừ khi Backend nói rõ không còn kết quả để trả.
 */
export async function replayApproval(args: { userId: number; stocktakeId: number; post?: Post }): Promise<ApproveResponse> {
  const { userId, stocktakeId, post = postApprove } = args;
  const info = loadApproved(userId, stocktakeId);
  if (!info) throw new ApiError(0, "NO_REPLAY", "Không còn thông tin lần duyệt để tải lại chi tiết.");
  if (inFlight.has(stocktakeId)) throw new ApiError(0, "BUSY", "Đang có một yêu cầu duyệt khác của đợt này.");
  inFlight.add(stocktakeId);
  try {
    const response = await post(stocktakeId, approveBody(info.requestId, info.reason), userId);
    rememberResult(userId, stocktakeId, response.result);
    return response;
  } finally {
    inFlight.delete(stocktakeId);
    notify();
  }
}

/**
 * Sau `STATE_CONFLICT` (đợt đã được duyệt hoặc hủy ở nơi khác): bản trạng thái đang giữ trong cache (staleTime 30 giây) đã cũ, nên làm mới
 * để người dùng thấy ngay trạng thái POSTED/CANCELLED mới nhất mà không phải tải lại trang. CHỈ làm mới truy vấn đọc: không gửi lại lần duyệt,
 * không đụng `requestId` hay kho nháp, không ghi gì.
 */
export function refreshStatusAfterConflict(client: QueryClient, stocktakeId: number): Promise<void> {
  return client.invalidateQueries({ queryKey: [INVENTORY_KEY, "stocktake", stocktakeId] });
}
