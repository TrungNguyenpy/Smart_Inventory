import { INVENTORY_KEY } from "./inventory";
import { canOpenDocument } from "./stock-write";

/** Nhật ký thao tác (đợt 4.6; docs/28 mục 7). Chỉ đọc, chỉ OWNER và MANAGER. */

export type AuditLog = {
  id: number;
  actor: { id: number; fullName: string };
  action: string;
  entityType: string;
  entityId: number;
  /** Đối tượng JSON do Backend lưu; không bảo đảm dạng, nên chỉ hiển thị. */
  detail: unknown;
  createdAt: string;
};

/** `entityType` phân biệt hoa thường, đúng như Backend lưu (docs/28 mục 7). */
export const ENTITY_TYPE_LABELS: Record<string, string> = {
  USER: "Người dùng",
  SUPPLIER: "Nhà cung cấp",
  SKU: "SKU",
  document: "Chứng từ",
  expected_order: "Đơn đã đặt",
};

export const ACTION_LABELS: Record<string, string> = {
  BOOTSTRAP: "Khởi tạo hệ thống",
  CHANGE_PASSWORD: "Đổi mật khẩu",
  CREATE: "Tạo",
  UPDATE: "Sửa",
  CHANGE_ROLE: "Đổi vai trò",
  DEACTIVATE: "Khóa / ngừng dùng",
  ACTIVATE: "Mở lại",
  RESET_PASSWORD: "Đặt lại mật khẩu",
  ADD_UNIT: "Thêm đơn vị",
  POST: "Ghi sổ",
  FEFO_OVERRIDE: "Ghi đè FEFO",
  REQUEST_REVERSAL: "Yêu cầu đảo",
  APPROVE: "Duyệt",
  CANCEL: "Hủy",
  STOCKTAKE_CREATE: "Tạo đợt kiểm kê",
  STOCKTAKE_COUNT: "Đếm kiểm kê",
  EXPECTED_ORDER_CREATE: "Tạo đơn đã đặt",
  EXPECTED_ORDER_RESCHEDULE: "Dời ngày đơn đặt",
  EXPECTED_ORDER_CLOSE: "Đóng đơn đặt",
};

export const entityTypeLabel = (type: string): string => ENTITY_TYPE_LABELS[type] ?? type;
export const actionLabel = (action: string): string => ACTION_LABELS[action] ?? action;

export const options = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));

export const AUDIT_KEY = "audit-logs";
export const auditListKey = (path: string) => [INVENTORY_KEY, AUDIT_KEY, path] as const;

/** Mã đối tượng: số nguyên dương (Backend từ chối giá trị khác bằng 422). */
export const isEntityId = (value: string): boolean => /^[1-9]\d{0,14}$/.test(value);

/** Đường dẫn tới đối tượng của dòng nhật ký, hoặc `null` nếu không có trang tương ứng (hoặc người xem không có quyền). */
export function entityHref(log: Pick<AuditLog, "entityType" | "entityId">, role: "OWNER" | "MANAGER" | "STAFF"): string | null {
  if (!canOpenDocument(log.entityId)) return null;
  switch (log.entityType) {
    case "document":
      return `/documents/${log.entityId}`;
    case "SKU":
      return `/skus/${log.entityId}`;
    case "SUPPLIER":
      return `/suppliers/${log.entityId}`;
    case "USER":
      return role === "OWNER" ? `/users/${log.entityId}` : null;
    default:
      return null;
  }
}

/** Chi tiết của dòng nhật ký dạng chữ để xem; `null` nghĩa là không lưu chi tiết. */
export function detailText(detail: unknown): string | null {
  if (detail === null || detail === undefined) return null;
  return JSON.stringify(detail, null, 2);
}
