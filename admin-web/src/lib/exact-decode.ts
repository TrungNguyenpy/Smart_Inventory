import { JsonNumber, parseJsonExact, type JsonNode } from "./exact-json";
import { ApiError } from "./problem";

/**
 * Giải mã phản hồi Backend mà không làm mất chính xác (O4, đợt 4.4a; docs/54 mục 4).
 * - Trường số lượng và giá: trả `number` khi `Number` giữ đúng từng chữ số, ngược lại trả **chuỗi** thập phân nguyên vẹn.
 * - ID (`id`, `*Id`, `*Ids`): giữ `number`, nhưng kiểm **chữ gốc** trước; vượt `Number.MAX_SAFE_INTEGER` thì ném `UNSAFE_ID`.
 */

/** Giá trị số lượng/giá: chuỗi khi `number` không giữ được. Không tính toán trên giá trị này; chỉ hiển thị hoặc so dấu. */
export type Quantity = string | number;

const QUANTITY_KEYS = new Set([
  "quantity", "expiredQty", "nearExpiryQty", "availableQty", "minStock", "qty", "wasteRiskQty", "unitCost", "enteredQty",
  "baseQty", "countedQty", "qtyDelta", "requested", "availableAtTime", "availableNow", "currentQty", "requestedBaseQty",
  // Đợt 4.5e (kiểm kê: đối chiếu, duyệt, kết quả). `variancePercent` là phần trăm thập phân: giữ nguyên chữ số.
  "systemQty", "variance", "variancePercent", "delta", "preQty", "driftQty", "increaseBaseQty", "decreaseBaseQty", "running",
  // Đợt 4.6 (gợi ý nhập, đơn đã đặt): số lượng nguyên và số thập phân (BigDecimal) đều giữ đúng từng chữ số.
  "consumedQty", "dailyUsage", "usableQty", "onOrderQty", "safetyStock", "reorderPoint", "inventoryPosition", "rawOrderQty",
  "suggestedQty", "maxOrderQty", "daysOfCover", "shortageQty", "shortageRatio", "orderPackQty", "moqQty", "usedQty", "usableAfter",
  "orderedQty", "receivedQty", "remainingQty",
]);

const ID_KEY = /^id$|Ids?$/;
const INTEGER = /^-?(?:0|[1-9]\d*)$/;
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

function safeId(literal: string, status: number): number {
  if (INTEGER.test(literal) && literal.length <= 17) {
    const value = BigInt(literal);
    if (value <= MAX_SAFE && value >= -MAX_SAFE) return Number(literal);
  }
  throw new ApiError(status, "UNSAFE_ID", `Máy chủ trả mã định danh ${literal} mà trình duyệt không giữ chính xác được. Dữ liệu không được hiển thị để tránh nhầm bản ghi.`);
}

/** Chữ số JSON (kể cả dạng mũ) thành thập phân thường, bỏ số 0 thừa. Chỉ xử lý trên chuỗi. */
export function plainDecimal(literal: string): string {
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(literal);
  if (!match) return literal;
  const [, sign = "", integer = "", fraction = "", exponent = "0"] = match;
  const shift = Number(exponent);
  if (Math.abs(shift) > 1000) return literal; // ngoài mọi giới hạn nghiệp vụ: giữ nguyên, hiển thị sẽ là "—"
  let digits = integer + fraction;
  let point = integer.length + shift;
  if (point < 1) {
    digits = "0".repeat(1 - point) + digits;
    point = 1;
  }
  digits = digits.padEnd(point, "0");
  const whole = digits.slice(0, point).replace(/^0+(?=\d)/, "");
  const rest = digits.slice(point).replace(/0+$/, "");
  const result = rest === "" ? whole : `${whole}.${rest}`;
  return result === "0" ? "0" : `${sign}${result}`;
}

/** `number` chỉ khi đi vòng ra đúng chữ số ban đầu, nên không bao giờ làm tròn. */
function quantity(literal: string): Quantity {
  const plain = plainDecimal(literal);
  const value = Number(plain);
  return String(value) === plain ? value : plain;
}

function decode(node: JsonNode, key: string, status: number): unknown {
  if (node instanceof JsonNumber) {
    if (ID_KEY.test(key)) return safeId(node.literal, status);
    return QUANTITY_KEYS.has(key) ? quantity(node.literal) : node.value;
  }
  if (Array.isArray(node)) return node.map((item) => decode(item, key, status));
  if (node instanceof Map) return Object.fromEntries([...node].map(([name, item]) => [name, decode(item, name, status)]));
  return node;
}

export function decodeExact<T>(text: string, status = 200): T {
  return decode(parseJsonExact(text), "", status) as T;
}

/** Chỉ kiểm ID, không đổi dữ liệu. Văn bản không phải JSON thì để nơi gọi tự báo lỗi như trước. */
export function assertSafeIds(text: string, status = 200): void {
  let root: JsonNode;
  try {
    root = parseJsonExact(text);
  } catch (error) {
    if (error instanceof SyntaxError) return;
    throw error;
  }
  decode(root, "", status);
}

/** Dấu của một số lượng, xét trên chuỗi: -1, 0 hoặc 1. */
export function quantitySign(value: Quantity): -1 | 0 | 1 {
  const text = String(value);
  if (!/[1-9]/.test(text)) return 0;
  return text.startsWith("-") ? -1 : 1;
}
