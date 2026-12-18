import type { Quantity } from "./exact-decode";

/**
 * Kiểu của `POST /api/issues/preview` (Backend `IssuePreview`, docs/60 mục 2). Số lượng, ID lô đã được giải mã chính xác
 * (4.4a); web chỉ hiển thị, không cộng, không nhân, không tự phân bổ FEFO.
 */
export type IssueAllocation = {
  /** Chỉ số dòng yêu cầu gốc: một dòng yêu cầu có thể thành nhiều dòng phân bổ. */
  index: number;
  skuId: number;
  skuCode: string;
  lotId: number;
  lotCode: string;
  expiryDate: string | null;
  unitId: number;
  unitCode: string;
  enteredQty: Quantity;
  factor: number;
  baseQty: Quantity;
  baseUnit: string;
  display: string;
  fefoOverride: boolean;
};

export type ShortageCode = "INSUFFICIENT_STOCK" | "INSUFFICIENT_STOCK_AT_TIME";

export type IssueShortage = {
  code: ShortageCode;
  skuId: number;
  skuCode: string;
  lotId: number | null;
  lotCode: string | null;
  requested: Quantity;
  availableAtTime: Quantity;
  availableNow: Quantity;
  baseUnit: string;
};

export type IssueCandidate = {
  skuId: number;
  lotId: number;
  lotCode: string;
  expiryDate: string | null;
  daysLeft: number | null;
  expired: boolean;
  currentQty: Quantity;
  availableAtTime: Quantity;
  /** 1 = xuất trước. `null`: lô không xuất được (hết hạn hoặc không có tồn tại thời điểm đó). */
  fefoRank: number | null;
};

export type IssuePreview = {
  occurredAt: string;
  feasible: boolean;
  lines: IssueAllocation[];
  shortages: IssueShortage[];
  candidates: IssueCandidate[];
  note: string;
};

export const SHORTAGE_TEXT: Record<ShortageCode, string> = {
  INSUFFICIENT_STOCK: "Tồn hiện tại không đủ",
  INSUFFICIENT_STOCK_AT_TIME: "Tồn hiện tại đủ nhưng tại thời điểm nghiệp vụ không đủ (có biến động sau thời điểm đó)",
};

/** Lô được phép chọn để ghi đè FEFO: chính là lô Backend xếp hạng FEFO. */
export const selectable = (candidate: IssueCandidate): boolean => candidate.fefoRank !== null && !candidate.expired;

/** Mục thiếu hàng trong thân lỗi 409; trả mảng rỗng nếu không đúng dạng. */
export function shortagesOf(extensions: Record<string, unknown>): IssueShortage[] {
  const items = extensions.items;
  return Array.isArray(items) ? (items as IssueShortage[]).filter((item) => typeof item?.code === "string" && item.code in SHORTAGE_TEXT) : [];
}
