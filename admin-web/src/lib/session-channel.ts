/** Báo giữa các tab cùng trình duyệt. Chỉ gửi ID người dùng, không gửi dữ liệu hay token. */
export type SessionMessage = { type: "login"; userId: number } | { type: "logout" };

const CHANNEL = "si-session";

export function announceSession(message: SessionMessage): void {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(message);
  channel.close();
}

export function listenSession(listener: (message: SessionMessage) => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (event: MessageEvent<SessionMessage>) => listener(event.data);
  return () => channel.close();
}
