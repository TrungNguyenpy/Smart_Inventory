"use client";

import { useCallback, useRef, useState } from "react";
import { loadDraft, removeDraft, saveDraft } from "./draft-store";
import { StaleSessionError } from "./session-events";
import { newIntent, prepareSend, settleFailure, type WriteIntent } from "./write-intent";

type State<T> = { data: T; intent: WriteIntent };

export type SendResult<R> = { status: "sent"; result: R } | { status: "blocked" } | { status: "busy" };

/** Dùng cho form ghi kho từ đợt 4.4: nháp tự lưu và `requestId` đúng quy tắc. Chỉ gắn trong `SessionProvider`. */
export function useDraft<T>(userId: number, form: string, initial: T) {
  const fresh = () => ({ data: initial, intent: newIntent() });
  const [state, setState] = useState<State<T>>(() => loadDraft<T>(userId, form) ?? fresh());
  const [blocked, setBlocked] = useState(false);
  const latest = useRef(state);
  const sending = useRef(false);

  const commit = useCallback(
    (next: State<T>) => {
      latest.current = next;
      setState(next);
      saveDraft(userId, form, next.data, next.intent);
    },
    [userId, form],
  );

  function clear() {
    removeDraft(userId, form);
    latest.current = fresh();
    setState(latest.current);
    setBlocked(false);
  }

  async function send<R>(payload: unknown, request: (requestId: string) => Promise<R>): Promise<SendResult<R>> {
    if (sending.current) return { status: "busy" };
    const prepared = prepareSend(latest.current.intent, payload);
    if (prepared.blocked) {
      setBlocked(true);
      return { status: "blocked" };
    }
    sending.current = true;
    setBlocked(false);
    commit({ ...latest.current, intent: prepared.intent });
    try {
      const result = await request(prepared.intent.requestId);
      clear();
      return { status: "sent", result };
    } catch (error) {
      // Phiên đã bỏ: không ghi lại nháp; trạng thái "chưa rõ" đã lưu trước khi gửi.
      if (!(error instanceof StaleSessionError)) commit({ ...latest.current, intent: settleFailure(prepared, error) });
      throw error;
    } finally {
      sending.current = false;
    }
  }

  return {
    data: state.data,
    requestId: state.intent.requestId,
    /** Người dùng đã đổi nội dung khi lần gửi trước chưa rõ kết quả. */
    blocked,
    setData: (data: T) => commit({ ...latest.current, data }),
    send,
    clear,
    /** Chỉ gọi sau khi người dùng xác nhận đã kiểm tra Chứng từ. */
    startNewRequest: () => {
      commit({ ...latest.current, intent: newIntent() });
      setBlocked(false);
    },
  };
}
