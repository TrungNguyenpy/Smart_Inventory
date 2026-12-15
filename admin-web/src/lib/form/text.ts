import { formatQuantity } from "@/lib/format";

export const INT32_MAX = 2_147_483_647;

export type Parsed<T> = { ok: true; value: T } | { ok: false; message: string };

/**
 * Số nguyên không dấu, tùy chọn. Rỗng là `null` (ở PUT nghĩa là xóa giá trị).
 * Chỉ nhận chữ số: không dấu chấm, phẩy, khoảng trắng hay ký hiệu khoa học, để không bao giờ gửi giá trị bị hiểu khác.
 */
export function parseOptionalInteger(text: string, { min = 0, max = INT32_MAX }: { min?: number; max?: number } = {}): Parsed<number | null> {
  const value = text.trim();
  if (value === "") return { ok: true, value: null };
  if (!/^\d+$/.test(value)) return { ok: false, message: "Chỉ nhập chữ số, không dấu chấm, dấu phẩy hay khoảng trắng" };
  const number = value.replace(/^0+(?=\d)/, "");
  if (number.length > String(max).length || Number(number) > max) return { ok: false, message: `Không lớn hơn ${formatQuantity(max)}` };
  if (Number(number) < min) return { ok: false, message: `Không nhỏ hơn ${formatQuantity(min)}` };
  return { ok: true, value: Number(number) };
}
