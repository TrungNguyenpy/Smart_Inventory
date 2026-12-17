import type { QueryClient } from "@tanstack/react-query";
import { apiFetch } from "./api";
import { CATALOG_KEY } from "./catalog";
import { canonicalDecimal } from "./form/text";
import { baseUnitLabel, formatQuantity, formatWithUnit, type BaseUnit } from "./format";
import { INVENTORY_KEY, withQuery } from "./inventory";
import type { Page } from "./page";
import { ApiError, toApiError } from "./problem";
import { emitSessionSignal, sessionEpoch, StaleSessionError } from "./session-events";

/** SKU danh mục (đợt 4.3b). Khóa riêng, không dùng chung với `["inventory", ...]` (docs/43 mục 10). */
export const skuKey = (id: number) => [CATALOG_KEY, "sku", id] as const;
export const SKU_LISTS_KEY = [CATALOG_KEY, "skus"] as const;

export type SkuUnit = { id: number; code: string; factor: number };

export type SkuDetail = {
  id: number;
  code: string;
  name: string;
  category: string | null;
  baseUnit: BaseUnit;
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
  createdAt: string;
  units: SkuUnit[];
};

export type SkuListItem = {
  id: number;
  code: string;
  name: string;
  category: string | null;
  baseUnit: BaseUnit;
  trackExpiry: boolean;
  minStock: number;
  supplierId: number | null;
  active: boolean;
};

/** 12 trường PUT được phép sửa. `code`, `baseUnit`, `trackExpiry` không bao giờ nằm trong đây. */
export type SkuPayload = {
  name: string;
  category: string | null;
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
};

export type CreateSkuPayload = SkuPayload & { code: string; baseUnit: BaseUnit; trackExpiry: boolean };

export const toSkuPayload = (sku: SkuDetail): SkuPayload => ({
  name: sku.name,
  category: sku.category,
  minStock: sku.minStock,
  supplierId: sku.supplierId,
  leadTimeDays: sku.leadTimeDays,
  reviewDays: sku.reviewDays,
  safetyDays: sku.safetyDays,
  expiryWarnDays: sku.expiryWarnDays,
  shelfLifeDays: sku.shelfLifeDays,
  manualDailyUsage: sku.manualDailyUsage,
  orderPackQty: sku.orderPackQty,
  moqQty: sku.moqQty,
});

export const PAYLOAD_FIELDS = [
  "name",
  "category",
  "minStock",
  "supplierId",
  "leadTimeDays",
  "reviewDays",
  "safetyDays",
  "expiryWarnDays",
  "shelfLifeDays",
  "manualDailyUsage",
  "orderPackQty",
  "moqQty",
] as const satisfies readonly (keyof SkuPayload)[];

export const samePayload = (a: SkuPayload, b: SkuPayload): boolean => PAYLOAD_FIELDS.every((field) => a[field] === b[field]);

// ---------------------------------------------------------------- độ chính xác của số (docs/45 mục 13, B5)

/**
 * Bốn trường số mà JavaScript có thể làm mất chữ số: `Long` (đến 9,2 × 10^18) và thập phân đến 18 chữ số của Backend
 * rộng hơn 15 chữ số mà `Number` giữ đúng. Chỉ đọc được từ văn bản JSON gốc, vì `response.json()` đã làm tròn.
 */
export const NUMBER_FIELDS = ["minStock", "orderPackQty", "moqQty", "manualDailyUsage"] as const;
export type NumberField = (typeof NUMBER_FIELDS)[number];

const NUMBER_LABELS: Record<NumberField, string> = {
  minStock: "Tồn tối thiểu",
  orderPackQty: "Quy cách đặt hàng",
  moqQty: "Đặt tối thiểu (MOQ)",
  manualDailyUsage: "Mức tiêu thụ thủ công / ngày",
};
export const numberLabel = (field: NumberField): string => NUMBER_LABELS[field];

export type RawNumbers = Record<NumberField, string | null>;

/** Dạng chữ của số trong JSON gốc, hoặc `null` nếu trường là `null` hay vắng. Chuỗi trích nguyên văn, không qua `Number`. */
export function scanRawNumbers(text: string): RawNumbers {
  const out = {} as RawNumbers;
  for (const field of NUMBER_FIELDS) {
    // `"tên":` chỉ xuất hiện đúng một lần ở dạng khóa: trong chuỗi JSON dấu nháy luôn được thoát (`\"`).
    const match = new RegExp(`"${field}"\\s*:\\s*(null|-?[0-9][0-9.eE+-]*|"[^"]*")`).exec(text);
    const token = match?.[1];
    out[field] = token === undefined || token === "null" ? null : token;
  }
  return out;
}

/** `true` khi `Number` giữ đúng từng chữ số của số này, nên đọc rồi gửi lại không đổi giá trị. */
export function literalIsExact(field: NumberField, literal: string): boolean {
  if (field === "manualDailyUsage") {
    return /^\d+(\.\d+)?$/.test(literal) && canonicalDecimal(literal) === canonicalDecimal(String(Number(literal)));
  }
  return /^\d+$/.test(literal) && Number.isSafeInteger(Number(literal));
}

export type ExactSku = {
  sku: SkuDetail;
  /** Số nguyên văn từ JSON gốc: dùng để hiển thị đúng ngay cả khi `sku` đã bị làm tròn. */
  raw: RawNumbers;
  /** Trường không bảo đảm round-trip: chặn mọi PUT. */
  inexact: NumberField[];
  /** Hệ số của từng đơn vị (theo `id`) nguyên văn từ JSON gốc: hiển thị đúng cả khi `Number` đã làm tròn (docs/47). */
  unitFactors: Record<number, string>;
};

function build(sku: SkuDetail, raw: RawNumbers, unitFactors: Record<number, string>): ExactSku {
  const inexact = NUMBER_FIELDS.filter((field) => {
    const literal = raw[field];
    return literal !== null && !literalIsExact(field, literal);
  });
  return { sku, raw, inexact, unitFactors };
}

/**
 * Hệ số nguyên văn của từng đơn vị trong JSON gốc, theo `id` đơn vị. Mỗi phần tử `{"id":..,"code":"..","factor":..}`;
 * dấu nháy trong chuỗi JSON luôn được thoát nên mẫu này không khớp nhầm vào nội dung chuỗi.
 */
export function scanRawUnitFactors(text: string): Record<number, string> {
  const out: Record<number, string> = {};
  const pattern = /\{\s*"id"\s*:\s*(\d+)\s*,\s*"code"\s*:\s*"(?:[^"\\]|\\.)*"\s*,\s*"factor"\s*:\s*(-?[0-9][0-9.eE+-]*)\s*\}/g;
  for (const match of text.matchAll(pattern)) out[Number(match[1])] = match[2]!;
  return out;
}

export function exactFromText(text: string): ExactSku {
  return build(JSON.parse(text) as SkuDetail, scanRawNumbers(text), scanRawUnitFactors(text));
}

/** Hệ số của đơn vị dạng chữ: văn bản gốc nếu có, nếu không thì từ số đã phân tích. */
export function unitFactorText(exact: ExactSku, unit: SkuUnit): string {
  return exact.unitFactors[unit.id] ?? String(unit.factor);
}

/** Bản ghi vừa ghi thành công: giá trị chỉ có thể là số đã được kiểm trước khi gửi nên không cần văn bản gốc. */
export function exactFromParsed(sku: SkuDetail): ExactSku {
  const raw = {} as RawNumbers;
  for (const field of NUMBER_FIELDS) raw[field] = sku[field] === null ? null : String(sku[field]);
  return build(sku, raw, {});
}

/**
 * Đọc chi tiết SKU nhưng giữ văn bản JSON gốc để kiểm số (không sửa `apiFetch` dùng chung).
 * Xử lý phiên và lỗi giống `apiFetch`: 401 `UNAUTHENTICATED` và `SESSION_CHANGED` phát tín hiệu, phiên đã đổi thì bỏ kết quả.
 */
export async function fetchSkuExact(id: number, signal?: AbortSignal): Promise<ExactSku> {
  const startedIn = sessionEpoch();
  const discardIfStale = () => {
    if (startedIn !== sessionEpoch()) throw new StaleSessionError();
  };
  let response: Response;
  try {
    response = await fetch(`/api/skus/${id}`, { method: "GET", headers: { Accept: "application/json" }, cache: "no-store", credentials: "same-origin", signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(0, "NETWORK_ERROR", "Mất kết nối tới máy chủ web.");
  }
  discardIfStale();
  if (!response.ok) {
    const failure = await toApiError(response);
    discardIfStale();
    if (failure.status === 401 && failure.code === "UNAUTHENTICATED") emitSessionSignal("unauthenticated");
    if (failure.code === "SESSION_CHANGED") emitSessionSignal("changed");
    throw failure;
  }
  const text = await response.text();
  discardIfStale();
  return exactFromText(text);
}

/** Số nguyên của dòng danh sách: giá trị vượt phạm vi chính xác không được hiển thị như thể đúng. */
export function listQuantity(value: number, unit: BaseUnit): string {
  return Number.isSafeInteger(value) ? formatWithUnit(value, unit) : "Quá lớn";
}

/** Hiển thị theo số nguyên văn nếu có (đúng cả khi `Number` đã làm tròn). */
export function showNumber(exact: ExactSku, field: NumberField, unit?: BaseUnit): string {
  const literal = exact.raw[field];
  if (literal === null) return "—";
  if (field === "manualDailyUsage") return `${formatQuantity(canonicalDecimal(literal))}${unit ? ` ${baseUnitLabel(unit)}/ngày` : ""}`;
  return unit ? formatWithUnit(literal, unit) : formatQuantity(literal);
}

// ---------------------------------------------------------------- ghi và tra cứu

/** Sau khi ghi thành công: bản mới nhất vào cache chi tiết, danh sách tải lại khi mở, tồn kho/cảnh báo/chứng từ đọc cùng SKU. */
export function applySku(client: QueryClient, sku: SkuDetail): void {
  client.setQueryData(skuKey(sku.id), exactFromParsed(sku));
  void client.invalidateQueries({ queryKey: SKU_LISTS_KEY });
  void client.invalidateQueries({ queryKey: [INVENTORY_KEY] });
}

const MAX_LOOKUP_PAGES = 20;

/** Tìm SKU có mã đúng bằng `code` đã chuẩn hóa. `q` là chuỗi con của mã hoặc tên nên có thể trả nhiều dòng. */
export async function findSkuByCode(code: string, signal?: AbortSignal): Promise<SkuListItem | null> {
  for (let page = 0; page < MAX_LOOKUP_PAGES; page += 1) {
    const result = await apiFetch<Page<SkuListItem>>(withQuery("/api/skus", { q: code, size: 100, page }), { signal });
    const found = result.items.find((item) => item.code === code);
    if (found) return found;
    if (page + 1 >= result.totalPages) break;
  }
  return null;
}

/** Cùng quy tắc chuẩn hóa mã của Backend (`SkuPolicy`): cắt khoảng trắng, chữ hoa. */
export const normalizeSkuCode = (raw: string): string => raw.trim().toUpperCase();
export const SKU_CODE_PATTERN = /^[A-Z0-9][A-Z0-9._-]{1,39}$/;

// ---------------------------------------------------------------- đơn vị quy đổi (docs/47)

/** Cùng quy tắc chuẩn hóa mã đơn vị của Backend (`SkuPolicy.normalizeUnitCode`): cắt khoảng trắng, chữ thường. */
export const normalizeUnitCode = (raw: string): string => raw.trim().toLowerCase();
export const UNIT_CODE_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N}._ -]{0,19}$/u;
export const UNIT_CODE_MESSAGE = "1-20 ký tự chữ, số, '.', '_', '-' hoặc khoảng trắng, bắt đầu bằng chữ hoặc số";
export type AddUnitPayload = { code: string; factor: number };
