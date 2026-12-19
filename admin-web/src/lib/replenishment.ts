import type { Quantity } from "./exact-decode";
import type { BaseUnit } from "./format";
import { INVENTORY_KEY } from "./inventory";
import { fetchExact } from "./raw-fetch";

/**
 * Gợi ý nhập (đợt 4.6; docs/28 mục 6.3, docs/01 mục 4.4). Mọi con số do Backend tính; web chỉ hiển thị, không tính lại.
 * Số lượng đi qua `fetchExact` nên không bị làm tròn (O4).
 */

export type UsageSource = "HISTORY" | "MANUAL" | "NONE";
export type Confidence = "NONE" | "LOW" | "NORMAL";

export type Suggestion = {
  sku: { id: number; code: string; name: string; category: string | null; baseUnit: BaseUnit; active: boolean; supplierId: number | null };
  asOf: string;
  windowDays: number;
  validDays: number;
  excludedDays: { beforeFirstReceipt: number; noStock: number; depleted: number };
  consumedQty: Quantity;
  dailyUsage: Quantity | null;
  usageSource: UsageSource;
  confidence: Confidence;
  leadTimeDays: number | null;
  reviewDays: number;
  safetyDays: number;
  minStock: Quantity;
  shelfLifeDays: number | null;
  orderPackQty: Quantity | null;
  moqQty: Quantity | null;
  availableQty: Quantity;
  usableQty: Quantity;
  onOrderQty: Quantity;
  safetyStock: Quantity | null;
  reorderPoint: Quantity | null;
  inventoryPosition: Quantity;
  needsOrder: boolean;
  rawOrderQty: Quantity | null;
  suggestedQty: Quantity | null;
  maxOrderQty: Quantity | null;
  daysOfCover: Quantity | null;
  negativeHistoryDays: number;
  shortageQty: Quantity;
  shortageRatio: Quantity | null;
  warnings: string[];
};

export type SuggestionLot = {
  lot: { id: number; code: string };
  expiryDate: string | null;
  qty: Quantity;
  daysToUse: number | null;
  usedQty: Quantity;
  wasteRiskQty: Quantity | null;
  usableAfter: Quantity;
};

export type SuggestionDay = { date: string; consumedQty: Quantity; status: string };

export type SuggestionDetail = { suggestion: Suggestion; lots: SuggestionLot[]; days: SuggestionDay[] };

export const USAGE_SOURCE_LABELS: Record<UsageSource, string> = {
  HISTORY: "Từ lịch sử xuất kho",
  MANUAL: "Ước lượng tay (theo SKU)",
  NONE: "Chưa có dữ liệu",
};

export const CONFIDENCE_LABELS: Record<Confidence, string> = { NONE: "Không có", LOW: "Thấp", NORMAL: "Bình thường" };

export type WarningTone = "danger" | "warning" | "info" | "neutral";

/** Mã cảnh báo của Backend (docs/28 mục 6.3). Mã lạ vẫn hiển thị nguyên mã, không bị bỏ. */
export const WARNING_INFO: Record<string, { label: string; tone: WarningTone; hint: string }> = {
  NEGATIVE_HISTORY: { label: "Lịch sử có ngày âm", tone: "warning", hint: "Có ngày mà tồn dựng lại từ sổ cái bị âm; các ngày đó không dùng để tính mức tiêu thụ." },
  NO_USAGE_DATA: { label: "Chưa có dữ liệu tiêu thụ", tone: "warning", hint: "Chưa đủ ngày hợp lệ và chưa có ước lượng tay, nên chưa tính được mức tiêu thụ mỗi ngày." },
  MANUAL_USAGE: { label: "Dùng ước lượng tay", tone: "info", hint: "Mức tiêu thụ mỗi ngày lấy từ ước lượng tay của SKU, không phải từ lịch sử." },
  LOW_CONFIDENCE: { label: "Độ tin cậy thấp", tone: "warning", hint: "Số ngày hợp lệ ít (7 đến dưới 14): kết quả chỉ để tham khảo." },
  NO_CONSUMPTION: { label: "Không tiêu thụ", tone: "neutral", hint: "Mức tiêu thụ mỗi ngày bằng 0: chỉ bổ sung đến tồn tối thiểu." },
  LEAD_TIME_MISSING: { label: "Thiếu thời gian giao hàng", tone: "danger", hint: "SKU chưa cấu hình thời gian giao hàng (L), nên không đề xuất số lượng. Cấu hình ở trang sửa SKU." },
  BELOW_MIN: { label: "Dưới tối thiểu", tone: "danger", hint: "Tồn dùng được không lớn hơn mức tồn tối thiểu." },
  SHELF_LIFE_MISSING: { label: "Thiếu hạn dùng điển hình", tone: "neutral", hint: "SKU chưa có số ngày dùng điển hình (H), nên không có số lượng tối đa Q_max." },
  EXCEEDS_SHELF_LIFE_LIMIT: { label: "Vượt mức dùng kịp hạn", tone: "warning", hint: "Số lượng đề xuất lớn hơn Q_max: có thể không dùng kịp trước hạn. Hệ thống không tự cắt." },
  EXPIRY_RISK: { label: "Nguy cơ hết hạn", tone: "warning", hint: "Có lô ước tính không dùng kịp trước hạn theo mức tiêu thụ." },
  ORDER_OVERDUE: { label: "Có đơn quá ngày dự kiến", tone: "warning", hint: "Có đơn đã đặt quá ngày dự kiến mà vẫn mở; vẫn được tính vào lượng đang đặt (O)." },
};

export const NEEDS_ORDER_OPTIONS = [
  { value: "true", label: "Cần đặt" },
  { value: "false", label: "Chưa cần đặt" },
] as const;

export const isNeedsOrder = (value: string): boolean => value === "" || value === "true" || value === "false";

export const suggestionListKey = (path: string) => [INVENTORY_KEY, "replenishment", "list", path] as const;
export const suggestionDetailKey = (skuId: number) => [INVENTORY_KEY, "replenishment", "detail", skuId] as const;

export const fetchSuggestionDetail = (skuId: number, signal?: AbortSignal) =>
  fetchExact<SuggestionDetail>(`/api/replenishment/suggestions/${skuId}`, signal);

/** Gợi ý đã có số lượng để đặt: có `suggestedQty` và lớn hơn 0 (so trên chuỗi, không ép số). */
export function hasSuggestedQty(value: Quantity | null): value is Quantity {
  return value !== null && /[1-9]/.test(String(value));
}
