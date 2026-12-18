"use client";

import { useCallback, useRef, useState } from "react";
import { loadDraft, removeDraft, saveDraft, type SentRequest } from "./draft-store";
import { ApiError } from "./problem";
import { StaleSessionError } from "./session-events";
import { newIntent, prepareSend, settleFailure, type Prepared, type WriteIntent } from "./write-intent";

type State<T> = { data: T; intent: WriteIntent; sent?: SentRequest };
const withoutPrice = (node: unknown): unknown =>
  Array.isArray(node)
    ? node.map(withoutPrice)
    : node && typeof node === "object"
      ? Object.fromEntries(Object.entries(node).filter(([key]) => key !== "unitCost").map(([key, value]) => [key, withoutPrice(value)]))
      : node;

type Attempt = Extract<Prepared, { blocked: false }>;

export type SendResult<R> = { status: "sent"; result: R } | { status: "blocked" } | { status: "busy" };

/** Bị từ chối nhưng còn có thể gửi lại cùng thân request sau khi người dùng xác nhận. */
const awaitsConfirmation = (error: unknown) => error instanceof ApiError && error.code === "CONFIRMATION_REQUIRED";

/** Dùng cho form ghi kho từ đợt 4.4: nháp tự lưu và `requestId` đúng quy tắc. Chỉ gắn trong `SessionProvider`. */
export function useDraft<T>(userId: number, form: string, initial: T) {
  const fresh = (): State<T> => ({ data: initial, intent: newIntent() });
  const [state, setState] = useState<State<T>>(() => loadDraft<T>(userId, form) ?? fresh());
  const [blocked, setBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stored, setStored] = useState(true);
  const latest = useRef(state);
  const sending = useRef(false);

  const commit = useCallback(
    (next: State<T>) => {
      latest.current = next;
      setState(next);
      setStored(saveDraft(userId, form, next.data, next.intent, next.sent));
    },
    [userId, form],
  );

  function clear() {
    removeDraft(userId, form);
    latest.current = fresh();
    setState(latest.current);
    setBlocked(false);
  }

  /** Lưu trạng thái "chưa rõ" (và thân request) **trước** khi gửi, để đóng trang giữa chừng vẫn còn. */
  async function run<R>(attempt: Attempt, sent: SentRequest | undefined, request: () => Promise<R>): Promise<SendResult<R>> {
    sending.current = true;
    setBusy(true);
    setBlocked(false);
    commit({ ...latest.current, intent: attempt.intent, sent });
    try {
      const result = await request();
      clear();
      return { status: "sent", result };
    } catch (error) {
      // Phiên đã bỏ: không ghi lại nháp; trạng thái "chưa rõ" đã lưu trước khi gửi.
      if (!(error instanceof StaleSessionError)) {
        const intent = settleFailure(attempt, error);
        commit({ ...latest.current, intent, sent: intent.unresolved || awaitsConfirmation(error) ? latest.current.sent : undefined });
      }
      throw error;
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  async function start<R>(payload: unknown, sentOf: (requestId: string) => SentRequest | undefined, request: (requestId: string, sent?: SentRequest) => Promise<R>): Promise<SendResult<R>> {
    if (sending.current) return { status: "busy" };
    const prepared = prepareSend(latest.current.intent, payload);
    if (prepared.blocked) {
      setBlocked(true);
      return { status: "blocked" };
    }
    const sent = sentOf(prepared.intent.requestId);
    return run(prepared, sent, () => request(prepared.intent.requestId, sent));
  }

  const send = <R>(payload: unknown, request: (requestId: string) => Promise<R>) => start(payload, () => undefined, request);

  /** Như `send`, nhưng giữ đúng chuỗi thân request để gửi lại nguyên văn. */
  const submit = <R>(payload: unknown, bodyOf: (requestId: string) => string, post: (body: string) => Promise<R>) =>
    start(
      payload,
      (requestId) => ({ body: bodyOf(requestId), at: new Date().toISOString() }),
      (_, sent) => post(sent!.body),
    );

  /**
   * Gửi lại đúng thân request đã lưu, cùng `requestId`. `amend` chỉ dành cho lời xác nhận của người dùng
   * (thân mới được lưu trước khi gửi, mọi lần gửi lại sau dùng thân mới).
   */
  async function resend<R>(post: (body: string) => Promise<R>, amend: (body: string) => string = (body) => body): Promise<SendResult<R>> {
    if (sending.current) return { status: "busy" };
    const { intent, sent } = latest.current;
    if (!sent || sent.redacted) return { status: "blocked" };
    const next = { body: amend(sent.body), at: sent.at };
    return run({ blocked: false, previouslyUnresolved: intent.unresolved, intent: { ...intent, unresolved: true } }, next, () => post(next.body));
  }

  return {
    data: state.data,
    requestId: state.intent.requestId,
    /** Người dùng đã đổi nội dung khi lần gửi trước chưa rõ kết quả. */
    blocked,
    busy,
    /** `false`: trình duyệt không lưu được nháp, tải lại trang sẽ mất `requestId`. */
    stored,
    /** Có lần gửi chưa biết Backend đã ghi hay chưa (không tính lần đang bay). */
    unresolved: state.intent.unresolved && !busy,
    sent: state.sent,
    setData: (data: T) => commit({ ...latest.current, data, sent: latest.current.intent.unresolved ? latest.current.sent : undefined }),
    send,
    submit,
    resend,
    /** Thay thân đã gửi bằng bản đối soát không giá; từ đó không gửi lại được. `requestId` giữ nguyên. */
    redact: (body: string) => {
      const sent = latest.current.sent;
      if (!sent || sent.redacted) return;
      // `sentPayload` (bản chuẩn hóa để phát hiện nội dung đổi) cũng chứa giá.
      const { intent } = latest.current;
      const sentPayload = intent.sentPayload === null ? null : JSON.stringify(withoutPrice(JSON.parse(intent.sentPayload)));
      commit({ ...latest.current, intent: { ...intent, sentPayload }, sent: { ...sent, body, redacted: true } });
    },
    clear,
    /** Chỉ gọi sau khi người dùng xác nhận đã kiểm tra Chứng từ. */
    startNewRequest: () => {
      commit({ data: latest.current.data, intent: newIntent() });
      setBlocked(false);
    },
  };
}
