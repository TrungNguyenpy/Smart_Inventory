import type { Role } from "@/lib/auth";
import type { Stock } from "@/lib/inventory";
import { ApiError } from "@/lib/problem";
import { stringifyExact } from "@/lib/exact-json";

/**
 * Tạo đợt kiểm kê (đợt 4.5c, docs/70). Backend quyết định mọi điều kiện nghiệp vụ (SKU bận, hết tồn, số dòng, quyền);
 * web chỉ kiểm độ dài, giới hạn số SKU và hiển thị nguyên văn lỗi.
 */

/** Giới hạn của Backend (`docs/28` mục 5.6): 1-200 SKU mỗi đợt, tối đa 2000 dòng (lô còn tồn). */
export const MAX_SKUS = 200;
export const MAX_STOCKTAKE_LINES = 2000;
export const STOCKTAKE_REASON_MIN = 3;
export const STOCKTAKE_REASON_MAX = 200;

/** OWNER và MANAGER (Backend: `actors.requireRole`). STAFF xem được danh sách nhưng không tạo đợt. */
export const canCreateStocktake = (role: Role): boolean => role === "OWNER" || role === "MANAGER";

/** SKU đã chọn. `lotCount` là số lô còn tồn do Backend trả ở thời điểm chọn (chỉ để hiển thị tham khảo). */
export type SelectedSku = { skuId: number; code: string; name: string; active: boolean; lotCount: number };

/** Nội dung nháp: danh sách SKU và lý do (docs/70 C10). */
export type StocktakeData = { skus: SelectedSku[]; reason: string };

export const emptyStocktake = (): StocktakeData => ({ skus: [], reason: "" });

export const toSelected = (stock: Pick<Stock, "skuId" | "code" | "name" | "active" | "lotCount">): SelectedSku => ({
  skuId: stock.skuId,
  code: stock.code,
  name: stock.name,
  active: stock.active,
  lotCount: stock.lotCount,
});

export function reasonProblem(reason: string): string | undefined {
  const length = reason.trim().length;
  if (length === 0) return "Bắt buộc nhập lý do";
  if (length < STOCKTAKE_REASON_MIN) return `Lý do tối thiểu ${STOCKTAKE_REASON_MIN} ký tự`;
  if (length > STOCKTAKE_REASON_MAX) return `Lý do tối đa ${STOCKTAKE_REASON_MAX} ký tự`;
  return undefined;
}

export function scopeProblem(skus: SelectedSku[]): string | undefined {
  if (skus.length === 0) return "Chọn ít nhất một SKU";
  if (skus.length > MAX_SKUS) return `Tối đa ${MAX_SKUS} SKU mỗi đợt (đã chọn ${skus.length})`;
  return undefined;
}

/** Tổng cộng nguyên văn `lotCount` Backend trả. Chỉ để hiển thị: số dòng thật do Backend tính khi tạo đợt (C7). */
export const totalLots = (skus: SelectedSku[]): number => skus.reduce((sum, sku) => sum + sku.lotCount, 0);

export const exceedsLineLimit = (skus: SelectedSku[]): boolean => totalLots(skus) > MAX_STOCKTAKE_LINES;

export type StocktakePayload = { reason: string; skuIds: number[] };

/** `skuIds` giữ thứ tự chọn. ID đã được `apiFetch` chặn nếu vượt số nguyên an toàn nên ở đây không bao giờ làm tròn. */
export const stocktakePayload = (data: StocktakeData): StocktakePayload => ({ reason: data.reason.trim(), skuIds: data.skus.map((sku) => sku.skuId) });

/** Chuỗi thân request đúng một lần dựng; gửi lại dùng lại chính chuỗi này (cùng `requestId`). */
export const stocktakeBody = (payload: StocktakePayload) => (requestId: string): string => stringifyExact({ requestId, ...payload });

/** Mảng ID trong `extensions` của lỗi (đã qua bộ giải mã ID an toàn). Phần tử không phải số nguyên an toàn bị bỏ. */
export function idsOf(error: ApiError | null, key: "skuIds" | "stocktakeIds"): number[] {
  const value = error?.extensions[key];
  return Array.isArray(value) ? value.filter((item): item is number => typeof item === "number" && Number.isSafeInteger(item)) : [];
}

export type SkuMark = "busy" | "empty";

/** SKU bị Backend nêu tên trong lỗi: `STOCKTAKE_SKU_BUSY` (bận) và `EMPTY_SCOPE` (hết tồn). */
export function marksOf(error: ApiError | null): Map<number, SkuMark> {
  const marks = new Map<number, SkuMark>();
  if (!error) return marks;
  const mark = error.code === "STOCKTAKE_SKU_BUSY" ? "busy" : error.code === "EMPTY_SCOPE" ? "empty" : null;
  if (mark) for (const id of idsOf(error, "skuIds")) marks.set(id, mark);
  return marks;
}

export type StocktakeErrors = { reason?: string; scope?: string; bySku: Record<number, string>; general: ApiError | null };

/** Chia lỗi 422 của Backend: `reason`, `skuIds`, `skuIds[i]` (theo chỉ số trong thân đã gửi); còn lại là lỗi chung. */
export function splitStocktakeErrors(error: ApiError | null, sentSkuIds: number[]): StocktakeErrors {
  const out: StocktakeErrors = { bySku: {}, general: null };
  if (!error) return out;
  if (error.code !== "VALIDATION_FAILED" || error.errors.length === 0) return { ...out, general: error };
  let unmapped = false;
  for (const item of error.errors) {
    const index = /^skuIds\[(\d+)\]$/.exec(item.field);
    const id = index ? sentSkuIds[Number(index[1])] : undefined;
    if (item.field === "reason") out.reason = out.reason ? `${out.reason}; ${item.message}` : item.message;
    else if (item.field === "skuIds") out.scope = out.scope ? `${out.scope}; ${item.message}` : item.message;
    else if (id !== undefined) out.bySku[id] = out.bySku[id] ? `${out.bySku[id]}; ${item.message}` : item.message;
    else unmapped = true;
  }
  return { ...out, general: unmapped ? error : null };
}

/** Tóm tắt thân đã gửi (đối soát). Đọc bằng `JSON.parse`: `skuIds` đã là số nguyên an toàn từ lúc dựng thân. */
export function sentSummary(body: string): { reason: string; skuIds: number[] } | null {
  try {
    const parsed = JSON.parse(body) as { reason?: unknown; skuIds?: unknown };
    if (typeof parsed.reason !== "string" || !Array.isArray(parsed.skuIds)) return null;
    return { reason: parsed.reason, skuIds: parsed.skuIds.filter((id): id is number => typeof id === "number") };
  } catch {
    return null;
  }
}
