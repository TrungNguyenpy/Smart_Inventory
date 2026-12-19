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

async function tokenFor(account: Account): Promise<string> {
  const response = await call("POST", "/api/auth/login", undefined, { username: account.username, password: account.password });
  return ((await response.json()) as { accessToken: string }).accessToken;
}

async function idOf(response: Response): Promise<number> {
  return ((await response.json()) as { id: number }).id;
}

export type SeededDocuments = {
  skuId: number;
  code: string;
  receiptId: number;
  issueId: number;
  wasteId: number;
  reversedReceiptId: number;
  postedReversalId: number;
  pendingReceiptId: number;
  pendingReversalId: number;
  cancelledReversalId: number;
  stocktakeId: number;
  openStocktakeId: number;
};

/**
 * Đủ mọi loại phiếu, tạo qua API thật (database dùng một lần), mỗi lần gọi dùng SKU mới:
 * nhập (lô N-1 cận hạn), xuất, hủy; đảo đã duyệt, đảo đang chờ, đảo đã hủy; kiểm kê đã duyệt và kiểm kê đang mở.
 */
export async function seedDocuments(): Promise<SeededDocuments> {
  const owner = await asOwner();
  const manager = await tokenFor(await createAccount("MANAGER"));
  const staff = await tokenFor(await createAccount("STAFF"));
  const tag = randomBytes(4).toString("hex").toUpperCase();

  const createSku = async (code: string) => {
    const response = await call("POST", "/api/skus", owner, { code, name: `Hàng ${code}`, baseUnit: "ml", trackExpiry: true });
    const sku = (await response.json()) as { id: number; units: { id: number; factor: number }[] };
    return { id: sku.id, unitId: sku.units.find((unit) => unit.factor === 1)!.id };
  };
  const receive = async (sku: { id: number; unitId: number }, lotCode: string, quantity: number, days = 60) =>
    idOf(await call("POST", "/api/receipts", owner, {
      requestId: randomUUID(),
      confirmLargeQuantity: true,
      lines: [{ skuId: sku.id, unitId: sku.unitId, enteredQty: quantity, lotCode, expiryDate: dateFromToday(days), unitCost: 29 }],
    }));
  const requestReversal = async (documentId: number) =>
    idOf(await call("POST", "/api/reversals", manager, { requestId: randomUUID(), documentId, reason: "Nhập nhầm phiếu" }));

  const code = `DOC-${tag}`;
  const sku = await createSku(code);
  const receiptId = await receive(sku, "N-1", 5000, 3);
  const issueId = await idOf(await call("POST", "/api/issues", owner, {
    requestId: randomUUID(),
    lines: [{ skuId: sku.id, unitId: sku.unitId, enteredQty: 1000 }],
  }));
  const lots = (await (await call("GET", `/api/inventory/lots?skuId=${sku.id}`, owner)).json()) as { items: { lotId: number }[] };
  const wasteId = await idOf(await call("POST", "/api/wastes", owner, {
    requestId: randomUUID(),
    reason: "Đổ vỡ khi bốc xếp",
    lines: [{ skuId: sku.id, unitId: sku.unitId, enteredQty: 200, lotId: lots.items[0]!.lotId }],
  }));

  const reversedReceiptId = await receive(sku, "N-2", 3000);
  const postedReversalId = await requestReversal(reversedReceiptId);
  await call("POST", `/api/reversals/${postedReversalId}/approve`, owner, { requestId: randomUUID(), reason: "Đã đối chiếu" });
  const pendingReceiptId = await receive(sku, "N-3", 1000);
  const pendingReversalId = await requestReversal(pendingReceiptId);
  const cancelledReversalId = await requestReversal(await receive(sku, "N-4", 500));
  await call("POST", `/api/documents/${cancelledReversalId}/cancel`, manager, { reason: "Yêu cầu gửi nhầm" });

  // Kiểm kê sau các lần đảo: đợt đã duyệt chặn đảo những phiếu ghi sổ trước lúc đếm.
  const openCount = async (skuId: number) =>
    idOf(await call("POST", "/api/stocktakes", owner, { requestId: randomUUID(), reason: "Kiểm kê thử", skuIds: [skuId] }));
  const stocktakeId = await openCount(sku.id);
  const view = (await (await call("GET", `/api/stocktakes/${stocktakeId}?size=100`, owner)).json()) as {
    lines: { items: { lot: { id: number; code: string }; currentQty: number }[] };
  };
  for (const line of view.lines.items) {
    // Chỉ lô N-1 đếm thiếu 10 ml, nên phiếu kiểm kê có đúng một biến động.
    await call("POST", `/api/stocktakes/${stocktakeId}/counts`, staff, {
      requestId: randomUUID(),
      lotId: line.lot.id,
      unitId: sku.unitId,
      enteredQty: line.lot.code === "N-1" ? line.currentQty - 10 : line.currentQty,
      note: "Đếm thử nghiệm",
    });
  }
  await call("POST", `/api/stocktakes/${stocktakeId}/approve`, owner, { requestId: randomUUID(), reason: "Chốt kiểm kê" });

  const other = await createSku(`DOC-${tag}-B`);
  await receive(other, "B-1", 100);
  const openStocktakeId = await openCount(other.id);

  return {
    skuId: sku.id, code, receiptId, issueId, wasteId, reversedReceiptId, postedReversalId,
    pendingReceiptId, pendingReversalId, cancelledReversalId, stocktakeId, openStocktakeId,
  };
}

export type SeededAlerts = { category: string; tag: string; outId: number; lowId: number; nearId: number; riskId: number; reorderId: number; codes: Record<"out" | "low" | "near" | "risk" | "reorder", string> };

/**
 * Cảnh báo qua API thật (database dùng một lần), mỗi lần gọi dùng nhóm hàng mới. Mỗi SKU tạo đúng một loại:
 * hết hàng, dưới tối thiểu, cận hạn, nguy cơ hết hạn (mức tiêu thụ tay 1.000/ngày, lô 100.000 hạn 30 ngày) và cần đặt hàng
 * (mức tiêu thụ tay 1.000/ngày, giao hàng 3 ngày, tồn 2.000). Không tạo được loại hết hạn: API không nhận lô đã quá hạn
 * và E2E không đổi được đồng hồ của Backend.
 */
export async function seedAlerts(): Promise<SeededAlerts> {
  const token = await asOwner();
  const tag = randomBytes(4).toString("hex").toUpperCase();
  const category = `Cảnh báo ${tag}`;
  const make = async (suffix: string, extra: Record<string, unknown>) => {
    const response = await call("POST", "/api/skus", token, { code: `ALT-${tag}-${suffix}`, name: `Hàng ${suffix} ${tag}`, category, baseUnit: "ml", ...extra });
    return (await response.json()) as { id: number; units: { id: number; factor: number }[] };
  };
  const out = await make("OUT", { trackExpiry: false, minStock: 1000 });
  const low = await make("LOW", { trackExpiry: false, minStock: 50_000 });
  const near = await make("NEAR", { trackExpiry: true, minStock: 0 });
  const risk = await make("RISK", { trackExpiry: true, minStock: 0, manualDailyUsage: 1000, leadTimeDays: 3 });
  const reorder = await make("REORDER", { trackExpiry: false, minStock: 0, manualDailyUsage: 1000, leadTimeDays: 3 });
  const base = (sku: { units: { id: number; factor: number }[] }) => sku.units.find((unit) => unit.factor === 1)!.id;
  await call("POST", "/api/receipts", token, {
    requestId: randomUUID(),
    confirmLargeQuantity: true,
    lines: [
      { skuId: low.id, unitId: base(low), enteredQty: 20_000, unitCost: 10 },
      { skuId: near.id, unitId: base(near), enteredQty: 10_000, lotCode: "ALT-GAN", expiryDate: dateFromToday(3), unitCost: 10 },
      { skuId: risk.id, unitId: base(risk), enteredQty: 100_000, lotCode: "ALT-XA", expiryDate: dateFromToday(30), unitCost: 10 },
      { skuId: reorder.id, unitId: base(reorder), enteredQty: 2000, unitCost: 10 },
    ],
  });
  const code = (suffix: string) => `ALT-${tag}-${suffix}`;
  return {
    category, tag, outId: out.id, lowId: low.id, nearId: near.id, riskId: risk.id, reorderId: reorder.id,
    codes: { out: code("OUT"), low: code("LOW"), near: code("NEAR"), risk: code("RISK"), reorder: code("REORDER") },
  };
}

export type SeededSupplier = { id: number; name: string; leadTimeDays: number | null; active: boolean };

/** Tên nhà cung cấp không trùng giữa các lần chạy (tên là khóa duy nhất của Backend). */
export function uniqueSupplierName(prefix = "NCC thử"): string {
  return `${prefix} ${randomBytes(4).toString("hex").toUpperCase()}`;
}

export async function createSupplier(name: string, leadTimeDays: number | null = null): Promise<SeededSupplier> {
  const response = await call("POST", "/api/suppliers", await asOwner(), { name, leadTimeDays });
  return (await response.json()) as SeededSupplier;
}

/** Sửa thẳng qua Backend, mô phỏng người khác sửa trong lúc form đang mở. */
export async function updateSupplier(id: number, payload: { name: string; leadTimeDays: number | null }): Promise<void> {
  await call("PUT", `/api/suppliers/${id}`, await asOwner(), payload);
}

export async function readSupplier(id: number): Promise<SeededSupplier> {
  const response = await call("GET", `/api/suppliers/${id}`, await asOwner());
  return (await response.json()) as SeededSupplier;
}

/** Đổi vai trò của tài khoản do test tạo (không bao giờ dùng cho OWNER bootstrap). */
export async function changeRole(id: number, role: Role): Promise<void> {
  await call("PUT", `/api/users/${id}/role`, await asOwner(), { role });
}

export async function setSupplierActive(id: number, active: boolean): Promise<void> {
  await call("POST", `/api/suppliers/${id}/${active ? "activate" : "deactivate"}`, await asOwner());
}

export type SeededSku = {
  id: number;
  code: string;
  name: string;
  category: string | null;
  baseUnit: "g" | "ml" | "piece";
  trackExpiry: boolean;
  minStock: number;
  supplierId: number | null;
  leadTimeDays: number | null;
  reviewDays: number;
  safetyDays: number;
  expiryWarnDays: number;
  shelfLifeDays: number | null;
  manualDailyUsage: number | null;
  orderPackQty: number | null;
  moqQty: number | null;
  active: boolean;
};

/** Mã SKU không trùng giữa các lần chạy (mã là khóa duy nhất của Backend); đã ở dạng chuẩn (viết hoa). */
export function uniqueSkuCode(prefix = "E2E"): string {
  return `${prefix}-${randomBytes(4).toString("hex").toUpperCase()}`;
}

export async function createSku(payload: { code: string; name: string; baseUnit?: "g" | "ml" | "piece"; trackExpiry?: boolean } & Partial<Omit<SeededSku, "id" | "active" | "baseUnit" | "trackExpiry" | "code" | "name">>): Promise<SeededSku> {
  const response = await call("POST", "/api/skus", await asOwner(), { baseUnit: "ml", trackExpiry: true, minStock: 0, ...payload });
  return (await response.json()) as SeededSku;
}

export async function readSku(id: number): Promise<SeededSku> {
  const response = await call("GET", `/api/skus/${id}`, await asOwner());
  return (await response.json()) as SeededSku;
}

/** Sửa thẳng qua Backend (PUT đủ 12 trường), mô phỏng người khác sửa trong lúc form đang mở. */
export async function updateSku(id: number, changes: Partial<SeededSku>): Promise<void> {
  const current = await readSku(id);
  const { name, category, minStock, supplierId, leadTimeDays, reviewDays, safetyDays, expiryWarnDays, shelfLifeDays, manualDailyUsage, orderPackQty, moqQty } = { ...current, ...changes };
  await call("PUT", `/api/skus/${id}`, await asOwner(), { name, category, minStock, supplierId, leadTimeDays, reviewDays, safetyDays, expiryWarnDays, shelfLifeDays, manualDailyUsage, orderPackQty, moqQty });
}

export async function setSkuActive(id: number, active: boolean): Promise<void> {
  await call("POST", `/api/skus/${id}/${active ? "activate" : "deactivate"}`, await asOwner());
}

export type SeededUnit = { id: number; code: string; factor: number };

/** Thêm đơn vị quy đổi thẳng qua Backend (chuẩn bị dữ liệu). */
export async function addSkuUnit(skuId: number, code: string, factor: number): Promise<void> {
  await call("POST", `/api/skus/${skuId}/units`, await asOwner(), { code, factor });
}

/** Như `addSkuUnit` nhưng hệ số là chuỗi số nguyên nguyên văn, để tạo hệ số lớn hơn `Number.MAX_SAFE_INTEGER`. */
export async function addSkuUnitRaw(skuId: number, code: string, factorLiteral: string): Promise<void> {
  const response = await fetch(`${env.backendUrl}/api/skus/${skuId}/units`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await asOwner()}`, "Content-Type": "application/json" },
    body: `{"code":${JSON.stringify(code)},"factor":${factorLiteral}}`,
  });
  if (!response.ok) throw new Error(`Chuẩn bị dữ liệu thất bại: POST /api/skus/${skuId}/units -> ${response.status}`);
}

export async function readSkuUnits(skuId: number): Promise<SeededUnit[]> {
  const response = await call("GET", `/api/skus/${skuId}/units`, await asOwner());
  return (await response.json()) as SeededUnit[];
}

// ---------------------------------------------------------------- người dùng (đợt 4.3d)

export type SeededUser = { id: number; username: string; fullName: string; role: Role; active: boolean };

/** OWNER thứ hai do test tạo. Test tự hạ quyền dùng tài khoản này, không bao giờ dùng OWNER khởi tạo của môi trường. */
export async function createOwnerAccount(): Promise<Account> {
  const username = randomUsername("web-owner");
  const password = randomPassword();
  const fullName = "Chủ sở hữu thử nghiệm";
  const response = await call("POST", "/api/users", await asOwner(), { username, fullName, role: "OWNER", password });
  const { id } = (await response.json()) as { id: number };
  return { id, username, password, fullName, role: "OWNER" };
}

export async function readUser(id: number): Promise<SeededUser> {
  const response = await call("GET", `/api/users/${id}`, await asOwner());
  return (await response.json()) as SeededUser;
}

/** Tìm đúng tên đăng nhập; không thấy thì `null`. */
export async function findUser(username: string): Promise<SeededUser | null> {
  const response = await call("GET", `/api/users?q=${encodeURIComponent(username)}&size=100`, await asOwner());
  const page = (await response.json()) as { items: SeededUser[] };
  return page.items.find((item) => item.username === username) ?? null;
}

export async function setAccountActive(id: number, active: boolean): Promise<void> {
  await call("POST", `/api/users/${id}/${active ? "activate" : "deactivate"}`, await asOwner());
}

/** Mã trạng thái khi đăng nhập thẳng vào Backend. Không ném lỗi: test cần thấy cả 401. */
export async function loginStatus(username: string, password: string): Promise<number> {
  const response = await fetch(`${env.backendUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  return response.status;
}

/** Tạo SKU bằng thân JSON nguyên văn, cho giá trị vượt `Number.MAX_SAFE_INTEGER` (đợt 4.4a). */
export async function createSkuRaw(bodyLiteral: string): Promise<number> {
  const response = await fetch(`${env.backendUrl}/api/skus`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await asOwner()}`, "Content-Type": "application/json" },
    body: bodyLiteral,
  });
  if (!response.ok) throw new Error(`Chuẩn bị dữ liệu thất bại: POST /api/skus -> ${response.status}`);
  return ((await response.json()) as { id: number }).id;
}

// ---------------------------------------------------------------- nhập kho (đợt 4.4b)

/** Số phiếu RECEIPT có dòng của SKU này. */
export async function countReceipts(skuId: number): Promise<number> {
  const response = await call("GET", `/api/documents?type=RECEIPT&skuId=${skuId}&size=100`, await asOwner());
  return ((await response.json()) as { totalItems: number }).totalItems;
}

/** Nhập thẳng qua Backend, để tạo lịch sử trước khi kiểm tra trên giao diện. */
export async function receiveDirect(skuId: number, unitId: number, quantity: number, lotCode?: string, unitCost?: number): Promise<void> {
  await call("POST", "/api/receipts", await asOwner(), {
    requestId: randomUUID(),
    confirmLargeQuantity: true,
    lines: [{ skuId, unitId, enteredQty: quantity, lotCode, unitCost }],
  });
}

/** Thân phản hồi nguyên văn (không `JSON.parse`), để so đúng từng chữ số. */
export async function readRaw(path: string): Promise<string> {
  return (await call("GET", path, await asOwner())).text();
}

// ---------------------------------------------------------------- tồn đầu kỳ (đợt 4.4c)

/** Số phiếu OPENING **đang ghi sổ** (POSTED) có dòng của SKU này; phiếu đã đảo hoặc đã hủy không tính. */
export async function countOpenings(skuId: number, status = "POSTED"): Promise<number> {
  const response = await call("GET", `/api/documents?type=OPENING&status=${status}&skuId=${skuId}&size=100`, await asOwner());
  return ((await response.json()) as { totalItems: number }).totalItems;
}

/** Ghi tồn đầu thẳng qua Backend; trả về ID phiếu. */
export async function openDirect(skuId: number, unitId: number, quantity: number, lotCode?: string, unitCost?: number): Promise<number> {
  return idOf(await call("POST", "/api/openings", await asOwner(), { requestId: randomUUID(), lines: [{ skuId, unitId, enteredQty: quantity, lotCode, unitCost }] }));
}

/** Tạo yêu cầu đảo rồi duyệt (OWNER): phiếu gốc thành REVERSED. */
export async function reverseDirect(documentId: number): Promise<void> {
  const owner = await asOwner();
  const manager = await tokenFor(await createAccount("MANAGER"));
  const request = await idOf(await call("POST", "/api/reversals", manager, { requestId: randomUUID(), documentId, reason: "Nhập nhầm tồn đầu" }));
  await call("POST", `/api/reversals/${request}/approve`, owner, { requestId: randomUUID(), reason: "Đã đối chiếu" });
}

/** Mã trạng thái khi tài khoản này gọi thẳng Backend `POST /api/openings` (không ném lỗi theo mã). */
export async function openingStatusAs(account: Account, skuId: number, unitId: number): Promise<number> {
  const token = await tokenFor(account);
  const response = await fetch(`${env.backendUrl}/api/openings`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ requestId: randomUUID(), lines: [{ skuId, unitId, enteredQty: 1 }] }),
  });
  return response.status;
}

// ---------------------------------------------------------------- xuất kho (đợt 4.4d)

/** Số phiếu ISSUE có dòng của SKU này (mọi trạng thái). */
export async function countIssues(skuId: number): Promise<number> {
  const response = await call("GET", `/api/documents?type=ISSUE&skuId=${skuId}&size=100`, await asOwner());
  return ((await response.json()) as { totalItems: number }).totalItems;
}

/**
 * Nhập một lô thẳng qua Backend với số lượng là **chữ số nguyên văn** (không qua `Number`), có hạn và thời điểm nghiệp vụ tùy chọn.
 */
export async function receiveLot(skuId: number, unitId: number, quantityLiteral: string, lotCode: string, expiryDate?: string, occurredAt?: string): Promise<void> {
  const body =
    `{"requestId":${JSON.stringify(randomUUID())},"confirmLargeQuantity":true` +
    (occurredAt ? `,"occurredAt":${JSON.stringify(occurredAt)}` : "") +
    `,"lines":[{"skuId":${skuId},"unitId":${unitId},"enteredQty":${quantityLiteral},"lotCode":${JSON.stringify(lotCode)}` +
    (expiryDate ? `,"expiryDate":${JSON.stringify(expiryDate)}` : "") +
    "}]}";
  const response = await fetch(`${env.backendUrl}/api/receipts`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await asOwner()}`, "Content-Type": "application/json" },
    body,
  });
  if (!response.ok) throw new Error(`Chuẩn bị dữ liệu thất bại: POST /api/receipts -> ${response.status}`);
}

export type SeededLot = { lotId: number; lotCode: string; quantity: number | string };

/** Các lô của SKU, theo thứ tự Backend trả. `quantity` đọc bằng `JSON.parse` nên chỉ dùng để lấy `lotId`. */
export async function readLots(skuId: number): Promise<SeededLot[]> {
  const response = await call("GET", `/api/inventory/lots?skuId=${skuId}&size=100`, await asOwner());
  return ((await response.json()) as { items: SeededLot[] }).items;
}

/** Xuất thẳng qua Backend (OWNER); `lotId` + `reason` là chỉ định lô. Trả về ID phiếu. */
export async function issueDirect(skuId: number, unitId: number, quantity: number, lot?: { lotId: number; reason: string }): Promise<number> {
  return idOf(
    await call("POST", "/api/issues", await asOwner(), {
      requestId: randomUUID(),
      lines: [{ skuId, unitId, enteredQty: quantity, lotId: lot?.lotId, fefoOverrideReason: lot?.reason }],
    }),
  );
}

/** Mã trạng thái khi tài khoản này gọi thẳng Backend `POST /api/issues` có chỉ định lô (không ném lỗi theo mã). */
export async function issueWithLotStatusAs(account: Account, skuId: number, unitId: number, lotId: number): Promise<number> {
  const token = await tokenFor(account);
  const response = await fetch(`${env.backendUrl}/api/issues`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ requestId: randomUUID(), lines: [{ skuId, unitId, enteredQty: 1, lotId, fefoOverrideReason: "Thử quyền" }] }),
  });
  return response.status;
}

// ---------------------------------------------------------------- hủy hàng (đợt 4.4e)

/** Số phiếu WASTE có dòng của SKU này (mọi trạng thái). */
export async function countWastes(skuId: number): Promise<number> {
  const response = await call("GET", `/api/documents?type=WASTE&skuId=${skuId}&size=100`, await asOwner());
  return ((await response.json()) as { totalItems: number }).totalItems;
}

/** Hủy thẳng qua Backend (OWNER). Trả về ID phiếu. */
export async function wasteDirect(skuId: number, unitId: number, quantity: number, lotId: number, reason = "Hủy kiểm thử"): Promise<number> {
  return idOf(
    await call("POST", "/api/wastes", await asOwner(), {
      requestId: randomUUID(),
      reason,
      lines: [{ skuId, unitId, enteredQty: quantity, lotId }],
    }),
  );
}

/** Gọi thẳng `POST /api/wastes` với thân tùy ý (OWNER); trả về mã trạng thái và mã lỗi, không ném lỗi theo mã. */
export async function wasteRaw(body: unknown): Promise<{ status: number; code: string | null }> {
  return rawPost("/api/wastes", body);
}

/** Như `wasteRaw` nhưng cho `POST /api/issues`: dùng để đối chứng lô hết hạn không xuất được. */
export async function issueRaw(body: unknown): Promise<{ status: number; code: string | null }> {
  return rawPost("/api/issues", body);
}

async function rawPost(path: string, body: unknown): Promise<{ status: number; code: string | null }> {
  const response = await fetch(`${env.backendUrl}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await asOwner()}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let code: string | null = null;
  try {
    code = (JSON.parse(text) as { code?: string }).code ?? null;
  } catch {
    // Thân không phải JSON: chỉ cần mã trạng thái.
  }
  return { status: response.status, code };
}

const vietnamDay = (instant: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(instant);

/**
 * Tạo lô **đã hết hạn** theo múi giờ Asia/Ho_Chi_Minh mà không phụ thuộc giờ chạy: nhập lùi 47 giờ (trong giới hạn 48 giờ của OWNER)
 * với hạn dùng = ngày Việt Nam của chính thời điểm đó. Lúc nhập lô chưa hết hạn (hạn không nhỏ hơn ngày nghiệp vụ);
 * từ 47 giờ sau, ngày hiện tại luôn lớn hơn ít nhất một ngày nên lô hết hạn, kể cả chạy sát nửa đêm (cả hai ngày cùng tính từ một mốc).
 */
export async function receiveExpiredLot(skuId: number, unitId: number, quantity: number, lotCode: string): Promise<void> {
  const instant = Date.now() - 47 * 3_600_000;
  await receiveLot(skuId, unitId, String(quantity), lotCode, vietnamDay(instant), new Date(instant).toISOString());
}

/** Nhập một phiếu gồm `count` lô nhỏ (mỗi lô 1 đơn vị gốc, mã `<prefix>-1`…`<prefix>-<count>`), để kiểm danh sách lô quá 100. */
export async function receiveManyLots(skuId: number, unitId: number, count: number, prefix: string, expiryDate: string): Promise<void> {
  const lines = Array.from({ length: count }, (_, i) => ({ skuId, unitId, enteredQty: 1, lotCode: `${prefix}-${i + 1}`, expiryDate }));
  await call("POST", "/api/receipts", await asOwner(), { requestId: randomUUID(), confirmLargeQuantity: true, lines });
}

// ---------------------------------------------------------------- hủy phiếu nháp (đợt 4.5a)

async function raw(method: string, path: string, token: string, body?: unknown): Promise<Response> {
  return fetch(`${env.backendUrl}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** SKU có hạn dùng và một lô còn tồn (tạo qua API thật); trả về ID SKU, đơn vị gốc và phiếu nhập. */
export async function seedReceivedSku(prefix: string, quantity = 5000): Promise<{ skuId: number; unitId: number; receiptId: number; code: string }> {
  const owner = await asOwner();
  const code = uniqueSkuCode(prefix);
  const sku = (await (await call("POST", "/api/skus", owner, { code, name: `Hủy nháp ${code}`, baseUnit: "ml", trackExpiry: true })).json()) as {
    id: number;
    units: { id: number; factor: number }[];
  };
  const unitId = sku.units.find((unit) => unit.factor === 1)!.id;
  const receiptId = await idOf(
    await call("POST", "/api/receipts", owner, {
      requestId: randomUUID(),
      confirmLargeQuantity: true,
      lines: [{ skuId: sku.id, unitId, enteredQty: quantity, lotCode: "H-1", expiryDate: dateFromToday(60), unitCost: 10 }],
    }),
  );
  return { skuId: sku.id, unitId, receiptId, code };
}

/** Tạo yêu cầu đảo bằng tài khoản này (OWNER/MANAGER); trả về ID phiếu đảo DRAFT. */
export async function requestReversalAs(account: Account, documentId: number, reason = "Nhập nhầm phiếu"): Promise<number> {
  return idOf(await call("POST", "/api/reversals", await tokenFor(account), { requestId: randomUUID(), documentId, reason }));
}

/** Duyệt yêu cầu đảo bằng OWNER (khác người yêu cầu). */
export async function approveReversalAsOwner(reversalId: number): Promise<void> {
  await call("POST", `/api/reversals/${reversalId}/approve`, await asOwner(), { requestId: randomUUID(), reason: "Đã đối chiếu" });
}

/** Mở đợt kiểm kê bằng OWNER; trả về mã trạng thái và ID (nếu tạo được). */
export async function openStocktakeDirect(skuIds: number[]): Promise<{ status: number; id: number | null; code: string | null }> {
  const response = await raw("POST", "/api/stocktakes", await asOwner(), { requestId: randomUUID(), reason: "Kiểm kê thử", skuIds });
  const body = (await response.json()) as { id?: number; code?: string };
  return { status: response.status, id: body.id ?? null, code: body.code ?? null };
}

/** Đếm một lô của đợt bằng tài khoản này (đếm đúng bằng tồn hệ thống). */
export async function countFirstLot(account: Account, stocktakeId: number, unitId: number): Promise<void> {
  const token = await tokenFor(account);
  const view = (await (await call("GET", `/api/stocktakes/${stocktakeId}?size=100`, token)).json()) as { lines: { items: { lot: { id: number }; currentQty: number }[] } };
  const line = view.lines.items[0]!;
  await call("POST", `/api/stocktakes/${stocktakeId}/counts`, token, { requestId: randomUUID(), lotId: line.lot.id, unitId, enteredQty: line.currentQty });
}

/** Số bản ghi đếm của đợt (lịch sử). */
export async function stocktakeCountTotal(stocktakeId: number): Promise<number> {
  const response = await call("GET", `/api/stocktakes/${stocktakeId}/counts?size=100`, await asOwner());
  return ((await response.json()) as { totalItems: number }).totalItems;
}

export type DocumentState = { status: string; reversal: { id: number; status: string } | null; decision: { action: string; reason: string | null } | null };

/** Trạng thái hiện tại của phiếu theo Backend. */
export async function documentState(id: number): Promise<DocumentState> {
  const response = await call("GET", `/api/documents/${id}`, await asOwner());
  return (await response.json()) as DocumentState;
}

/** Mã trạng thái khi tài khoản này (hoặc OWNER nếu bỏ trống) gọi thẳng `POST /api/documents/{id}/cancel`. */
export async function cancelStatusAs(account: Account | null, id: number, reason = "Hủy kiểm thử"): Promise<number> {
  const token = account ? await tokenFor(account) : await asOwner();
  return (await raw("POST", `/api/documents/${id}/cancel`, token, { reason })).status;
}

/** Số audit `CANCEL` của phiếu. */
export async function cancelAuditCount(id: number): Promise<number> {
  const response = await call("GET", `/api/audit-logs?entityType=document&entityId=${id}&action=CANCEL&size=100`, await asOwner());
  return ((await response.json()) as { totalItems: number }).totalItems;
}

/** Mã trạng thái khi OWNER duyệt yêu cầu đảo (không ném lỗi theo mã). */
export async function approveStatusAsOwner(reversalId: number): Promise<number> {
  return (await raw("POST", `/api/reversals/${reversalId}/approve`, await asOwner(), { requestId: randomUUID(), reason: "Đã đối chiếu" })).status;
}

// ---------------------------------------------------------------- đảo phiếu (đợt 4.5b)

/** Tổng tồn các lô của SKU (số nhỏ trong E2E nên `JSON.parse` giữ đúng). */
export async function onHand(skuId: number): Promise<number> {
  return (await readLots(skuId)).reduce((sum, lot) => sum + Number(lot.quantity), 0);
}

export type ReversibleKind = "RECEIPT" | "OPENING" | "ISSUE" | "WASTE";
export type SeededReversible = { skuId: number; unitId: number; code: string; documentId: number; kind: ReversibleKind; before: number; effect: number };

/**
 * Một phiếu `kind` đã ghi sổ trên SKU mới (đã có phiếu nhập 5000 ở lô H-1). `before` là tồn ngay sau khi tạo phiếu,
 * `effect` là thay đổi tồn mà việc đảo phiếu sẽ gây ra (do Backend; test đối chiếu với tồn thật, web không tính).
 */
export async function seedReversible(kind: ReversibleKind, prefix: string): Promise<SeededReversible> {
  const stock = await seedReceivedSku(prefix, 5000);
  const owner = await asOwner();
  let documentId = stock.receiptId;
  let effect = -5000;
  if (kind === "OPENING") {
    documentId = await idOf(
      await call("POST", "/api/openings", owner, {
        requestId: randomUUID(),
        lines: [{ skuId: stock.skuId, unitId: stock.unitId, enteredQty: 300, lotCode: "O-1", expiryDate: dateFromToday(90), unitCost: 10 }],
      }),
    );
    effect = -300;
  } else if (kind === "ISSUE") {
    documentId = await issueDirect(stock.skuId, stock.unitId, 100);
    effect = 100;
  } else if (kind === "WASTE") {
    const lot = (await readLots(stock.skuId))[0]!;
    documentId = await wasteDirect(stock.skuId, stock.unitId, 50, lot.lotId);
    effect = 50;
  }
  return { skuId: stock.skuId, unitId: stock.unitId, code: stock.code, documentId, kind, before: await onHand(stock.skuId), effect };
}

/** Xuất thêm để lô của phiếu gốc không còn đủ cho việc đảo. */
export async function drainStock(skuId: number, unitId: number, quantity: number): Promise<void> {
  await issueDirect(skuId, unitId, quantity);
}

export type RawResult = { status: number; code: string | null; id: number | null; replayed: boolean };

async function rawResult(response: Response): Promise<RawResult> {
  const body = (await response.json().catch(() => ({}))) as { code?: string; id?: number };
  return { status: response.status, code: body.code ?? null, id: body.id ?? null, replayed: response.headers.get("idempotent-replayed") === "true" };
}

/** Gọi thẳng `POST /api/reversals` (account `null` là OWNER); không ném lỗi theo mã. */
export async function requestReversalRaw(account: Account | null, documentId: number, requestId: string = randomUUID(), reason = "Nhập nhầm phiếu"): Promise<RawResult> {
  const token = account ? await tokenFor(account) : await asOwner();
  return rawResult(await raw("POST", "/api/reversals", token, { requestId, documentId, reason }));
}

/** Gọi thẳng `POST /api/reversals/{id}/approve` (account `null` là OWNER); không ném lỗi theo mã. */
export async function approveReversalRaw(account: Account | null, reversalId: number, requestId: string = randomUUID()): Promise<RawResult> {
  const token = account ? await tokenFor(account) : await asOwner();
  return rawResult(await raw("POST", `/api/reversals/${reversalId}/approve`, token, { requestId, reason: "Đã đối chiếu" }));
}

/** Số audit của phiếu theo hành động (`APPROVE`, `REQUEST_REVERSAL`...). */
export async function auditCount(documentId: number, action: string): Promise<number> {
  const response = await call("GET", `/api/audit-logs?entityType=document&entityId=${documentId}&action=${action}&size=100`, await asOwner());
  return ((await response.json()) as { totalItems: number }).totalItems;
}

/** Số phiếu đảo mọi trạng thái tham chiếu phiếu gốc này: dựa vào `reversal` của Backend và danh sách phiếu đảo theo SKU không có, nên đọc từ phiếu gốc. */
export async function reversalOf(documentId: number): Promise<{ id: number; status: string } | null> {
  return (await documentState(documentId)).reversal;
}

// ---------------------------------------------------------------- tạo đợt kiểm kê (đợt 4.5c)

export type StockedSku = { skuId: number; unitId: number; code: string };

/**
 * Tạo `count` SKU (mã `<prefix>-001`...) qua Backend thật, mỗi SKU có `lots` lô còn tồn (10 đơn vị gốc mỗi lô, còn hạn 60 ngày).
 * Mỗi lô là một phiếu nhập chung cho mọi SKU (tối đa 200 dòng một phiếu).
 */
export async function seedStockedSkus(prefix: string, count: number, lots = 1): Promise<StockedSku[]> {
  const owner = await asOwner();
  const skus: StockedSku[] = [];
  for (let index = 1; index <= count; index += 1) {
    const code = `${prefix}-${String(index).padStart(3, "0")}`;
    const sku = (await (await call("POST", "/api/skus", owner, { code, name: `Kiểm kê ${code}`, baseUnit: "ml", trackExpiry: true })).json()) as {
      id: number;
      units: { id: number; factor: number }[];
    };
    skus.push({ skuId: sku.id, unitId: sku.units.find((unit) => unit.factor === 1)!.id, code });
  }
  for (let lot = 1; lot <= lots; lot += 1) {
    for (let from = 0; from < skus.length; from += 200) {
      const lines = skus.slice(from, from + 200).map((sku) => ({ skuId: sku.skuId, unitId: sku.unitId, enteredQty: 10, lotCode: `L${lot}`, expiryDate: dateFromToday(60) }));
      await call("POST", "/api/receipts", owner, { requestId: randomUUID(), confirmLargeQuantity: true, lines });
    }
  }
  return skus;
}

/** Trạng thái, tổng số dòng và tập SKU của đợt kiểm kê, đọc đủ mọi trang dòng từ Backend (không dựa vào trang đầu). */
export async function stocktakeScope(stocktakeId: number): Promise<{ status: string; lineTotal: number; skuIds: number[] }> {
  const owner = await asOwner();
  const skuIds = new Set<number>();
  let status = "";
  let lineTotal = 0;
  for (let page = 0; ; page += 1) {
    const view = (await (await call("GET", `/api/stocktakes/${stocktakeId}?size=100&page=${page}`, owner)).json()) as {
      status: string;
      lines: { items: { sku: { id: number } }[]; totalItems: number; totalPages: number };
    };
    status = view.status;
    lineTotal = view.lines.totalItems;
    for (const line of view.lines.items) skuIds.add(line.sku.id);
    if (page + 1 >= view.lines.totalPages) break;
  }
  return { status, lineTotal, skuIds: [...skuIds].sort((a, b) => a - b) };
}

/** ID các đợt kiểm kê đang kiểm (`DRAFT`) do tài khoản này tạo. */
export async function draftStocktakeIds(account: Account): Promise<number[]> {
  const response = await call("GET", `/api/documents?type=STOCKTAKE&status=DRAFT&createdBy=${account.id}&size=100`, await asOwner());
  return ((await response.json()) as { items: { id: number }[] }).items.map((item) => item.id);
}

/** Gọi thẳng `POST /api/stocktakes` (account `null` là OWNER); không ném lỗi theo mã. */
export async function createStocktakeRaw(account: Account | null, skuIds: number[], requestId: string = randomUUID(), reason = "Kiểm kê thử"): Promise<RawResult> {
  const token = account ? await tokenFor(account) : await asOwner();
  return rawResult(await raw("POST", "/api/stocktakes", token, { requestId, reason, skuIds }));
}

// ---------------------------------------------------------------- đếm kiểm kê (đợt 4.5d)

/** Ngày `yyyy-MM-dd` (giờ Việt Nam) cách hôm nay `days` ngày, để nhập thêm lô sau khi mở đợt. */
export function futureDate(days: number): string {
  return dateFromToday(days);
}

/** Gọi thẳng `POST /api/stocktakes/{id}/counts` (account `null` là OWNER); không ném lỗi theo mã. */
export async function countRaw(account: Account | null, stocktakeId: number, lotId: number, unitId: number, qty: number, requestId: string = randomUUID(), note?: string): Promise<RawResult> {
  const token = account ? await tokenFor(account) : await asOwner();
  return rawResult(await raw("POST", `/api/stocktakes/${stocktakeId}/counts`, token, { requestId, lotId, unitId, enteredQty: qty, ...(note ? { note } : {}) }));
}

export type StocktakeLineData = { lotId: number; skuCode: string; lotCode: string; systemQty: number; countedQty: number | null; countCount: number };

/** Mọi dòng của đợt, đọc đủ các trang từ Backend (đối chiếu với những gì giao diện hiện). */
export async function readStocktakeLines(stocktakeId: number): Promise<StocktakeLineData[]> {
  const owner = await asOwner();
  const out: StocktakeLineData[] = [];
  for (let page = 0; ; page += 1) {
    const view = (await (await call("GET", `/api/stocktakes/${stocktakeId}?size=100&page=${page}`, owner)).json()) as {
      lines: { items: { lot: { id: number; code: string }; sku: { code: string }; systemQty: number; countedQty: number | null; countCount: number }[]; totalPages: number };
    };
    for (const line of view.lines.items) out.push({ lotId: line.lot.id, skuCode: line.sku.code, lotCode: line.lot.code, systemQty: line.systemQty, countedQty: line.countedQty, countCount: line.countCount });
    if (page + 1 >= view.lines.totalPages) break;
  }
  return out;
}

/** Tổng lô còn tồn nhưng chưa có dòng, và số lô Backend trả về trong phần cắt. */
export async function readUnlisted(stocktakeId: number): Promise<{ total: number; shown: { lotId: number; skuCode: string }[] }> {
  const view = (await (await call("GET", `/api/stocktakes/${stocktakeId}?size=1`, await asOwner())).json()) as {
    unlistedTotal: number;
    unlistedLots: { sku: { code: string }; lot: { id: number } }[];
  };
  return { total: view.unlistedTotal, shown: view.unlistedLots.map((item) => ({ lotId: item.lot.id, skuCode: item.sku.code })) };
}

/** Lịch sử đếm của một lô, mới nhất trước. */
export async function readCountHistory(stocktakeId: number, lotId: number): Promise<{ countedQty: number; superseded: boolean; countedBy: number }[]> {
  const body = (await (await call("GET", `/api/stocktakes/${stocktakeId}/counts?lotId=${lotId}&size=100`, await asOwner())).json()) as {
    items: { countedQty: number; superseded: boolean; countedBy: { id: number } }[];
  };
  return body.items.map((item) => ({ countedQty: item.countedQty, superseded: item.superseded, countedBy: item.countedBy.id }));
}

/** ID đơn vị theo mã của một SKU (để đếm bằng đơn vị quy đổi). */
export async function unitIdOf(skuId: number, code: string): Promise<number> {
  const units = (await (await call("GET", `/api/skus/${skuId}/units`, await asOwner())).json()) as { id: number; code: string }[];
  // Backend chuẩn hóa mã đơn vị (SkuPolicy.normalizeUnitCode), nên so không phân biệt hoa thường và báo lỗi rõ khi không thấy.
  const found = units.find((unit) => unit.code.toLowerCase() === code.toLowerCase());
  if (!found) throw new Error(`Không thấy đơn vị "${code}" của SKU ${skuId}; có: ${units.map((unit) => unit.code).join(", ")}`);
  return found.id;
}

// ---------------------------------------------------------------- duyệt kiểm kê (đợt 4.5e)

export type ApproveRawResult = RawResult & { adjustments: { skuCode: string; systemQty: number; countedQty: number; delta: number; preQty: number | null; driftQty: number | null }[] | null };

/** Gọi thẳng `POST /api/stocktakes/{id}/approve` (account `null` là OWNER); không ném lỗi theo mã. Đọc cả `adjustments` của phản hồi 200. */
export async function approveStocktakeRaw(account: Account | null, stocktakeId: number, requestId: string = randomUUID(), reason = "Duyệt kiểm thử"): Promise<ApproveRawResult> {
  const token = account ? await tokenFor(account) : await asOwner();
  const response = await raw("POST", `/api/stocktakes/${stocktakeId}/approve`, token, { requestId, reason });
  const text = await response.text();
  const body = (text ? JSON.parse(text) : {}) as { code?: string; id?: number; adjustments?: { sku: { code: string }; systemQty: number; countedQty: number; delta: number; preQty: number | null; driftQty: number | null }[] };
  return {
    status: response.status,
    code: body.code ?? null,
    id: body.id ?? null,
    replayed: response.headers.get("idempotent-replayed") === "true",
    adjustments: body.adjustments ? body.adjustments.map((item) => ({ skuCode: item.sku.code, systemQty: item.systemQty, countedQty: item.countedQty, delta: item.delta, preQty: item.preQty, driftQty: item.driftQty })) : null,
  };
}

/** Trạng thái và tóm tắt duyệt của đợt theo Backend (null khi chưa ghi sổ). */
export async function stocktakeApproval(stocktakeId: number): Promise<{ status: string; adjusted: number | null; reason: string | null }> {
  const view = (await (await call("GET", `/api/stocktakes/${stocktakeId}?size=1`, await asOwner())).json()) as { status: string; approval: { reason: string | null; summary: { adjusted: number } } | null };
  return { status: view.status, adjusted: view.approval?.summary.adjusted ?? null, reason: view.approval?.reason ?? null };
}

/** Số dòng có chênh lệch theo tóm tắt toàn đợt của Backend. */
export async function stocktakeVarianceTotal(stocktakeId: number): Promise<number> {
  const view = (await (await call("GET", `/api/stocktakes/${stocktakeId}?size=1`, await asOwner())).json()) as { summary: { withVariance: number } };
  return view.summary.withVariance;
}

/** Nhập thêm vào lô đã có với thời điểm nghiệp vụ trong quá khứ (sau khi đã đếm): tạo biến động hồi tố trên SKU. */
export async function receiveBackdated(skuId: number, unitId: number, quantity: number, lotCode: string, hoursAgo: number): Promise<void> {
  await receiveLot(skuId, unitId, String(quantity), lotCode, dateFromToday(60), new Date(Date.now() - hoursAgo * 3_600_000).toISOString());
}

export type StocktakeLineDetail = { lotId: number; lotCode: string; systemQty: number | null; countedQty: number | null; variance: number | null; currentQty: number };

/** Dòng của đợt đúng như Backend trả: `systemQty` và `variance` là null cho tới khi dòng được đếm lần đầu (tồn hệ thống chỉ chụp lúc đếm); `currentQty` luôn là tồn hiện tại. */
export async function readStocktakeLineDetails(stocktakeId: number): Promise<StocktakeLineDetail[]> {
  const owner = await asOwner();
  const out: StocktakeLineDetail[] = [];
  for (let page = 0; ; page += 1) {
    const view = (await (await call("GET", `/api/stocktakes/${stocktakeId}?size=100&page=${page}`, owner)).json()) as {
      lines: {
        items: { lot: { id: number; code: string }; systemQty: number | null; countedQty: number | null; variance: number | null; currentQty: number }[];
        totalPages: number;
      };
    };
    for (const line of view.lines.items) out.push({ lotId: line.lot.id, lotCode: line.lot.code, systemQty: line.systemQty, countedQty: line.countedQty, variance: line.variance, currentQty: line.currentQty });
    if (page + 1 >= view.lines.totalPages) break;
  }
  return out;
}

// ---------------------------------------------------------------- tích hợp và đóng 4.5 (đợt 4.5f)

/**
 * Đọc JSON mà không làm tròn số nguyên: các khóa số nguyên của sổ cái và kiểm kê được bọc thành chuỗi TRƯỚC khi `JSON.parse`
 * (số vượt 2^53 sẽ bị `JSON.parse` làm tròn). Chỉ dùng trong E2E để đối chiếu; web có bộ giải mã riêng (`exact-decode`).
 */
const EXACT_INTEGER_KEYS = ["id", "lotId", "skuId", "documentId", "entityId", "quantity", "qtyDelta", "systemQty", "countedQty", "variance", "currentQty"];
const EXACT_PATTERN = new RegExp(`("(?:${EXACT_INTEGER_KEYS.join("|")})"\\s*:\\s*)(-?\\d+)(?=\\s*[,}\\]])`, "g");

function parseExact<T>(text: string): T {
  return JSON.parse(text.replace(EXACT_PATTERN, '$1"$2"')) as T;
}

/** Đọc đủ mọi trang (size 100) của một API danh sách, trả về `items` với số nguyên ở dạng chuỗi. */
async function readAllPages(path: string, itemsOf: (page: Record<string, unknown>) => unknown[], totalPagesOf: (page: Record<string, unknown>) => number): Promise<Record<string, unknown>[]> {
  const token = await asOwner();
  const out: Record<string, unknown>[] = [];
  const joiner = path.includes("?") ? "&" : "?";
  for (let page = 0; page < 1000; page += 1) {
    const response = await call("GET", `${path}${joiner}page=${page}&size=100`, token);
    const body = parseExact<Record<string, unknown>>(await response.text());
    const items = itemsOf(body) as Record<string, unknown>[];
    out.push(...items);
    if (items.length === 0 || page + 1 >= totalPagesOf(body)) break;
  }
  return out;
}

export type LedgerMovement = { id: string; documentId: string; skuId: string; lotId: string; qtyDelta: bigint };
export type LedgerLot = { lotId: string; skuId: string; code: string; quantity: bigint };
export type LedgerSnapshot = { movements: Map<string, LedgerMovement>; lots: Map<string, LedgerLot> };

/** Ảnh chụp sổ cái của các SKU: mọi biến động và mọi lô, KỂ CẢ lô đã hết tồn (`hasStock=false`), đọc đủ mọi trang, số nguyên chính xác (BigInt). */
export async function ledgerSnapshot(skuIds: number[]): Promise<LedgerSnapshot> {
  const movements = new Map<string, LedgerMovement>();
  const lots = new Map<string, LedgerLot>();
  const pageInfo = (body: Record<string, unknown>) => Number(body.totalPages ?? 1);
  for (const skuId of skuIds) {
    for (const item of await readAllPages(`/api/inventory/movements?skuId=${skuId}`, (b) => b.items as unknown[], pageInfo)) {
      const id = String(item.id);
      movements.set(id, { id, documentId: String(item.documentId), skuId: String(item.skuId), lotId: String(item.lotId), qtyDelta: BigInt(String(item.qtyDelta)) });
    }
    for (const item of await readAllPages(`/api/inventory/lots?skuId=${skuId}&hasStock=false`, (b) => b.items as unknown[], pageInfo)) {
      const lotId = String(item.lotId);
      lots.set(lotId, { lotId, skuId: String(item.skuId), code: String(item.lotCode), quantity: BigInt(String(item.quantity)) });
    }
  }
  return { movements, lots };
}

/** Vi phạm bất biến trong MỘT ảnh chụp: tồn lô khác tổng biến động của lô, tồn âm, biến động trỏ tới lô không có trong ảnh. Rỗng là đạt. */
export function ledgerProblems(snapshot: LedgerSnapshot): string[] {
  const problems: string[] = [];
  const sums = new Map<string, bigint>();
  for (const movement of snapshot.movements.values()) {
    sums.set(movement.lotId, (sums.get(movement.lotId) ?? 0n) + movement.qtyDelta);
    if (!snapshot.lots.has(movement.lotId)) problems.push(`biến động ${movement.id} trỏ tới lô ${movement.lotId} không có trong ảnh chụp`);
  }
  for (const lot of snapshot.lots.values()) {
    const sum = sums.get(lot.lotId) ?? 0n;
    if (lot.quantity !== sum) problems.push(`lô ${lot.lotId} (${lot.code}): tồn ${lot.quantity} khác tổng biến động ${sum}`);
    if (lot.quantity < 0n) problems.push(`lô ${lot.lotId} (${lot.code}): tồn âm ${lot.quantity}`);
  }
  return problems;
}

/** So hai ảnh chụp theo ID: biến động cũ phải còn nguyên (cùng chứng từ, lô, SKU, số lượng); trả về biến động mới thêm. */
export function ledgerChanges(before: LedgerSnapshot, after: LedgerSnapshot): { lost: string[]; altered: string[]; added: LedgerMovement[] } {
  const lost: string[] = [];
  const altered: string[] = [];
  for (const [id, old] of before.movements) {
    const now = after.movements.get(id);
    if (!now) lost.push(id);
    else if (now.documentId !== old.documentId || now.lotId !== old.lotId || now.skuId !== old.skuId || now.qtyDelta !== old.qtyDelta) altered.push(id);
  }
  const added = [...after.movements.values()].filter((movement) => !before.movements.has(movement.id));
  return { lost, altered, added };
}

/** Số audit của phiếu theo từng hành động (mọi hành động, không chỉ một loại), đọc đủ mọi trang. */
export async function auditActions(documentId: number): Promise<Record<string, number>> {
  const items = await readAllPages(`/api/audit-logs?entityType=document&entityId=${documentId}`, (b) => b.items as unknown[], (b) => Number(b.totalPages ?? 1));
  const counts: Record<string, number> = {};
  for (const item of items) counts[String(item.action)] = (counts[String(item.action)] ?? 0) + 1;
  return counts;
}

export type ExactStocktakeLine = { lotId: number; lotCode: string; systemQty: bigint | null; countedQty: bigint | null; variance: bigint | null; currentQty: bigint };

/** Dòng của đợt với số nguyên chính xác (BigInt): `systemQty` và `variance` là null cho tới lần đếm đầu của dòng. */
export async function readStocktakeLinesExact(stocktakeId: number): Promise<ExactStocktakeLine[]> {
  const items = await readAllPages(`/api/stocktakes/${stocktakeId}?`, (b) => (b.lines as { items: unknown[] }).items, (b) => Number((b.lines as { totalPages: number }).totalPages ?? 1));
  const big = (value: unknown) => (value === null || value === undefined ? null : BigInt(String(value)));
  return items.map((line) => ({
    lotId: Number((line.lot as { id: string }).id),
    lotCode: (line.lot as { code: string }).code,
    systemQty: big(line.systemQty),
    countedQty: big(line.countedQty),
    variance: big(line.variance),
    currentQty: BigInt(String(line.currentQty)),
  }));
}

/** Tạo đơn vị quy đổi hệ số lớn và trả về ID đơn vị đó (hệ số là chuỗi số nguyên nguyên văn, Backend chỉ yêu cầu factor >= 2). */
export async function addBigUnit(skuId: number, code: string, factorLiteral: string): Promise<number> {
  await addSkuUnitRaw(skuId, code, factorLiteral);
  return unitIdOf(skuId, code);
}

// ---------------------------------------------------------------- gợi ý nhập, đơn đã đặt, nhật ký (đợt 4.6)

export type SeededOrder = { id: number; status: string; expectedDate: string; orderedQty: number; receivedQty: number; remainingQty: number; sku: { id: number; code: string } };

/** Tạo đơn đã đặt thẳng qua Backend (OWNER, hoặc `account`); không ném lỗi theo mã. `date` là `yyyy-MM-dd`. */
export async function createOrderRaw(skuId: number, unitId: number, quantity: number, date: string, requestId: string = randomUUID(), account: Account | null = null): Promise<RawResult> {
  const token = account ? await tokenFor(account) : await asOwner();
  return rawResult(await raw("POST", "/api/expected-orders", token, { requestId, skuId, unitId, enteredQty: quantity, expectedDate: date }));
}

/** Tạo đơn và trả về ID (ném lỗi nếu Backend từ chối). */
export async function createOrder(skuId: number, unitId: number, quantity: number, date: string): Promise<number> {
  const result = await createOrderRaw(skuId, unitId, quantity, date);
  if (result.status !== 201 || result.id === null) throw new Error(`Chuẩn bị dữ liệu thất bại: tạo đơn đã đặt -> ${result.status}`);
  return result.id;
}

export async function readOrder(id: number): Promise<SeededOrder> {
  return (await (await call("GET", `/api/expected-orders/${id}`, await asOwner())).json()) as SeededOrder;
}

/** Số đơn của SKU theo trạng thái. */
export async function countOrders(skuId: number, status = "OPEN"): Promise<number> {
  const response = await call("GET", `/api/expected-orders?skuId=${skuId}&status=${status}&size=100`, await asOwner());
  return ((await response.json()) as { totalItems: number }).totalItems;
}

/** Số dòng nhật ký của một đơn theo hành động (`EXPECTED_ORDER_CREATE`, `EXPECTED_ORDER_CLOSE`...). */
export async function orderAuditCount(orderId: number, action: string): Promise<number> {
  const response = await call("GET", `/api/audit-logs?entityType=expected_order&entityId=${orderId}&action=${action}&size=100`, await asOwner());
  return ((await response.json()) as { totalItems: number }).totalItems;
}

/** Nhập hàng thẳng qua Backend, gắn vào một đơn đã đặt. Trả về mã trạng thái. */
export async function receiveForOrder(skuId: number, unitId: number, quantity: number, orderId: number, expiryDate?: string): Promise<number> {
  const response = await raw("POST", "/api/receipts", await asOwner(), {
    requestId: randomUUID(),
    confirmLargeQuantity: true,
    lines: [{ skuId, unitId, enteredQty: quantity, expiryDate, expectedOrderId: orderId }],
  });
  return response.status;
}
