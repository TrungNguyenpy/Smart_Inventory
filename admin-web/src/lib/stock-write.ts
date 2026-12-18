import { parseJsonExact, stringifyExact, type JsonNode } from "./exact-json";
import { ApiError } from "./problem";
import { uuid } from "./uuid";

/** Phần dùng chung của các form chứng từ (đợt 4.4b; docs/56). Không chứa quy tắc riêng của loại phiếu nào. */

export type LineBase = { key: string; skuId: number | null; skuLabel: string; unitId: string; qty: string };

export const newLineBase = (): LineBase => ({ key: uuid(), skuId: null, skuLabel: "", unitId: "", qty: "" });

export const MAX_LINES = 200;

/** Lỗi `lines[i].x` của Backend, theo chỉ số dòng rồi tên trường. */
export function lineErrors(error: unknown): Record<number, Record<string, string>> {
  const out: Record<number, Record<string, string>> = {};
  if (!(error instanceof ApiError)) return out;
  for (const item of error.errors) {
    const match = /^lines\[(\d+)\]\.(\w+)$/.exec(item.field);
    if (!match) continue;
    const line = (out[Number(match[1])] ??= {});
    const name = match[2]!;
    line[name] = line[name] ? `${line[name]}; ${item.message}` : item.message;
  }
  return out;
}

/** Ô `datetime-local` hiểu là giờ Việt Nam (Q5). `null` nếu không đúng dạng. */
export function vietnamTime(input: string): string | null {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(input) ? `${input}:00+07:00` : null;
}

/** Route chi tiết chỉ nhận tối đa 15 chữ số; ID an toàn (≤ `MAX_SAFE_INTEGER`) vẫn có thể dài 16 chữ số. */
export const canOpenDocument = (id: number): boolean => /^[1-9]\d{0,14}$/.test(String(id));

/** Thêm đúng một cờ vào cuối thân JSON, không dựng lại phần còn lại. Đã có thì giữ nguyên. */
export function appendFlag(body: string, name: string): string {
  if (Object.hasOwn(JSON.parse(body) as object, name)) return body;
  return `${body.slice(0, -1)},${JSON.stringify(name)}:true}`;
}

/** Bỏ mọi trường `name` khỏi thân JSON, giữ nguyên chữ số của các số còn lại. */
export function withoutKey(body: string, name: string): string {
  const plain = (node: JsonNode): unknown =>
    Array.isArray(node)
      ? node.map(plain)
      : node instanceof Map
        ? Object.fromEntries([...node].filter(([key]) => key !== name).map(([key, value]) => [key, plain(value)]))
        : node;
  return stringifyExact(plain(parseJsonExact(body)));
}
