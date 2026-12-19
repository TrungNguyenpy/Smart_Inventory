import { ApiError, type FieldError } from "./problem";
import { sendMultipart } from "./raw-fetch";

export type ImportKind = "skus" | "openings";
export type CsvRecord = { row: number; fields: string[] };
export type CsvPreview = { header: string[]; rows: CsvRecord[]; warnings: number[] };
export type ImportResult = { rows: number; valid: boolean; errors: FieldError[]; created: number; documentId: number | null };
export const MAX_CSV_BYTES = 1024 * 1024;
export const ROW_LIMIT = { skus: 500, openings: 200 } as const;

export function parseCsv(bytes: Uint8Array): CsvPreview {
  const encoding = bytes[0] === 255 && bytes[1] === 254 ? "utf-16le" : bytes[0] === 254 && bytes[1] === 255 ? "utf-16be" : "utf-8";
  let text: string;
  try { text = new TextDecoder(encoding, { fatal: true }).decode(bytes); }
  catch { throw new Error("Chọn CSV UTF-8 hoặc Unicode Text (có BOM)."); }
  if (text.includes("\0")) throw new Error("File không phải văn bản CSV.");
  let quoted = false;
  const counts = [0, 0, 0];
  const separators = [",", ";", "\t"];
  for (const c of text) {
    if (c === '"') quoted = !quoted;
    else if (!quoted) {
      if (c === "\r" || c === "\n") break;
      const index = separators.indexOf(c);
      if (index >= 0) counts[index] = counts[index]! + 1;
    }
  }
  const [comma, semi, tab] = counts as [number, number, number];
  const delimiter = tab > comma && tab > semi ? "\t" : semi > comma ? ";" : ",";
  quoted = false;
  let closed = false, cell = "", fields: string[] = [];
  const records: CsvRecord[] = [];
  const endCell = () => { fields.push(cell); cell = ""; closed = false; };
  const endRecord = () => { endCell(); records.push({ row: records.length + 1, fields }); fields = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (c === delimiter) endCell();
    else if (c === "\r" || c === "\n") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endRecord();
    } else if (closed) {
      if (c.trim()) throw new Error(`Dòng ${records.length + 1}: có ký tự sau dấu nháy đóng.`);
    } else if (c === '"' && !cell.trim()) { cell = ""; quoted = true; }
    else cell += c;
  }
  if (quoted) throw new Error(`Dòng ${records.length + 1}: thiếu dấu nháy đóng.`);
  if (cell || closed || fields.length) endRecord();
  const header = records[0]?.fields ?? [];
  if (!header.some(f => f.trim())) throw new Error("Dòng đầu tiên phải là dòng tiêu đề.");
  const rows = records.slice(1).filter(r => r.fields.some(f => f.trim()));
  const watched = header.flatMap((h, i) => ["name", "category", "suppliername"].includes(h.trim().toLowerCase()) ? [i] : []);
  const warnings = rows.filter(r => watched.some(i => /\?\?|\p{L}\?\p{L}/u.test(r.fields[i] ?? ""))).map(r => r.row);
  return { header, rows, warnings };
}

export async function readCsv(file: File): Promise<CsvPreview> {
  if (!file.size || file.size > MAX_CSV_BYTES) throw new Error("File phải có dữ liệu và không quá 1 MB.");
  const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(new Error("Không đọc được file."));
    reader.readAsArrayBuffer(file);
  });
  return parseCsv(new Uint8Array(bytes));
}

/** File gốc, không chuyển đổi/serialize lại; trình duyệt tự tạo multipart boundary. */
export async function sendImport(kind: ImportKind, preview: boolean, file: File, userId: number, options: { occurredAt?: string; note?: string; requestId?: string } = {}): Promise<ImportResult> {
  const form = new FormData();
  form.append("file", file);
  if (kind === "openings") {
    if (options.occurredAt) form.append("occurredAt", options.occurredAt);
    if (!preview) {
      if (options.note) form.append("note", options.note);
      if (options.requestId) form.append("requestId", options.requestId);
    }
  }
  const { data: value, status } = await sendMultipart<ImportResult>(`/api/imports/${kind}${preview ? "/preview" : ""}`, form, { userId });
  if (!value || !Number.isSafeInteger(value.rows) || !Number.isSafeInteger(value.created) || typeof value.valid !== "boolean" || !Array.isArray(value.errors) || (!preview && (!value.valid || value.created !== value.rows || (kind === "openings" && (!Number.isSafeInteger(value.documentId) || !value.documentId || value.documentId < 1))))) {
    throw new ApiError(status, "BAD_RESPONSE", "Phản hồi import không hợp lệ.");
  }
  return value;
}
