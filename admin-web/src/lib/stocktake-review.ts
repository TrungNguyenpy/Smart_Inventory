import { decodeExact } from "@/lib/exact-decode";
import { withQuery } from "@/lib/inventory";
import { ApiError } from "@/lib/problem";
import { fetchJsonText } from "@/lib/raw-fetch";
import type { Role } from "@/lib/auth";

/**
 * Đối chiếu, duyệt và kết quả kiểm kê (đợt 4.5e, docs/74).
 *
 * **Bộ đọc này KHÔNG được dùng ở màn đếm** (QĐ-B1): nó giữ `systemQty`, `variance`, `currentQty`... mà bộ đọc đếm mù cố ý bỏ.
 * Các module `stocktake-count`, `count-drafts` và `components/stocktakes/count-*` không được import file này (có test tĩnh).
 * Đếm mù là **quy ước giao diện**, không phải cơ chế bảo mật của Backend: phản hồi mạng vẫn thấy số.
 *
 * Mọi phản hồi qua `decodeExact`: ID vượt giới hạn an toàn bị từ chối (`UNSAFE_ID`), số lượng giữ nguyên chữ số (chuỗi khi `number` không giữ được).
 */

export const REVIEW_PAGE_SIZE = 100;
export const RESULT_PAGE_SIZE = 100;
/** Giới hạn danh sách trong lỗi duyệt do Backend đặt; chỉ dùng để hiển thị "và n mục khác". */
export const CONFLICT_LIMIT = 50;

export const canApproveStocktake = (role: Role): boolean => role === "OWNER" || role === "MANAGER";

/** Khóa cache riêng cho từng màn (không dùng chung với `stocktake-count` và `stocktake`). */
export const REVIEW_KEY = "stocktake-review";
export const RESULT_KEY = "stocktake-result";

export type PersonRef = { id: number; name: string };

export type ReviewLine = {
  id: number;
  skuId: number;
  skuCode: string;
  skuName: string;
  baseUnit: string;
  lotId: number;
  lotCode: string;
  expiryDate: string | null;
  systemQty: string | null;
  countedQty: string | null;
  variance: string | null;
  variancePercent: string | null;
  currentQty: string | null;
  countedAt: string | null;
  countedBy: PersonRef | null;
  note: string | null;
};

export type ReviewUnlisted = { skuId: number; skuCode: string; skuName: string; baseUnit: string; lotId: number; lotCode: string; currentQty: string | null };

export type ApprovalSummary = { lines: number; adjusted: number; unchanged: number; increasedLines: number; decreasedLines: number };

export type SkuTotals = {
  skuId: number;
  skuCode: string;
  skuName: string;
  baseUnit: string;
  adjustedLines: number;
  increasedLines: number;
  decreasedLines: number;
  increaseBaseQty: string;
  decreaseBaseQty: string;
};

export type Approval = { postedAt: string; postedBy: PersonRef | null; reason: string | null; summary: ApprovalSummary; bySku: SkuTotals[] };

export type Adjustment = {
  skuId: number;
  skuCode: string;
  skuName: string;
  baseUnit: string;
  lotId: number;
  lotCode: string;
  expiryDate: string | null;
  systemQty: string;
  countedQty: string;
  delta: string;
  occurredAt: string;
  /** Chỉ có trong phản hồi `POST /approve` (hoặc replay). `null` khi mở bằng GET: KHÔNG thay bằng 0 và không tự tính. */
  preQty: string | null;
  driftQty: string | null;
};

export type ReviewView = {
  id: number;
  status: string;
  reason: string | null;
  locationCode: string;
  createdAt: string;
  createdBy: PersonRef | null;
  summary: { lines: number; counted: number; uncounted: number; withVariance: number };
  lines: { items: ReviewLine[]; page: number; size: number; totalItems: number; totalPages: number };
  unlisted: ReviewUnlisted[];
  unlistedTotal: number;
  unlistedLimit: number;
  approval: Approval | null;
};

export type ApprovalResult = { id: number; status: string; approval: Approval; adjustments: Adjustment[] };

// ---------------------------------------------------------------- bộ đọc (danh sách trắng trên dữ liệu đã giải mã chính xác)

const bad = (what: string): never => {
  throw new ApiError(200, "BAD_RESPONSE", `Phản hồi của máy chủ không đọc được (${what}).`);
};

type Obj = Record<string, unknown>;
const obj = (value: unknown): Obj => (value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Obj) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const str = (value: unknown, what: string): string => (typeof value === "string" ? value : bad(what));
const maybeStr = (value: unknown): string | null => (typeof value === "string" ? value : null);
const int = (value: unknown, what: string): number => (typeof value === "number" && Number.isSafeInteger(value) ? value : bad(what));
/** Số lượng: chuỗi chữ số gốc (không qua phép tính). */
const qty = (value: unknown, what: string): string => (typeof value === "number" || typeof value === "string" ? String(value) : bad(what));
const maybeQty = (value: unknown): string | null => (typeof value === "number" || typeof value === "string" ? String(value) : null);

function person(value: unknown): PersonRef | null {
  const o = obj(value);
  return typeof o.id === "number" ? { id: o.id, name: maybeStr(o.fullName) ?? "" } : null;
}

function skuLot(skuNode: unknown, lotNode: unknown) {
  const sku = obj(skuNode);
  const lot = obj(lotNode);
  return {
    skuId: int(sku.id, "SKU"),
    skuCode: str(sku.code, "mã SKU"),
    skuName: str(sku.name, "tên SKU"),
    baseUnit: str(sku.baseUnit, "đơn vị gốc"),
    lotId: int(lot.id, "lô"),
    lotCode: str(lot.code, "mã lô"),
    expiryDate: maybeStr(lot.expiryDate),
  };
}

function lineOf(value: unknown): ReviewLine {
  const o = obj(value);
  return {
    id: int(o.id, "dòng"),
    ...skuLot(o.sku, o.lot),
    systemQty: maybeQty(o.systemQty),
    countedQty: maybeQty(o.countedQty),
    variance: maybeQty(o.variance),
    variancePercent: maybeQty(o.variancePercent),
    currentQty: maybeQty(o.currentQty),
    countedAt: maybeStr(o.countedAt),
    countedBy: person(o.countedBy),
    note: maybeStr(o.note),
  };
}

function unlistedOf(value: unknown): ReviewUnlisted {
  const o = obj(value);
  const { skuId, skuCode, skuName, baseUnit, lotId, lotCode } = skuLot(o.sku, o.lot);
  return { skuId, skuCode, skuName, baseUnit, lotId, lotCode, currentQty: maybeQty(o.currentQty) };
}

export function pickApproval(value: unknown): Approval {
  const o = obj(value);
  const s = obj(o.summary);
  return {
    postedAt: str(o.postedAt, "giờ ghi sổ"),
    postedBy: person(o.postedBy),
    reason: maybeStr(o.reason),
    summary: {
      lines: int(s.lines, "tổng dòng"),
      adjusted: int(s.adjusted, "dòng điều chỉnh"),
      unchanged: int(s.unchanged, "dòng không đổi"),
      increasedLines: int(s.increasedLines, "dòng tăng"),
      decreasedLines: int(s.decreasedLines, "dòng giảm"),
    },
    bySku: list(o.bySku).map((item) => {
      const t = obj(item);
      const sku = obj(t.sku);
      return {
        skuId: int(sku.id, "SKU"),
        skuCode: str(sku.code, "mã SKU"),
        skuName: str(sku.name, "tên SKU"),
        baseUnit: str(sku.baseUnit, "đơn vị gốc"),
        adjustedLines: int(t.adjustedLines, "dòng điều chỉnh của SKU"),
        increasedLines: int(t.increasedLines, "dòng tăng của SKU"),
        decreasedLines: int(t.decreasedLines, "dòng giảm của SKU"),
        increaseBaseQty: qty(t.increaseBaseQty, "tổng tăng"),
        decreaseBaseQty: qty(t.decreaseBaseQty, "tổng giảm"),
      };
    }),
  };
}

function adjustmentOf(value: unknown): Adjustment {
  const o = obj(value);
  return {
    ...skuLot(o.sku, o.lot),
    systemQty: qty(o.systemQty, "tồn lúc đếm"),
    countedQty: qty(o.countedQty, "số đếm"),
    delta: qty(o.delta, "điều chỉnh"),
    occurredAt: str(o.occurredAt, "giờ đếm"),
    preQty: maybeQty(o.preQty),
    driftQty: maybeQty(o.driftQty),
  };
}

export function toApprovalResult(decoded: unknown): ApprovalResult {
  const o = obj(decoded);
  return { id: int(o.id, "đợt"), status: str(o.status, "trạng thái"), approval: pickApproval(o.approval), adjustments: list(o.adjustments).map(adjustmentOf) };
}

export function toReviewView(decoded: unknown): ReviewView {
  const o = obj(decoded);
  const s = obj(o.summary);
  const lines = obj(o.lines);
  return {
    id: int(o.id, "đợt"),
    status: str(o.status, "trạng thái"),
    reason: maybeStr(o.reason),
    locationCode: maybeStr(o.locationCode) ?? "",
    createdAt: maybeStr(o.createdAt) ?? "",
    createdBy: person(o.createdBy),
    summary: { lines: int(s.lines, "tổng dòng"), counted: int(s.counted, "đã đếm"), uncounted: int(s.uncounted, "chưa đếm"), withVariance: int(s.withVariance, "có chênh lệch") },
    lines: {
      items: list(lines.items).map(lineOf),
      page: int(lines.page, "trang"),
      size: int(lines.size, "cỡ trang"),
      totalItems: int(lines.totalItems, "tổng số"),
      totalPages: int(lines.totalPages, "tổng số trang"),
    },
    unlisted: list(o.unlistedLots).map(unlistedOf),
    unlistedTotal: int(o.unlistedTotal, "lô chưa có dòng"),
    unlistedLimit: int(o.unlistedLimit, "giới hạn"),
    approval: o.approval === null || o.approval === undefined ? null : pickApproval(o.approval),
  };
}

// ---------------------------------------------------------------- đọc từ Backend

export type ReviewFilters = { onlyVariance: boolean; skuId: number | null; page: number };
export const DEFAULT_REVIEW_FILTERS: ReviewFilters = { onlyVariance: true, skuId: null, page: 0 };

export const reviewPath = (id: number, filters: ReviewFilters, size = REVIEW_PAGE_SIZE): string =>
  withQuery(`/api/stocktakes/${id}`, { hasVariance: filters.onlyVariance ? "true" : undefined, skuId: filters.skuId ?? undefined, page: filters.page, size });

export async function fetchReview(id: number, filters: ReviewFilters, signal?: AbortSignal): Promise<ReviewView> {
  return toReviewView(decodeExact(await fetchJsonText(reviewPath(id, filters), signal)));
}

/** Kết quả của đợt đã ghi sổ: chỉ các dòng có chênh lệch (đúng các dòng đã điều chỉnh), phân trang theo Backend. */
export async function fetchResult(id: number, page: number, signal?: AbortSignal): Promise<ReviewView> {
  return fetchReview(id, { onlyVariance: true, skuId: null, page }, signal);
}

// ---------------------------------------------------------------- tra tên SKU/lô cho danh sách lỗi (N7)

export type LotInfo = { skuId: number; skuCode: string; skuName: string; baseUnit: string; lotId: number; lotCode: string };
export type LotIndex = Map<number, LotInfo>;

const INDEX_MAX_PAGES = 20;

/**
 * Dựng chỉ mục lô từ **toàn đợt** (không lọc theo bộ lọc đang xem), tuần tự từng trang, tối đa 20 trang.
 * Dừng sớm khi đã tìm đủ `wanted`. Khóa là `lotId` (không bao giờ ghép theo vị trí).
 */
export async function buildLotIndex(id: number, wanted: ReadonlySet<number>, signal?: AbortSignal): Promise<LotIndex> {
  const index: LotIndex = new Map();
  const missing = new Set(wanted);
  for (let page = 0; page < INDEX_MAX_PAGES && missing.size > 0; page += 1) {
    const view = await fetchReview(id, { onlyVariance: false, skuId: null, page }, signal);
    const add = (info: LotInfo) => {
      index.set(info.lotId, info);
      missing.delete(info.lotId);
    };
    for (const line of view.lines.items) add(line);
    if (page === 0) for (const lot of view.unlisted) add(lot);
    if (page + 1 >= view.lines.totalPages) break;
  }
  return index;
}

/** Tên hiển thị: chỉ khi chỉ mục khớp cả `lotId` lẫn `skuId`, nếu không thì ID chính xác. */
export function lotLabel(index: LotIndex | null, skuId: number, lotId: number): string {
  const found = index?.get(lotId);
  return found && found.skuId === skuId ? `${found.skuCode} · lô ${found.lotCode}` : `Lô #${lotId} (SKU #${skuId})`;
}

// ---------------------------------------------------------------- lỗi duyệt

export type ConflictLine = { lineId: number; skuId: number; lotId: number };
export type ConflictLot = { skuId: number; lotId: number; currentQty: string | null };
export type ConflictHistory = { skuId: number; lotId: number; at: string; running: string };

export type Conflict =
  | { code: "STOCKTAKE_INCOMPLETE"; uncountedTotal: number; uncountedLines: ConflictLine[]; unlistedTotal: number; unlistedLots: ConflictLot[]; limit: number }
  | { code: "STOCKTAKE_RETROACTIVE"; total: number; lines: ConflictLine[]; limit: number }
  | { code: "STOCKTAKE_HISTORY_NEGATIVE"; total: number; items: ConflictHistory[]; limit: number };

const num = (value: unknown): number | null => (typeof value === "number" && Number.isSafeInteger(value) ? value : null);

/** Đọc danh sách trong lỗi duyệt. Hình dạng không đọc được thì trả `null` (hiện `detail` của Backend). Chỉ có ID, không có mã SKU/lô. */
export function conflictOf(error: unknown): Conflict | null {
  if (!(error instanceof ApiError)) return null;
  const x = error.extensions;
  const lineOf2 = (v: unknown): ConflictLine | null => {
    const o = obj(v);
    const lineId = num(o.lineId);
    const skuId = num(o.skuId);
    const lotId = num(o.lotId);
    return lineId === null || skuId === null || lotId === null ? null : { lineId, skuId, lotId };
  };
  const keep = <T,>(items: (T | null)[]): T[] => items.filter((item): item is T => item !== null);
  const limit = num(x.limit) ?? CONFLICT_LIMIT;
  if (error.code === "STOCKTAKE_INCOMPLETE") {
    const uncountedTotal = num(x.uncountedTotal);
    const unlistedTotal = num(x.unlistedTotal);
    if (uncountedTotal === null || unlistedTotal === null) return null;
    return {
      code: error.code,
      uncountedTotal,
      uncountedLines: keep(list(x.uncountedLines).map(lineOf2)),
      unlistedTotal,
      unlistedLots: keep(
        list(x.unlistedLots).map((v) => {
          const o = obj(v);
          const skuId = num(o.skuId);
          const lotId = num(o.lotId);
          return skuId === null || lotId === null ? null : { skuId, lotId, currentQty: maybeQty(o.currentQty) };
        }),
      ),
      limit,
    };
  }
  if (error.code === "STOCKTAKE_RETROACTIVE") {
    const total = num(x.total);
    return total === null ? null : { code: error.code, total, lines: keep(list(x.lines).map(lineOf2)), limit };
  }
  if (error.code === "STOCKTAKE_HISTORY_NEGATIVE") {
    const total = num(x.total);
    if (total === null) return null;
    return {
      code: error.code,
      total,
      items: keep(
        list(x.items).map((v) => {
          const o = obj(v);
          const skuId = num(o.skuId);
          const lotId = num(o.lotId);
          const running = maybeQty(o.running);
          return skuId === null || lotId === null || typeof o.at !== "string" || running === null ? null : { skuId, lotId, at: o.at, running };
        }),
      ),
      limit,
    };
  }
  return null;
}

/** Mọi `lotId` xuất hiện trong lỗi (để dựng chỉ mục tên). */
export function conflictLotIds(conflict: Conflict): Set<number> {
  const ids = new Set<number>();
  if (conflict.code === "STOCKTAKE_INCOMPLETE") {
    for (const line of conflict.uncountedLines) ids.add(line.lotId);
    for (const lot of conflict.unlistedLots) ids.add(lot.lotId);
  } else if (conflict.code === "STOCKTAKE_RETROACTIVE") {
    for (const line of conflict.lines) ids.add(line.lotId);
  } else {
    for (const item of conflict.items) ids.add(item.lotId);
  }
  return ids;
}

/** Số mục bị cắt khỏi danh sách (Backend chỉ trả tối đa `limit`). */
export function conflictRemainder(total: number, shown: number): number {
  return Math.max(0, total - shown);
}
