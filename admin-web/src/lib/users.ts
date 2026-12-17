import type { QueryClient } from "@tanstack/react-query";
import { apiFetch } from "./api";
import type { Role } from "./auth";
import { withQuery } from "./inventory";
import type { Page } from "./page";

/** Người dùng (đợt 4.3d, docs/49). Chỉ OWNER dùng được; Backend vẫn là nơi quyết định (403 với vai trò khác). */
export type UserRecord = { id: number; username: string; fullName: string; role: Role; active: boolean; createdAt: string };

export const canManageUsers = (role: Role): boolean => role === "OWNER";

export const USERS_KEY = ["users"] as const;
export const USER_LISTS_KEY = ["users", "list"] as const;
export const userKey = (id: number) => ["users", id] as const;
const ME_KEY = ["me"] as const;

/** Quy tắc thật của Backend (`UsernamePolicy`, `PasswordPolicy`), không theo `@Size` của DTO (docs/42 F10). */
export const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,49}$/;
export const USERNAME_MESSAGE = "3-50 ký tự: chữ thường a-z, số, dấu chấm, gạch dưới, gạch ngang; ký tự đầu là chữ hoặc số";
export const FULL_NAME_MAX = 100;
export const PASSWORD_MIN = 12;
export const PASSWORD_MAX_BYTES = 72;

export const normalizeUsername = (raw: string): string => raw.trim().toLowerCase();

export function utf8Length(text: string): number {
  return new TextEncoder().encode(text).length;
}

/**
 * Mật khẩu khớp `PasswordPolicy`: không rỗng, >= 12 ký tự, <= 72 byte UTF-8, không trùng tên đăng nhập (so sau khi cắt và hạ chữ thường).
 * Không cắt hay chuẩn hóa mật khẩu. Thông báo không bao giờ chứa mật khẩu.
 */
export function passwordProblem(password: string, username: string | null): string | null {
  if (password.trim() === "") return "Nhập mật khẩu";
  const found: string[] = [];
  if (password.length < PASSWORD_MIN) found.push(`Cần ít nhất ${PASSWORD_MIN} ký tự`);
  if (utf8Length(password) > PASSWORD_MAX_BYTES) found.push(`Tối đa ${PASSWORD_MAX_BYTES} byte UTF-8 (chữ có dấu chiếm 2-3 byte)`);
  if (username !== null && password.trim().toLowerCase() === username) found.push("Không được trùng tên đăng nhập");
  return found.length > 0 ? found.join("; ") : null;
}

export function fullNameProblem(fullName: string): string | null {
  const text = fullName.trim();
  if (text === "") return "Nhập họ tên";
  if (text.length > FULL_NAME_MAX) return `Tối đa ${FULL_NAME_MAX} ký tự`;
  return null;
}

/** Sau khi ghi: bản ghi mới nhất vào cache chi tiết, danh sách tải lại. Ghi lên chính mình thì `me` cũng tải lại (tên, vai trò). */
export function applyUser(client: QueryClient, record: UserRecord, actorId: number): void {
  client.setQueryData(userKey(record.id), record);
  void client.invalidateQueries({ queryKey: USER_LISTS_KEY });
  if (record.id === actorId) void client.invalidateQueries({ queryKey: ME_KEY });
}

const MAX_LOOKUP_PAGES = 20;

/** Tìm tài khoản theo tên đăng nhập đúng từng chữ (`q` của API là chuỗi con không phân biệt hoa thường). */
export async function findUserNamed(username: string, signal?: AbortSignal): Promise<UserRecord | null> {
  for (let page = 0; page < MAX_LOOKUP_PAGES; page += 1) {
    const result = await apiFetch<Page<UserRecord>>(withQuery("/api/users", { q: username, size: 100, page }), { signal });
    const exact = result.items.find((item) => item.username === username);
    if (exact) return exact;
    if (page + 1 >= result.totalPages) break;
  }
  return null;
}
