import type { Role } from "./auth";
import type { Quantity } from "./exact-decode";
import type { BaseUnit } from "./format";
import { INVENTORY_KEY, withQuery } from "./inventory";
import { apiFetch } from "./api";
import type { Page } from "./page";

/** Kiểu trả về của `GET /api/alerts` (docs/28 mục 6.2). Số lượng theo đơn vị gốc. */
export type AlertType = "OUT_OF_STOCK" | "EXPIRED" | "LOW_STOCK" | "NEAR_EXPIRY" | "EXPIRY_RISK" | "REORDER";

export type Alert = {
  type: AlertType;
  sku: { id: number; code: string; name: string; baseUnit: BaseUnit; active: boolean };
  availableQty: Quantity;
  minStock: Quantity;
  lot: { id: number; code: string } | null;
  qty: Quantity | null;
  expiryDate: string | null;
  daysLeft: number | null;
  wasteRiskQty: Quantity | null;
};

/** Thứ tự hiển thị trùng thứ tự sắp xếp của Backend. */
export const ALERT_TYPES: readonly AlertType[] = ["OUT_OF_STOCK", "EXPIRED", "LOW_STOCK", "NEAR_EXPIRY", "EXPIRY_RISK", "REORDER"];

export const ALERT_LABELS: Record<AlertType, string> = {
  OUT_OF_STOCK: "Hết hàng",
  EXPIRED: "Hết hạn",
  LOW_STOCK: "Dưới tối thiểu",
  NEAR_EXPIRY: "Cận hạn",
  EXPIRY_RISK: "Nguy cơ hết hạn",
  REORDER: "Cần đặt hàng",
};

export const ALERT_TONES = {
  OUT_OF_STOCK: "danger",
  EXPIRED: "danger",
  LOW_STOCK: "warning",
  NEAR_EXPIRY: "warning",
  EXPIRY_RISK: "info",
  REORDER: "info",
} as const;

/** Một dòng cảnh báo là một SKU hay một lô: quyết định đơn vị đếm, không cộng chéo giữa các loại. */
export const ALERT_UNITS: Record<AlertType, "SKU" | "lô"> = {
  OUT_OF_STOCK: "SKU",
  EXPIRED: "lô",
  LOW_STOCK: "SKU",
  NEAR_EXPIRY: "lô",
  EXPIRY_RISK: "lô",
  REORDER: "SKU",
};

export const ALERT_DESCRIPTIONS: Record<AlertType, string> = {
  OUT_OF_STOCK: "Tồn khả dụng bằng 0.",
  EXPIRED: "Lô đã quá hạn dùng mà vẫn còn tồn.",
  LOW_STOCK: "Tồn khả dụng còn dưới mức tối thiểu.",
  NEAR_EXPIRY: "Lô còn tồn và sắp đến hạn dùng.",
  EXPIRY_RISK: "Lượng ước tính không dùng kịp trước hạn, theo mức tiêu thụ. Chỉ là ước tính.",
  REORDER: "Tồn dự kiến chạm điểm đặt hàng. Mở dòng để xem công thức chi tiết ở Gợi ý nhập.",
};

/** Theo docs/28 mục 6.2: `REORDER` chỉ OWNER, MANAGER. Ẩn trên giao diện chỉ để tiện dùng; Backend vẫn kiểm. */
export function canSeeAlertType(role: Role, type: AlertType): boolean {
  return type !== "REORDER" || role === "OWNER" || role === "MANAGER";
}

export function alertTypesFor(role: Role): AlertType[] {
  return ALERT_TYPES.filter((type) => canSeeAlertType(role, type));
}

export function isAlertType(value: string): value is AlertType {
  return (ALERT_TYPES as readonly string[]).includes(value);
}

/** Số cảnh báo của một loại do Backend đếm (`totalItems`), không đếm ở trình duyệt. */
export async function fetchAlertCount(type: AlertType, signal?: AbortSignal): Promise<number> {
  const result = await apiFetch<Page<Alert>>(withQuery("/api/alerts", { type, size: 1 }), { signal });
  return result.totalItems;
}

export const alertCountKey = (type: AlertType) => [INVENTORY_KEY, "alerts", "count", type] as const;

/** Tải cảnh báo là thao tác đọc theo yêu cầu: không tự tải lại khi focus hoặc có mạng lại, không polling. */
export const NO_AUTO_REFRESH = { refetchOnWindowFocus: false, refetchOnReconnect: false, refetchInterval: false } as const;
