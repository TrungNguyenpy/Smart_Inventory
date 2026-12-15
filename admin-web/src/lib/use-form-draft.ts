"use client";

import { useCallback } from "react";
import { loadDraft, removeDraft, saveDraft } from "./draft-store";
import type { WriteIntent } from "./write-intent";

/** Form danh mục không có `requestId` (docs/43 mục 2); `draft-store` vẫn yêu cầu trường này nên dùng giá trị cố định, không bao giờ gửi đi. */
const NO_INTENT: WriteIntent = { requestId: "none", sentPayload: null, unresolved: false };

/**
 * Nháp cho form TẠO danh mục (sessionStorage, theo tài khoản và tab). Không dùng cho form sửa và không bao giờ chứa mật khẩu:
 * `saveDraft` ném lỗi nếu có khóa tên password/token/secret. Chỉ gắn trong `SessionProvider`.
 */
export function useFormDraft<T>(userId: number, form: string) {
  const load = useCallback(() => loadDraft<T>(userId, form), [userId, form]);
  const save = useCallback((data: T) => void saveDraft(userId, form, data, NO_INTENT), [userId, form]);
  const clear = useCallback(() => removeDraft(userId, form), [userId, form]);
  return { load, save, clear };
}
