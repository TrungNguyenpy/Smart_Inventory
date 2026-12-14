import { randomBytes, randomUUID } from "node:crypto";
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

/** Ngày theo giờ Việt Nam, cách hôm nay `days` ngày, dạng `yyyy-MM-dd`. */
function dateFromToday(days: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(Date.now() + days * 86_400_000);
}

export type SeededStock = {
  skuId: number;
  code: string;
  name: string;
  emptyCode: string;
  category: string;
  receiptId: number;
};

/**
 * Dữ liệu tồn kho tạo qua API thật (database dùng một lần): một SKU có hai lô và một lần xuất FEFO,
 * một SKU cùng nhóm chưa từng có tồn. Lô `GAN-HAN` còn 10.500 ml, lô `CON-HAN` còn 2.000 ml.
 */
export async function seedStock(): Promise<SeededStock> {
  const token = await asOwner();
  const tag = randomBytes(4).toString("hex").toUpperCase();
  const category = `Nhóm ${tag}`;
  const code = `WEB-${tag}`;
  const name = `Sữa thử ${tag}`;
  const createSku = async (skuCode: string, skuName: string) => {
    const response = await call("POST", "/api/skus", token, {
      code: skuCode,
      name: skuName,
      category,
      baseUnit: "ml",
      trackExpiry: true,
      minStock: 50_000,
    });
    return (await response.json()) as { id: number; units: { id: number; factor: number }[] };
  };

  const sku = await createSku(code, name);
  const emptyCode = `${code}-RONG`;
  await createSku(emptyCode, `Chưa nhập ${tag}`);
  const withBox = (await (await call("POST", `/api/skus/${sku.id}/units`, token, { code: "thung", factor: 12_000 })).json()) as {
    units: { id: number; factor: number }[];
  };
  const base = withBox.units.find((unit) => unit.factor === 1)!.id;
  const box = withBox.units.find((unit) => unit.factor === 12_000)!.id;

  const receipt = await call("POST", "/api/receipts", token, {
    requestId: randomUUID(),
    confirmLargeQuantity: true,
    lines: [
      { skuId: sku.id, unitId: base, enteredQty: 2000, lotCode: "CON-HAN", expiryDate: dateFromToday(60), unitCost: 29 },
      { skuId: sku.id, unitId: box, enteredQty: 1, lotCode: "GAN-HAN", expiryDate: dateFromToday(3), unitCost: 31.5 },
    ],
  });
  const receiptId = ((await receipt.json()) as { id: number }).id;
  await call("POST", "/api/issues", token, {
    requestId: randomUUID(),
    lines: [{ skuId: sku.id, unitId: base, enteredQty: 1500 }],
  });
  return { skuId: sku.id, code, name, emptyCode, category, receiptId };
}
