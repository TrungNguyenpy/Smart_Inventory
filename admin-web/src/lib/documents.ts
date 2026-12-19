import { DOC_TYPE_LABELS, type DocType } from "./inventory";
import type { BaseUnit } from "./format";
import { decodeExact, type Quantity } from "./exact-decode";
import { field, literalsById, parseJsonExact } from "./exact-json";
import { fetchJsonText } from "./raw-fetch";

/** Kiểu trả về của `GET /api/documents` và `/api/documents/{id}` (docs/28 mục 5.4). Đợt 4.2b chỉ đọc. */

export type DocStatus = "DRAFT" | "POSTED" | "REVERSED" | "CANCELLED";
type UserRef = { id: number; fullName: string };

export type DocumentListItem = {
  id: number;
  type: DocType;
  status: DocStatus;
  locationCode: string;
  occurredAt: string;
  createdAt: string;
  createdBy: UserRef;
  postedAt: string | null;
  reason: string | null;
  lineCount: number;
};

export type DocumentLine = {
  id: number;
  skuId: number;
  skuCode: string;
  skuName: string;
  lotId: number;
  lotCode: string;
  expiryDate: string | null;
  unitId: number;
  unitCode: string;
  enteredQty: Quantity;
  factor: number;
  /** Hệ số nguyên văn từ JSON gốc (không qua `Number`): hiển thị đúng cả khi `factor` đã bị làm tròn. Vắng thì dùng `factor`. */
  factorText?: string;
  baseQty: Quantity;
  baseUnit: BaseUnit;
  /** Giá trên một đơn vị gốc. Backend luôn trả `null` cho STAFF. */
  unitCost: Quantity | null;
  fefoOverrideReason: string | null;
  expectedOrderId: number | null;
};

/** Biến động sổ cái của phiếu. Không có mã SKU: tra qua `skuId`. */
export type DocumentMovement = {
  id: number;
  skuId: number;
  lotId: number;
  lotCode: string;
  qtyDelta: Quantity;
  occurredAt: string;
  createdAt: string;
};

export type DocumentDetail = Omit<DocumentListItem, "lineCount"> & {
  postedBy: UserRef | null;
  reversesDocumentId: number | null;
  /** Chỉ yêu cầu đảo đang chờ (DRAFT) hoặc phiếu đảo đã ghi sổ (POSTED); yêu cầu đã hủy không nằm ở đây. */
  reversal: { id: number; status: DocStatus } | null;
  decision: { action: "APPROVE" | "CANCEL"; by: UserRef; at: string; reason: string | null } | null;
  lines: DocumentLine[];
  movements: DocumentMovement[];
  warnings: { code: string; skuId: number; lotCode: string; expiryDate: string; daysLeft: number }[];
};

// Tóm tắt kiểm kê: đọc qua `fetchBlindSummary` (lib/stocktake-count.ts), không khai báo kiểu có `withVariance` ở đây (đếm mù, đợt 4.5d).

export const DOC_STATUSES: DocStatus[] = ["DRAFT", "POSTED", "REVERSED", "CANCELLED"];
export const STATUS_TONES = { DRAFT: "warning", POSTED: "success", REVERSED: "info", CANCELLED: "neutral" } as const;

/** Tên hiển thị theo loại phiếu. Giá trị gửi API và nằm trên URL vẫn là `DRAFT`, `POSTED`... */
export function statusLabel(status: DocStatus, type?: DocType | ""): string {
  if (status === "DRAFT") {
    if (type === "REVERSAL") return "Chờ duyệt";
    if (type === "STOCKTAKE") return "Đang kiểm";
    return type ? "Nháp" : "Chờ duyệt / Đang kiểm";
  }
  return { POSTED: "Đã ghi sổ", REVERSED: "Đã đảo", CANCELLED: "Đã hủy" }[status] ?? status;
}

export const typeLabel = (type: DocType): string => DOC_TYPE_LABELS[type] ?? type;

/** Phiếu kiểm kê và phiếu đảo không có dòng hàng (`document_lines`). */
export const hasOwnLines = (type: DocType): boolean => type !== "STOCKTAKE" && type !== "REVERSAL";

/** Chỉ phiếu đã ghi sổ (kể cả đã bị đảo sau đó) mới làm thay đổi tồn. */
export const isPosted = (status: DocStatus): boolean => status === "POSTED" || status === "REVERSED";

/** Câu cảnh báo khi trạng thái dễ gây hiểu nhầm về tồn kho; `null` nếu không cần. */
export function stockNotice(doc: Pick<DocumentDetail, "type" | "status" | "reversal">): string | null {
  if (doc.status === "CANCELLED") return "Phiếu đã hủy, không ghi sổ. Tồn kho không thay đổi.";
  if (doc.status === "DRAFT") {
    if (doc.type === "REVERSAL") return "Yêu cầu đảo chưa được duyệt, CHƯA ghi sổ. Tồn kho chưa thay đổi.";
    if (doc.type === "STOCKTAKE") return "Đợt kiểm kê chưa được duyệt, CHƯA ghi sổ. Tồn kho chưa điều chỉnh.";
    return "Phiếu chưa ghi sổ. Tồn kho chưa thay đổi.";
  }
  if (doc.status === "REVERSED") {
    const by = doc.reversal ? ` bằng phiếu đảo #${doc.reversal.id}` : "";
    return `Phiếu đã được đảo${by}. Biến động bên dưới là của phiếu này khi ghi sổ; phần bù trừ nằm ở phiếu đảo.`;
  }
  return null;
}

/** Hệ số nguyên văn của từng dòng hàng, theo `id` dòng (đọc bằng bộ phân tích JSON, không phụ thuộc thứ tự trường hay nội dung chuỗi). */
export function scanRawLineFactors(text: string): Record<number, string> {
  return literalsById(field(parseJsonExact(text), "lines"), "factor");
}

/**
 * Chữ hiển thị của hệ số dòng hàng: nguyên văn nếu có; không có thì chỉ dùng `factor` khi chắc chắn đúng (số nguyên an toàn),
 * nếu không là `null` (hiển thị "—"). Không bao giờ đưa số đã làm tròn như thể chính xác.
 */
export function lineFactorText(line: DocumentLine): string | null {
  return line.factorText ?? (Number.isSafeInteger(line.factor) ? String(line.factor) : null);
}

/** Đọc chi tiết phiếu, gắn `factorText` cho từng dòng hàng (W1, docs/52). */
export async function fetchDocumentExact(id: number, signal?: AbortSignal): Promise<DocumentDetail> {
  const text = await fetchJsonText(`/api/documents/${id}`, signal);
  const doc = decodeExact<DocumentDetail>(text);
  const factors = scanRawLineFactors(text);
  return { ...doc, lines: doc.lines.map((line) => (factors[line.id] === undefined ? line : { ...line, factorText: factors[line.id] })) };
}
