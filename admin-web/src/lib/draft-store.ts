import type { WriteIntent } from "./write-intent";

/** Bản nháp trong sessionStorage (C7): gắn với tài khoản tạo, sống theo tab, không chứa mật khẩu hay token. */
export type Draft<T> = { version: 1; userId: number; savedAt: string; data: T; intent: WriteIntent };

const PREFIX = "si:draft:";
const SECRET_KEY = /password|token|secret|authorization/i;

const keyOf = (userId: number, form: string) => `${PREFIX}${userId}:${form}`;

export function saveDraft<T>(userId: number, form: string, data: T, intent: WriteIntent): boolean {
  const draft: Draft<T> = { version: 1, userId, savedAt: new Date().toISOString(), data, intent };
  // Lỗi lập trình nên ném ra, không nuốt.
  const text = JSON.stringify(draft, (key, value: unknown) => {
    if (SECRET_KEY.test(key)) throw new Error(`Không được lưu "${key}" vào bản nháp.`);
    return value;
  });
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
    return draft?.version === 1 && draft.userId === userId && typeof draft.intent?.requestId === "string" ? draft : null;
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
