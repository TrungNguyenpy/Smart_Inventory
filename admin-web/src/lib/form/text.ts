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

/** 15 chữ số: ngưỡng của số nguyên 64 bit ở giao diện (docs/43 mục 13), an toàn với `Number`. */
export const INT64_UI_MAX = 999_999_999_999_999;

/** Số nguyên không dấu bắt buộc: rỗng là lỗi. Cùng quy tắc chữ số với `parseOptionalInteger`. */
export function parseRequiredInteger(text: string, options: { min?: number; max?: number } = {}): Parsed<number> {
  const parsed = parseOptionalInteger(text, options);
  if (!parsed.ok) return parsed;
  if (parsed.value === null) return { ok: false, message: "Bắt buộc nhập" };
  return { ok: true, value: parsed.value };
}

/** Bỏ số 0 đầu ở phần nguyên và số 0 thừa ở phần thập phân, để so sánh theo giá trị chứ không theo chữ. */
export function canonicalDecimal(text: string): string {
  const [integer = "", fraction = ""] = text.split(".");
  const whole = integer.replace(/^0+(?=\d)/, "") || "0";
  const decimals = fraction.replace(/0+$/, "");
  return decimals === "" ? whole : `${whole}.${decimals}`;
}

/**
 * Số thập phân không dấu, tùy chọn, dấu phẩy là dấu thập phân (vi-VN), tối đa 3 chữ số thập phân và 15 chữ số tổng.
 * Dấu chấm bị từ chối vì "1.000" không phân biệt được 1 và 1000. Chỉ nhận giá trị mà `Number` giữ đúng từng chữ số
 * (kiểm vòng tròn), để không bao giờ gửi một số đã bị làm tròn.
 */
export function parseDecimal(text: string): Parsed<number | null> {
  const value = text.trim();
  if (value === "") return { ok: true, value: null };
  if (value.includes(".")) return { ok: false, message: "Dùng dấu phẩy làm dấu thập phân, không dùng dấu chấm" };
  if (!/^\d+(,\d{1,3})?$/.test(value)) return { ok: false, message: "Nhập số, tối đa 3 chữ số sau dấu phẩy" };
  const dotted = value.replace(",", ".");
  if (dotted.replace(".", "").replace(/^0+(?=\d)/, "").length > 15) return { ok: false, message: "Tối đa 15 chữ số" };
  const number = Number(dotted);
  if (canonicalDecimal(String(number)) !== canonicalDecimal(dotted)) return { ok: false, message: "Tối đa 15 chữ số" };
  return { ok: true, value: number };
}

/** Số thập phân từ Backend (`12.500`) về dạng nhập vi-VN (`12,5`). Xử lý trên chuỗi, không qua `Number`. */
export function decimalToInput(raw: string | null): string {
  return raw === null ? "" : canonicalDecimal(raw).replace(".", ",");
}
