/** Định dạng hiển thị theo vi-VN. Chỉ để hiển thị: không dùng kết quả để gửi lên API hay tính toán. */

export const EMPTY = "—";
export const TIME_ZONE = "Asia/Ho_Chi_Minh";

export type BaseUnit = "g" | "ml" | "piece";

const BASE_UNIT_LABELS: Record<BaseUnit, string> = { g: "g", ml: "ml", piece: "cái" };

type Maybe<T> = T | null | undefined;

const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const HAS_ZONE = /(Z|[+-]\d{2}:\d{2})$/;

const dateTimeParts = new Intl.DateTimeFormat("vi-VN", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** `yyyy-MM-dd` thành `dd/MM/yyyy`. Ngày lịch, không đổi múi giờ. Sai dạng thì trả `—`. */
export function formatDate(value: Maybe<string>): string {
  const m = value ? ISO_DATE.exec(value) : null;
  if (!m) return EMPTY;
  const [, year, month, day] = m;
  const check = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (check.getUTCMonth() !== Number(month) - 1 || check.getUTCDate() !== Number(day)) return EMPTY;
  return `${day}/${month}/${year}`;
}

/** Thời điểm ISO-8601 có múi giờ thành `dd/MM/yyyy HH:mm` theo giờ Việt Nam. */
export function formatDateTime(value: Maybe<string>): string {
  if (!value || !HAS_ZONE.test(value)) return EMPTY;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return EMPTY;
  const parts = Object.fromEntries(dateTimeParts.formatToParts(date).map((p) => [p.type, p.value]));
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
}

/**
 * Số lượng theo vi-VN: `.` ngăn nghìn, `,` thập phân. Xử lý trên chuỗi nên không làm tròn.
 * Thiếu giá trị trả `—`, không trả 0.
 */
export function formatQuantity(value: Maybe<number | string>): string {
  if (value === null || value === undefined) return EMPTY;
  const m = DECIMAL.exec(String(value));
  if (!m) return EMPTY;
  const [, sign = "", integer = "", fraction] = m;
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${sign}${grouped}${fraction ? `,${fraction}` : ""}`;
}

export function baseUnitLabel(unit: BaseUnit): string {
  return BASE_UNIT_LABELS[unit];
}

/** Số lượng kèm đơn vị: đơn vị gốc đổi sang nhãn tiếng Việt, mã đơn vị quy đổi giữ nguyên. Không tự quy đổi. */
export function formatWithUnit(value: Maybe<number | string>, unit: BaseUnit | (string & {})): string {
  const quantity = formatQuantity(value);
  if (quantity === EMPTY) return EMPTY;
  const label = unit in BASE_UNIT_LABELS ? BASE_UNIT_LABELS[unit as BaseUnit] : unit;
  return `${quantity} ${label}`;
}
