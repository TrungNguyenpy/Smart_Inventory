import type { Quantity } from "./exact-decode";
import type { BaseUnit } from "./format";
import type { Page } from "./page";
import { fetchExact } from "./raw-fetch";

/** Kiểu trả về của các API chỉ đọc dùng cho đợt 4.2a (docs/28 mục 4.3 và 6.1). */

export type Stock = {
  skuId: number;
  code: string;
  name: string;
  category: string | null;
  baseUnit: BaseUnit;
  active: boolean;
  trackExpiry: boolean;
  minStock: Quantity;
  quantity: Quantity;
  expiredQty: Quantity;
  nearExpiryQty: Quantity;
  availableQty: Quantity;
  lotCount: number;
  belowMin: boolean;
  nearestExpiryDate: string | null;
  nearestDaysLeft: number | null;
};

export type ExpiryStatus = "OK" | "NEAR" | "EXPIRED" | "NO_EXPIRY";

export type Lot = {
  lotId: number;
  lotCode: string;
  skuId: number;
  skuCode: string;
  skuName: string;
  active: boolean;
  baseUnit: BaseUnit;
  expiryDate: string | null;
  daysLeft: number | null;
  expiryStatus: ExpiryStatus;
  quantity: Quantity;
  /** Giá trên một đơn vị gốc. Backend luôn trả `null` cho STAFF. */
  unitCost: Quantity | null;
};

export type DocType = "OPENING" | "RECEIPT" | "ISSUE" | "WASTE" | "STOCKTAKE" | "REVERSAL";

export type Movement = {
  id: number;
  documentId: number;
  docType: DocType;
  skuId: number;
  lotId: number;
  lotCode: string;
  qtyDelta: Quantity;
  occurredAt: string;
  createdAt: string;
  createdBy: { id: number; fullName: string };
};

export type Sku = {
  id: number;
  code: string;
  name: string;
  category: string | null;
  baseUnit: BaseUnit;
  trackExpiry: boolean;
  minStock: number;
  expiryWarnDays: number;
  active: boolean;
  units: { id: number; code: string; factor: number }[];
};

export const DOC_TYPE_LABELS: Record<DocType, string> = {
  OPENING: "Tồn đầu",
  RECEIPT: "Nhập kho",
  ISSUE: "Xuất kho",
  WASTE: "Hủy hàng",
  STOCKTAKE: "Kiểm kê",
  REVERSAL: "Đảo phiếu",
};

export const EXPIRY_STATUS_LABELS: Record<ExpiryStatus, string> = {
  OK: "Còn hạn",
  NEAR: "Cận hạn",
  EXPIRED: "Hết hạn",
  NO_EXPIRY: "Không hạn",
};

export function options<K extends string>(labels: Record<K, string>): { value: K; label: string }[] {
  return (Object.keys(labels) as K[]).map((value) => ({ value, label: labels[value] }));
}

/** Khóa chung để nút "Làm mới" tải lại mọi dữ liệu tồn kho. */
export const INVENTORY_KEY = "inventory";

/** Tham số rỗng thì không gửi: Backend coi chuỗi rỗng là giá trị sai. */
export function withQuery(path: string, params: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  const text = query.toString();
  return text ? `${path}?${text}` : path;
}

/**
 * Số tổng của một SKU do Backend tính (không tự cộng lô ở trình duyệt). `/api/inventory/stock` không lọc theo `skuId`,
 * nên tìm theo mã rồi đối chiếu ID; mã này có thể là chuỗi con của mã khác nên phải đọc tiếp trang sau nếu chưa thấy.
 */
export async function fetchSkuStock(sku: { id: number; code: string }, signal?: AbortSignal): Promise<Stock | null> {
  for (let page = 0; ; page++) {
    const result = await fetchExact<Page<Stock>>(
      withQuery("/api/inventory/stock", { q: sku.code, hasStock: "false", page, size: 100 }),
      signal,
    );
    const found = result.items.find((item) => item.skuId === sku.id);
    if (found) return found;
    if (page + 1 >= result.totalPages) return null;
  }
}
