import type { WriteIntent } from "./write-intent";

/** Bản nháp trong sessionStorage (C7): gắn với tài khoản tạo, sống theo tab, không chứa mật khẩu hay token. */
export type Draft<T> = { version: 1; userId: number; form?: string; savedAt: string; data: T; intent: WriteIntent; sent?: SentRequest };

/** Đúng chuỗi thân request đã gửi và lúc gửi; chỉ giữ khi còn có thể phải gửi lại (đợt 4.4b). */
export type SentRequest = {
  body: string;
  at: string;
  /** Đã gỡ giá khi vai trò bị hạ: còn để đối soát `requestId` và dòng hàng, không gửi lại được. */
  redacted?: true;
};

const PREFIX = "si:draft:";
const SECRET_KEY = /password|token|secret|authorization/i;

const keyOf = (userId: number, form: string) => `${PREFIX}${userId}:${form}`;

const rejectSecrets = (key: string, value: unknown) => {
  if (SECRET_KEY.test(key)) throw new Error(`Không được lưu "${key}" vào bản nháp.`);
  return value;
};

export function saveDraft<T>(userId: number, form: string, data: T, intent: WriteIntent, sent?: SentRequest): boolean {
  const draft: Draft<T> = { version: 1, userId, form, savedAt: new Date().toISOString(), data, intent, sent };
  // Lỗi lập trình nên ném ra, không nuốt. `sent.body` là chuỗi nên kiểm khóa bên trong riêng.
  if (sent) JSON.parse(sent.body, rejectSecrets);
  const text = JSON.stringify(draft, rejectSecrets);
  try {
    sessionStorage.setItem(keyOf(userId, form), text);
    return true;
  } catch {
    return false;
  }
}

export function loadDraft<T>(userId: number, form: string): Draft<T> | null {
  try {
    const draft = JSON.parse(sessionStorage.getItem(keyOf(userId, form)) ?? "null") as Draft<T> | null;
    return draft?.version === 1 && draft.userId === userId && (draft.form ?? form) === form && typeof draft.intent?.requestId === "string" ? draft : null;
  } catch {
    return null;
  }
}

export function removeDraft(userId: number, form: string): void {
  try {
    sessionStorage.removeItem(keyOf(userId, form));
  } catch {
    // Không có storage thì không có gì để xóa.
  }
}

export function listDraftForms(userId: number): string[] {
  const prefix = keyOf(userId, "");
  try {
    return Object.keys(sessionStorage)
      .filter((key) => key.startsWith(prefix))
      .map((key) => key.slice(prefix.length));
  } catch {
    return [];
  }
}

export function clearDrafts(userId: number): void {
  for (const form of listDraftForms(userId)) removeDraft(userId, form);
}
