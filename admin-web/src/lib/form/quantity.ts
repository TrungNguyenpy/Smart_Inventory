/**
 * Ô nhập số lượng và giá của phiếu kho (đợt 4.4a; docs/54 mục 4). Chỉ xử lý chuỗi, không bao giờ qua `Number`.
 * Giới hạn đúng theo Backend (`QuantityMath`): 12 chữ số phần nguyên, 6 chữ số thập phân. Dấu phẩy là dấu thập phân.
 */
export type ParsedLiteral = { ok: true; literal: string } | { ok: false; message: string };

function parse(text: string, allowZero: boolean): ParsedLiteral {
  const value = text.trim();
  if (value.includes(".")) return { ok: false, message: "Dùng dấu phẩy làm dấu thập phân, không dùng dấu chấm" };
  const match = /^(\d+)(?:,(\d+))?$/.exec(value);
  if (!match) return { ok: false, message: "Chỉ nhập chữ số và một dấu phẩy thập phân" };
  const whole = match[1]!.replace(/^0+(?=\d)/, "");
  const fraction = (match[2] ?? "").replace(/0+$/, "");
  if (whole.length > 12) return { ok: false, message: "Tối đa 12 chữ số phần nguyên" };
  if (fraction.length > 6) return { ok: false, message: "Tối đa 6 chữ số thập phân" };
  const literal = fraction === "" ? whole : `${whole}.${fraction}`;
  if (!allowZero && literal === "0") return { ok: false, message: "Số lượng phải lớn hơn 0" };
  return { ok: true, literal };
}

/** `enteredQty`: lớn hơn 0. */
export const parseQuantityInput = (text: string): ParsedLiteral => parse(text, false);
/** `unitCost`: từ 0 trở lên. */
export const parsePriceInput = (text: string): ParsedLiteral => parse(text, true);

/** Số đếm kiểm kê (đợt 4.5d): 0 hợp lệ (đếm được 0 khác chưa đếm), cùng giới hạn chữ số như `enteredQty`. */
export const parseCountInput = (text: string): ParsedLiteral => parse(text, true);
