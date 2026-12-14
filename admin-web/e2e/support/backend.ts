import { randomBytes } from "node:crypto";
import { loadE2eEnv } from "./env";

/** Gọi thẳng Backend để chuẩn bị dữ liệu cho test. Luồng đang được kiểm thử thì đi qua giao diện web. */

export type Role = "OWNER" | "MANAGER" | "STAFF";
export type Account = { id: number; username: string; password: string; fullName: string; role: Role };

const env = loadE2eEnv();
let ownerToken: string | undefined;

export function randomPassword(): string {
  return `Pw-${randomBytes(12).toString("base64url")}`;
}

export function randomUsername(prefix: string): string {
  return `${prefix}-${randomBytes(4).toString("hex")}`;
}

async function call(method: string, path: string, token: string | undefined, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${env.backendUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  // Chỉ đưa method, đường dẫn và mã trạng thái vào lỗi: không in body hay token.
  if (!response.ok) throw new Error(`Chuẩn bị dữ liệu thất bại: ${method} ${path} -> ${response.status}`);
  return response;
}

async function asOwner(): Promise<string> {
  if (!ownerToken) {
    const response = await call("POST", "/api/auth/login", undefined, {
      username: env.ownerUsername,
      password: env.ownerPassword,
    });
    ownerToken = ((await response.json()) as { accessToken: string }).accessToken;
  }
  return ownerToken;
}

export function ownerCredentials(): { username: string; password: string } {
  return { username: env.ownerUsername, password: env.ownerPassword };
}

export async function createAccount(role: Exclude<Role, "OWNER">): Promise<Account> {
  const username = randomUsername(`web-${role.toLowerCase()}`);
  const password = randomPassword();
  const fullName = role === "MANAGER" ? "Quản lý thử nghiệm" : "Nhân viên thử nghiệm";
  const response = await call("POST", "/api/users", await asOwner(), { username, fullName, role, password });
  const { id } = (await response.json()) as { id: number };
  return { id, username, password, fullName, role };
}

export async function deactivateAccount(id: number): Promise<void> {
  await call("POST", `/api/users/${id}/deactivate`, await asOwner());
}
