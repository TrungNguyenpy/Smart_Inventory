import type { Role } from "./auth";
import type { Quantity } from "./exact-decode";
import type { BaseUnit } from "./format";
import { TIME_ZONE } from "./format";
import { INVENTORY_KEY } from "./inventory";

/** Đơn đã đặt (đợt 4.6; docs/28 mục 6.4). Backend quyết định mọi điều kiện; web chỉ chọn có hiện nút hay không. */

export type OrderStatus = "OPEN" | "CLOSED";

export type ExpectedOrder = {
  id: number;
  sku: { id: number; code: string; name: string; baseUnit: BaseUnit; active: boolean };
  orderedQty: Quantity;
  receivedQty: Quantity;
  remainingQty: Quantity;
  expectedDate: string;
  status: OrderStatus;
  overdue: boolean;
  createdBy: { id: number; fullName: string };
  createdAt: string;
};

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = { OPEN: "Đang chờ hàng", CLOSED: "Đã đóng" };
export const ORDER_STATUSES: readonly OrderStatus[] = ["OPEN", "CLOSED"];
export const isOrderStatus = (value: string): value is OrderStatus => (ORDER_STATUSES as readonly string[]).includes(value);

/** Chỉ OWNER, MANAGER tạo, dời ngày, đóng đơn (docs/28 mục 6.4). Ẩn nút chỉ để tiện dùng; Backend vẫn kiểm. */
export const canManageOrders = (role: Role): boolean => role === "OWNER" || role === "MANAGER";

/** Đơn còn mở mới dời ngày hoặc đóng được. */
export const canChangeOrder = (order: Pick<ExpectedOrder, "status">, role: Role): boolean => canManageOrders(role) && order.status === "OPEN";

export const ORDERS_KEY = "expected-orders";
export const orderListKey = (path: string) => [INVENTORY_KEY, ORDERS_KEY, "list", path] as const;
/** Mọi đơn đang mở của một SKU, dùng cho ô "Đơn đã đặt" ở phiếu nhập. */
export const openOrdersKey = (skuId: number) => [INVENTORY_KEY, ORDERS_KEY, "open-by-sku", skuId] as const;

/** Hôm nay theo giờ Việt Nam, dạng `yyyy-MM-dd` (ngày dự kiến không được trước hôm nay: D3). */
export function todayVietnam(now: Date = new Date()): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Ngày lịch hợp lệ (loại 31/02). Kiểm cho giao diện; Backend vẫn là nơi quyết định. */
export function isCalendarDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const [, year, month, day] = match;
  const check = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return check.getUTCFullYear() === Number(year) && check.getUTCMonth() === Number(month) - 1 && check.getUTCDate() === Number(day);
}

/** Lỗi ngày dự kiến cho ô nhập, hoặc `undefined` khi hợp lệ. Chuỗi `yyyy-MM-dd` so sánh theo thứ tự chữ. */
export function expectedDateProblem(value: string, today: string = todayVietnam()): string | undefined {
  if (value === "") return "Chọn ngày dự kiến về";
  if (!isCalendarDate(value)) return "Ngày không hợp lệ";
  if (value < today) return "Không được trước hôm nay";
  return undefined;
}

/** Dòng trả về có đúng dạng đơn đang mở không (lọc ngoài biên dữ liệu, không tin kiểu dữ liệu mù quáng). */
export function isOpenOrder(value: unknown): value is ExpectedOrder {
  if (typeof value !== "object" || value === null) return false;
  const order = value as Partial<ExpectedOrder>;
  return order.status === "OPEN" && typeof order.id === "number" && typeof order.expectedDate === "string" && order.remainingQty !== undefined && order.sku !== undefined;
}
