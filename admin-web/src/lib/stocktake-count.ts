import { plainDecimal } from "@/lib/exact-decode";
import { field, isObject, JsonNumber, literalOf, parseJsonExact, stringifyExact, type JsonNode } from "@/lib/exact-json";
import { parseCountInput } from "@/lib/form/quantity";
import { withQuery } from "@/lib/inventory";
import { ApiError } from "@/lib/problem";
import { fetchJsonText, sendBody, type ExactResponse } from "@/lib/raw-fetch";

/**
 * Màn đếm kiểm kê (đợt 4.5d, docs/72). **Đếm mù (QĐ-B1) thực thi ở biên dữ liệu.**
 *
 * Backend trả `systemQty`, `currentQty`, `variance`, `variancePercent`, `withVariance` cho mọi vai trò (đã chốt, không đổi Backend).
 * Mọi phản hồi của màn đếm đi qua các bộ đọc danh sách trắng ở file này: chỉ những trường được liệt kê mới được **sao chép** sang
 * kết quả, nên các số trên không bao giờ vào state, cache React Query, kho nháp của tab, props hay DOM. Lỗi ghi cũng bị lọc
 * (`blindError`): `extensions` của `NOTE_REQUIRED` mang `systemQty/countedQty/variance`, và mọi lỗi khác chỉ giữ khóa trong danh sách trắng.
 * Đây là quy ước giao diện, KHÔNG phải bảo mật: người xem phản hồi mạng (DevTools) vẫn thấy các số đó.
 */

export const COUNT_PAGE_SIZE = 50;
export const HISTORY_PAGE_SIZE = 20;
export const NOTE_MIN = 3;
export const NOTE_MAX = 200;
export const NOTE_REQUIRED_TEXT = "Số đếm chênh lệch đáng kể so với hệ thống, cần ghi chú 3-200 ký tự.";

export type PersonRef = { id: number; name: string };

/** Một dòng kiểm kê khi đếm mù. `countedQty` là chuỗi chữ số gốc của Backend (đơn vị gốc của SKU), không qua `Number`. */
export type BlindLine = {
  id: number;
  lotId: number;
  skuId: number;
  skuCode: string;
  skuName: string;
  baseUnit: string;
  lotCode: string;
  expiryDate: string | null;
  countedQty: string | null;
  countedAt: string | null;
  countedBy: PersonRef | null;
  note: string | null;
  countCount: number;
};

/** Lô chưa có dòng. Không có `currentQty`. */
export type BlindUnlisted = { skuId: number; skuCode: string; skuName: string; baseUnit: string; lotId: number; lotCode: string; expiryDate: string | null };

/** `withVariance` chỉ có khi đợt **không** còn DRAFT (kết quả đã chốt): bộ đọc tự quyết theo `status` trong chính phản hồi. */
export type BlindSummary = { lines: number; counted: number; uncounted: number; withVariance?: number };

export type BlindStocktake = {
  id: number;
  status: string;
  reason: string | null;
  locationCode: string;
  createdAt: string;
  createdBy: PersonRef | null;
  summary: BlindSummary;
  lines: { items: BlindLine[]; page: number; size: number; totalItems: number; totalPages: number };
  unlisted: BlindUnlisted[];
  unlistedTotal: number;
  unlistedLimit: number;
};

/** Một lần đếm (bản chụp). Không có `systemQty`, `variance`, `variancePercent`. */
export type BlindCount = {
  id: number;
  lineId: number;
  stocktakeId: number;
  skuId: number;
  skuCode: string;
  skuName: string;
  baseUnit: string;
  lotId: number;
  lotCode: string;
  expiryDate: string | null;
  countedQty: string;
  countedAt: string;
  countedBy: PersonRef;
  note: string | null;
  source: string;
  superseded: boolean;
};

export type BlindHistory = { items: BlindCount[]; page: number; size: number; totalItems: number; totalPages: number };

// ---------------------------------------------------------------- bộ đọc danh sách trắng

const bad = (what: string): never => {
  throw new ApiError(200, "BAD_RESPONSE", `Phản hồi của máy chủ không đọc được (${what}).`);
};

const text = (node: JsonNode | undefined, what: string): string => (typeof node === "string" ? node : bad(what));
const maybeText = (node: JsonNode | undefined): string | null => (typeof node === "string" ? node : null);

/** ID đã được `fetchJsonText`/`sendBody` kiểm trên chữ gốc (`UNSAFE_ID`), nên `Number` ở đây chính xác. */
function whole(node: JsonNode | undefined, what: string): number {
  const literal = literalOf(node);
  const value = literal === null ? NaN : Number(literal);
  return Number.isSafeInteger(value) ? value : bad(what);
}

/** Số lượng đơn vị gốc: chuỗi chữ số gốc, không làm tròn. */
function quantityText(node: JsonNode | undefined, what: string): string {
  const literal = literalOf(node);
  return literal === null ? bad(what) : plainDecimal(literal);
}

const person = (node: JsonNode | undefined): PersonRef | null =>
  isObject(node) ? { id: whole(field(node, "id"), "người đếm"), name: maybeText(field(node, "fullName")) ?? "" } : null;

function skuAndLot(node: JsonNode | undefined, lotNode: JsonNode | undefined) {
  return {
    skuId: whole(field(node, "id"), "SKU"),
    skuCode: text(field(node, "code"), "mã SKU"),
    skuName: text(field(node, "name"), "tên SKU"),
    baseUnit: text(field(node, "baseUnit"), "đơn vị gốc"),
    lotId: whole(field(lotNode, "id"), "lô"),
    lotCode: text(field(lotNode, "code"), "mã lô"),
    expiryDate: maybeText(field(lotNode, "expiryDate")),
  };
}

function lineOf(node: JsonNode): BlindLine {
  const counted = field(node, "countedQty");
  return {
    id: whole(field(node, "id"), "dòng"),
    ...skuAndLot(field(node, "sku"), field(node, "lot")),
    countedQty: counted instanceof JsonNumber ? quantityText(counted, "số đếm") : null,
    countedAt: maybeText(field(node, "countedAt")),
    countedBy: person(field(node, "countedBy")),
    note: maybeText(field(node, "note")),
    countCount: whole(field(node, "countCount"), "số lần đếm"),
  };
}

function unlistedOf(node: JsonNode): BlindUnlisted {
  return skuAndLot(field(node, "sku"), field(node, "lot"));
}

const items = (node: JsonNode | undefined): JsonNode[] => (Array.isArray(node) ? node : []);

function pageOf<T>(node: JsonNode | undefined, read: (item: JsonNode) => T) {
  return {
    items: items(field(node, "items")).map(read),
    page: whole(field(node, "page"), "trang"),
    size: whole(field(node, "size"), "cỡ trang"),
    totalItems: whole(field(node, "totalItems"), "tổng số"),
    totalPages: whole(field(node, "totalPages"), "tổng số trang"),
  };
}

/** Đọc `GET /api/stocktakes/{id}`. `includeLines: false` bỏ hẳn bảng dòng (khối tóm tắt ở trang chứng từ). */
export function toBlindStocktake(raw: string, includeLines = true): BlindStocktake {
  const root = parseJsonExact(raw);
  const status = text(field(root, "status"), "trạng thái");
  const summary = field(root, "summary");
  const blind: BlindSummary = {
    lines: whole(field(summary, "lines"), "tổng dòng"),
    counted: whole(field(summary, "counted"), "đã đếm"),
    uncounted: whole(field(summary, "uncounted"), "chưa đếm"),
  };
  // Chỉ khi đợt đã đóng. Đợt DRAFT: con số này không bao giờ ra khỏi hàm.
  if (status !== "DRAFT") blind.withVariance = whole(field(summary, "withVariance"), "có chênh lệch");
  return {
    id: whole(field(root, "id"), "đợt"),
    status,
    reason: maybeText(field(root, "reason")),
    locationCode: maybeText(field(root, "locationCode")) ?? "",
    createdAt: maybeText(field(root, "createdAt")) ?? "",
    createdBy: person(field(root, "createdBy")),
    summary: blind,
    lines: includeLines ? pageOf(field(root, "lines"), lineOf) : { items: [], page: 0, size: 0, totalItems: 0, totalPages: 0 },
    unlisted: includeLines ? items(field(root, "unlistedLots")).map(unlistedOf) : [],
    unlistedTotal: includeLines ? whole(field(root, "unlistedTotal"), "lô chưa có dòng") : 0,
    unlistedLimit: includeLines ? whole(field(root, "unlistedLimit"), "giới hạn") : 0,
  };
}

export function toBlindCount(node: JsonNode | undefined): BlindCount {
  return {
    id: whole(field(node, "id"), "lần đếm"),
    lineId: whole(field(node, "lineId"), "dòng"),
    stocktakeId: whole(field(node, "stocktakeId"), "đợt"),
    ...skuAndLot(field(node, "sku"), field(node, "lot")),
    countedQty: quantityText(field(node, "countedQty"), "số đếm"),
    countedAt: text(field(node, "countedAt"), "giờ đếm"),
    countedBy: person(field(node, "countedBy")) ?? { id: 0, name: "" },
    note: maybeText(field(node, "note")),
    source: maybeText(field(node, "source")) ?? "",
    superseded: field(node, "superseded") === true,
  };
}

export function toBlindHistory(raw: string): BlindHistory {
  return pageOf(parseJsonExact(raw), toBlindCount);
}

// ---------------------------------------------------------------- lỗi

/** Trường mở rộng của lỗi được giữ lại. Mọi trường khác (`systemQty`, `countedQty`, `variance`...) bị bỏ. */
const SAFE_EXTENSIONS = new Set(["field", "lotId", "skuId"]);

/** Bản sao lỗi không mang số hệ thống. Dùng cho mọi lỗi của màn đếm trước khi vào state hoặc thông báo. */
export function blindError(error: unknown): unknown {
  if (!(error instanceof ApiError)) return error;
  const extensions = Object.fromEntries(Object.entries(error.extensions).filter(([key]) => SAFE_EXTENSIONS.has(key)));
  if (error.code === "NOTE_REQUIRED") {
    // Câu cố định, không dùng `detail` của Backend.
    return new ApiError(error.status, error.code, NOTE_REQUIRED_TEXT, error.correlationId, [], null, { field: "note" });
  }
  return new ApiError(error.status, error.code, error.detail, error.correlationId, error.errors, error.retryAfterSeconds, extensions);
}

// ---------------------------------------------------------------- đọc và ghi

export type CountFilters = { counted: "all" | "yes" | "no"; skuId: number | null; page: number };

export const DEFAULT_FILTERS: CountFilters = { counted: "all", skuId: null, page: 0 };

/** Không bao giờ gửi `hasVariance`. */
export const stocktakeViewPath = (id: number, filters: CountFilters, size = COUNT_PAGE_SIZE): string =>
  withQuery(`/api/stocktakes/${id}`, {
    counted: filters.counted === "all" ? undefined : filters.counted === "yes" ? "true" : "false",
    skuId: filters.skuId ?? undefined,
    page: filters.page,
    size,
  });

export async function fetchBlindStocktake(id: number, filters: CountFilters, signal?: AbortSignal, size = COUNT_PAGE_SIZE): Promise<BlindStocktake> {
  return toBlindStocktake(await fetchJsonText(stocktakeViewPath(id, filters, size), signal));
}

/** Chỉ phần tóm tắt (khối trên trang chứng từ): đợt DRAFT không bao giờ có `withVariance`. */
export async function fetchBlindSummary(id: number, signal?: AbortSignal): Promise<BlindStocktake> {
  return toBlindStocktake(await fetchJsonText(`/api/stocktakes/${id}?size=1`, signal), false);
}

export async function fetchBlindHistory(id: number, lotId: number, page: number, signal?: AbortSignal): Promise<BlindHistory> {
  return toBlindHistory(await fetchJsonText(withQuery(`/api/stocktakes/${id}/counts`, { lotId, page, size: HISTORY_PAGE_SIZE }), signal));
}

export type CountResult = { count: BlindCount; replayed: boolean; status: number };

/**
 * Gửi đúng chuỗi thân đã lưu. Phản hồi thành công được rút gọn ngay (danh sách trắng); lỗi bị lọc (`blindError`).
 * Phản hồi này là **bản chụp lần đếm đó** (replay: lần đếm cũ), nơi gọi không được dùng nó thay số hiện hành.
 */
export async function postCount(stocktakeId: number, body: string, userId: number): Promise<CountResult> {
  let response: ExactResponse<unknown>;
  try {
    response = await sendBody<unknown>(`/api/stocktakes/${stocktakeId}/counts`, body, { userId });
  } catch (error) {
    throw blindError(error);
  }
  const { data, status, replayed } = response;
  // `data` đã được giải mã thành object thường; đọc lại qua cùng bộ đọc bằng cách mã hóa lại là thừa, nên chọn trường tại chỗ.
  return { count: pickCount(data), replayed, status };
}

function pickCount(data: unknown): BlindCount {
  const d = (data ?? {}) as Record<string, unknown>;
  const sku = (d.sku ?? {}) as Record<string, unknown>;
  const lot = (d.lot ?? {}) as Record<string, unknown>;
  const by = (d.countedBy ?? {}) as Record<string, unknown>;
  const num = (v: unknown, what: string): number => (typeof v === "number" ? v : bad(what));
  const str = (v: unknown, what: string): string => (typeof v === "string" ? v : bad(what));
  const qty = d.countedQty;
  return {
    id: num(d.id, "lần đếm"),
    lineId: num(d.lineId, "dòng"),
    stocktakeId: num(d.stocktakeId, "đợt"),
    skuId: num(sku.id, "SKU"),
    skuCode: str(sku.code, "mã SKU"),
    skuName: str(sku.name, "tên SKU"),
    baseUnit: str(sku.baseUnit, "đơn vị gốc"),
    lotId: num(lot.id, "lô"),
    lotCode: str(lot.code, "mã lô"),
    expiryDate: typeof lot.expiryDate === "string" ? lot.expiryDate : null,
    countedQty: typeof qty === "number" || typeof qty === "string" ? String(qty) : bad("số đếm"),
    countedAt: str(d.countedAt, "giờ đếm"),
    countedBy: { id: typeof by.id === "number" ? by.id : 0, name: typeof by.fullName === "string" ? by.fullName : "" },
    note: typeof d.note === "string" ? d.note : null,
    source: typeof d.source === "string" ? d.source : "",
    superseded: d.superseded === true,
  };
}

// ---------------------------------------------------------------- nội dung gửi

export type CountInput = { qty: string; unitId: string; note: string; noteOpen: boolean };

export const emptyInput = (baseUnitId: string): CountInput => ({ qty: "", unitId: baseUnitId, note: "", noteOpen: false });

export type CountProblems = Partial<Record<"qty" | "note", string>>;

export function inputProblems(input: CountInput): CountProblems {
  const problems: CountProblems = {};
  const qty = parseCountInput(input.qty);
  if (input.qty.trim() === "") problems.qty = "Nhập số đếm (0 là hợp lệ)";
  else if (!qty.ok) problems.qty = qty.message;
  const note = input.note.trim();
  if (input.noteOpen && (note.length < NOTE_MIN || note.length > NOTE_MAX)) problems.note = `Ghi chú ${NOTE_MIN}-${NOTE_MAX} ký tự`;
  else if (note !== "" && (note.length < NOTE_MIN || note.length > NOTE_MAX)) problems.note = `Ghi chú ${NOTE_MIN}-${NOTE_MAX} ký tự`;
  return problems;
}

/** Nội dung nghiệp vụ của một lần đếm (không có `requestId`). Ghi chú rỗng thì không gửi. */
export function countPayload(lotId: number, input: CountInput) {
  const parsed = parseCountInput(input.qty);
  if (!parsed.ok) throw new Error("Số đếm chưa được kiểm tra trước khi gửi.");
  const note = input.note.trim();
  return { lotId, unitId: Number(input.unitId), enteredQty: new JsonNumber(parsed.literal), note: note === "" ? undefined : note };
}

/** Thân gửi đi: `requestId` đứng đầu, `enteredQty` đúng từng chữ số người dùng nhập. */
export const countBody = (payload: ReturnType<typeof countPayload>) => (requestId: string) => stringifyExact({ requestId, ...payload });

// ---------------------------------------------------------------- đối chiếu tiến độ (N6)

/**
 * Số dòng mà `totalItems` phải bằng, theo bộ lọc. `summary` tính trên **toàn đợt**, nên chỉ so khi bộ lọc không giới hạn theo SKU;
 * lọc theo SKU thì không có gì để so (trả `null`). Dòng "vừa lưu" giữ lại trên giao diện không nằm trong `totalItems`.
 */
export function expectedTotal(summary: BlindSummary, filters: Pick<CountFilters, "counted" | "skuId">): number | null {
  if (filters.skuId !== null) return null;
  return filters.counted === "all" ? summary.lines : filters.counted === "yes" ? summary.counted : summary.uncounted;
}

export type Reconcile = { ok: true } | { ok: false; expected: number; actual: number };

export function reconcile(view: BlindStocktake, filters: Pick<CountFilters, "counted" | "skuId">): Reconcile {
  const expected = expectedTotal(view.summary, filters);
  return expected === null || expected === view.lines.totalItems ? { ok: true } : { ok: false, expected, actual: view.lines.totalItems };
}

/** Đã đếm xong khi mọi dòng có số đếm **và** không còn lô chưa có dòng. Chỉ để hiển thị; Backend quyết định khi duyệt. */
export const countingFinished = (view: BlindStocktake): boolean => view.summary.uncounted === 0 && view.unlistedTotal === 0;

// ---------------------------------------------------------------- khóa nháp từng dòng

/** Tên "form" trong kho nháp chung (`draft-store`): đăng xuất và cảnh báo chưa rõ kết quả dùng chung cơ chế có sẵn. */
export const countForm = (stocktakeId: number, lotId: number): string => `count:${stocktakeId}:${lotId}`;

export function parseCountForm(form: string): { stocktakeId: number; lotId: number } | null {
  const match = /^count:(\d+):(\d+)$/.exec(form);
  return match ? { stocktakeId: Number(match[1]), lotId: Number(match[2]) } : null;
}
