/**
 * Bộ phân tích JSON nghiêm ngặt giữ **nguyên văn** từng số (W1, docs/52). `response.json()` làm tròn số nguyên vượt 2^53, nên
 * mọi chỗ cần hiển thị hoặc so sánh số lớn đọc chữ gốc ở đây. Phân tích đúng cú pháp JSON (không dùng biểu thức chính quy
 * trên văn bản thô) nên không phụ thuộc thứ tự trường, khoảng trắng, dấu nháy thoát hay dấu ngoặc trong chuỗi.
 * Văn bản sai cú pháp thì ném `SyntaxError`; không bao giờ trả giá trị đoán.
 */
export class JsonNumber {
  constructor(readonly literal: string) {}
  /** Giá trị `Number` (có thể đã mất chính xác): chỉ dùng khi `Number.isSafeInteger`/đã kiểm. */
  get value(): number {
    return Number(this.literal);
  }
}

export type JsonObject = Map<string, JsonNode>;
export type JsonNode = null | boolean | string | JsonNumber | JsonNode[] | JsonObject;

const MAX_DEPTH = 64;
const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;

export function parseJsonExact(text: string): JsonNode {
  let at = 0;
  const fail = (): never => {
    throw new SyntaxError(`JSON không hợp lệ tại vị trí ${at}`);
  };
  const skip = () => {
    while (at < text.length && " \t\n\r".includes(text[at]!)) at += 1;
  };
  const literal = (word: string, value: null | boolean): JsonNode => {
    if (!text.startsWith(word, at)) return fail();
    at += word.length;
    return value;
  };
  const string = (): string => {
    const start = at;
    at += 1; // dấu nháy mở
    while (at < text.length) {
      const char = text[at]!;
      if (char === "\\") at += 2;
      else if (char === '"') {
        at += 1;
        return JSON.parse(text.slice(start, at)) as string; // giải mã thoát bằng bộ phân tích chuẩn
      } else if (char < " ") return fail();
      else at += 1;
    }
    return fail();
  };
  const value = (depth: number): JsonNode => {
    if (depth > MAX_DEPTH) return fail();
    skip();
    const char = text[at];
    if (char === "{") {
      at += 1;
      const out: JsonObject = new Map();
      skip();
      if (text[at] === "}") {
        at += 1;
        return out;
      }
      for (;;) {
        skip();
        if (text[at] !== '"') return fail();
        const key = string();
        skip();
        if (text[at] !== ":") return fail();
        at += 1;
        out.set(key, value(depth + 1)); // khóa trùng: giá trị sau thắng, như JSON.parse
        skip();
        if (text[at] === ",") at += 1;
        else if (text[at] === "}") {
          at += 1;
          return out;
        } else return fail();
      }
    }
    if (char === "[") {
      at += 1;
      const out: JsonNode[] = [];
      skip();
      if (text[at] === "]") {
        at += 1;
        return out;
      }
      for (;;) {
        out.push(value(depth + 1));
        skip();
        if (text[at] === ",") at += 1;
        else if (text[at] === "]") {
          at += 1;
          return out;
        } else return fail();
      }
    }
    if (char === '"') return string();
    if (char === "t") return literal("true", true);
    if (char === "f") return literal("false", false);
    if (char === "n") return literal("null", null);
    NUMBER.lastIndex = at;
    const match = NUMBER.exec(text);
    if (!match) return fail();
    at += match[0].length;
    return new JsonNumber(match[0]);
  };
  const root = value(0);
  skip();
  if (at !== text.length) fail();
  return root;
}

export const isObject = (node: JsonNode | undefined): node is JsonObject => node instanceof Map;

/** Trường của object (không phải object thì `undefined`). */
export const field = (node: JsonNode | undefined, key: string): JsonNode | undefined => (isObject(node) ? node.get(key) : undefined);

/** Chữ số nguyên văn nếu node là số, ngược lại `null`. */
export const literalOf = (node: JsonNode | undefined): string | null => (node instanceof JsonNumber ? node.literal : null);

/** Gom `{id, <key>}` của từng phần tử object trong mảng: `id` -> chữ số nguyên văn của `key`. Bỏ qua phần tử thiếu `id` hoặc `key` dạng số. */
export function literalsById(list: JsonNode | undefined, key: string): Record<number, string> {
  const out: Record<number, string> = {};
  if (!Array.isArray(list)) return out;
  for (const item of list) {
    const id = literalOf(field(item, "id"));
    const literal = literalOf(field(item, key));
    if (id !== null && literal !== null) out[Number(id)] = literal;
  }
  return out;
}

/**
 * Ghi JSON để gửi đi (đợt 4.4a): `JsonNumber` được ghi **nguyên văn chữ số**, không qua `Number`. Số `number` thường chỉ
 * nhận số nguyên an toàn: số thập phân hay số lớn phải đi qua `JsonNumber`, nếu không thì ném lỗi thay vì gửi giá trị đã làm tròn.
 * Trường `undefined` bị bỏ như `JSON.stringify`.
 */
export function stringifyExact(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (value instanceof JsonNumber) {
    NUMBER.lastIndex = 0;
    if (NUMBER.exec(value.literal)?.[0] !== value.literal) throw new TypeError("Số không đúng định dạng JSON");
    return value.literal;
  }
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new TypeError("Số thập phân hoặc số lớn phải truyền bằng JsonNumber");
    return String(value);
  }
  if (Array.isArray(value)) return `[${value.map((item) => stringifyExact(item)).join(",")}]`;
  if (typeof value === "object") {
    const entries = Object.entries(value).filter(([, item]) => item !== undefined);
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stringifyExact(item)}`).join(",")}}`;
  }
  throw new TypeError("Giá trị không ghi được thành JSON");
}
