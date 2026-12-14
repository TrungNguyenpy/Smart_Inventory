/** Tín hiệu phiên phía trình duyệt: `apiFetch` phát, `SessionProvider` nghe. */
export type SessionSignal = "unauthenticated" | "changed";

type Listener = (signal: SessionSignal) => void;

const listeners = new Set<Listener>();
let epoch = 0;

export function onSessionSignal(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function emitSessionSignal(signal: SessionSignal): void {
  for (const listener of listeners) listener(signal);
}

/** Mỗi lần bỏ phiên (đăng xuất, đổi tài khoản) tăng một đơn vị; phản hồi của đợt cũ bị loại. */
export function sessionEpoch(): number {
  return epoch;
}

export function advanceSessionEpoch(): void {
  epoch += 1;
}

export class StaleSessionError extends Error {
  constructor() {
    super("Phản hồi của phiên cũ đã bị bỏ.");
    this.name = "StaleSessionError";
  }
}
