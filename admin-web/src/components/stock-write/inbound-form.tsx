"use client";

import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import { useSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { AlertDialog } from "radix-ui";
import { ErrorAlert } from "@/components/ui/error-alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { dialogOverlay, dialogPanel } from "@/components/ui/styles";
import { apiFetch, asApiError } from "@/lib/api";
import type { CurrentUser } from "@/lib/auth";
import { plainDecimal, type Quantity } from "@/lib/exact-decode";
import { field, JsonNumber, literalOf, parseJsonExact, stringifyExact } from "@/lib/exact-json";
import { parsePriceInput, parseQuantityInput } from "@/lib/form/quantity";
import { canManageCatalog } from "@/lib/form/roles";
import { formatDate, formatQuantity, formatWithUnit, type BaseUnit } from "@/lib/format";
import { isOpenOrder, openOrdersKey, type ExpectedOrder } from "@/lib/expected-orders";
import { fetchExact } from "@/lib/raw-fetch";
import { fetchSkuExact, skuKey, unitFactorText, type ExactSku } from "@/lib/skus";
import type { ApiError } from "@/lib/problem";
import { INVENTORY_KEY, withQuery } from "@/lib/inventory";
import type { Page } from "@/lib/page";
import type { DocumentListItem } from "@/lib/documents";
import { bodyHasPrice, stripPrices, PRICED_FORMS, type PricedForm } from "@/lib/draft-prices";
import { appendFlag, canOpenDocument, lineErrors, newLineBase, vietnamTime, withoutKey, type LineBase } from "@/lib/stock-write";
import { useDraft } from "@/lib/use-draft";
import { LineTable } from "./line-table";
import { PreviewPanel, type PreviewLine } from "./preview-panel";
import { SkuPicker } from "./sku-picker";
import { UnresolvedPanel } from "./unresolved-panel";
import { useDocumentSubmit } from "./use-document-submit";

// ---------------------------------------------------------------- trường, kiểm tra trước khi gửi, thân request

/** `expectedOrderId`: chỉ phiếu Nhập kho (đợt 4.6; docs/28 mục 5.1). Tùy chọn để nháp cũ chưa có trường này vẫn đọc được. */
export type ReceiptLine = LineBase & { lotCode: string; expiryDate: string; unitCost: string; expectedOrderId?: string };
export type ReceiptData = { note: string; occurredAt: string; lines: ReceiptLine[] };

export type ReceiptPreview = {
  lines: (PreviewLine & { expiryDate?: string | null })[];
  requiresConfirmation: boolean;
  largeQuantities: LargeQuantity[];
  warnings: { code: string; skuId: number; lotCode: string | null; expiryDate: string; daysLeft: number }[];
};

export type LargeQuantity = { skuId: number; requestedBaseQty: Quantity; thresholdBaseQty: Quantity };

export const newReceiptLine = (): ReceiptLine => ({ ...newLineBase(), lotCode: "", expiryDate: "", unitCost: "", expectedOrderId: "" });
export const emptyReceipt = (): ReceiptData => ({ note: "", occurredAt: "", lines: [newReceiptLine()] });

const LOT_CODE = /^[\p{L}\p{N}][\p{L}\p{N}._/ -]*$/u;

export type LineProblems = Partial<Record<"skuId" | "unitId" | "enteredQty" | "lotCode" | "expiryDate" | "unitCost" | "expectedOrderId", string>>;

/** `trackExpiry` là `undefined` khi chưa tải xong chi tiết SKU: chưa cho gửi. `priced`: người dùng được nhập giá. */
export function checkReceiptLine(line: ReceiptLine, trackExpiry: boolean | undefined, priced: boolean): LineProblems {
  const problems: LineProblems = {};
  if (line.skuId === null) problems.skuId = "Chọn SKU";
  else if (trackExpiry === undefined) problems.skuId = "Chưa tải xong thông tin SKU";
  if (line.unitId === "") problems.unitId = "Chọn đơn vị";
  const quantity = parseQuantityInput(line.qty);
  if (!quantity.ok) problems.enteredQty = line.qty.trim() === "" ? "Nhập số lượng" : quantity.message;
  const lot = line.lotCode.trim();
  if (lot !== "" && (lot.length > 50 || !LOT_CODE.test(lot))) problems.lotCode = "Tối đa 50 ký tự chữ, số, . _ / - và khoảng trắng";
  if (trackExpiry && line.expiryDate === "") problems.expiryDate = "SKU này bắt buộc có hạn dùng";
  if (priced && line.unitCost.trim() !== "") {
    const price = parsePriceInput(line.unitCost);
    if (!price.ok) problems.unitCost = price.message;
  }
  return problems;
}

/** `orders`: phiếu Nhập kho gửi `expectedOrderId`; tồn đầu không bao giờ gửi (Backend trả 422, docs/23 E4). */
type Options = { priced: boolean; trackExpiry: (skuId: number) => boolean | undefined; orders?: boolean };

/** Chỉ gọi khi mọi dòng đã hợp lệ. Số lượng và giá đi bằng chữ số nguyên văn (`JsonNumber`). */
function literal(parsed: ReturnType<typeof parseQuantityInput>): JsonNumber {
  if (!parsed.ok) throw new Error("Dòng chưa được kiểm tra trước khi gửi.");
  return new JsonNumber(parsed.literal);
}

export function receiptPayload(data: ReceiptData, { priced, trackExpiry, orders = false }: Options) {
  return {
    // STAFF không gửi thời điểm và giá; không gửi thời điểm thì Backend lấy giờ server (Q5).
    occurredAt: priced && data.occurredAt !== "" ? (vietnamTime(data.occurredAt) ?? undefined) : undefined,
    note: data.note.trim() || undefined,
    lines: data.lines.map((line) => ({
      skuId: line.skuId!,
      unitId: Number(line.unitId),
      enteredQty: literal(parseQuantityInput(line.qty)),
      lotCode: line.lotCode.trim() || undefined,
      expiryDate: trackExpiry(line.skuId!) ? line.expiryDate : undefined,
      unitCost: priced && line.unitCost.trim() !== "" ? literal(parsePriceInput(line.unitCost)) : undefined,
      expectedOrderId: orders && /^[1-9]\d{0,14}$/.test(line.expectedOrderId ?? "") ? Number(line.expectedOrderId) : undefined,
    })),
  };
}

/** Xem trước không nhận mã lô, giá, ghi chú. */
export function previewPayload(payload: ReturnType<typeof receiptPayload>) {
  return {
    occurredAt: payload.occurredAt,
    // `expectedOrderId` chỉ có mặt khi dòng gắn đơn: phiếu không gắn đơn giữ nguyên thân xem trước như trước đợt 4.6.
    lines: payload.lines.map(({ skuId, unitId, enteredQty, expiryDate, expectedOrderId }) => ({
      skuId,
      unitId,
      enteredQty,
      expiryDate,
      ...(expectedOrderId === undefined ? {} : { expectedOrderId }),
    })),
  };
}

export const receiptBody = (payload: ReturnType<typeof receiptPayload>, confirmLargeQuantity: boolean) => (requestId: string) =>
  stringifyExact({ requestId, ...payload, confirmLargeQuantity: confirmLargeQuantity || undefined });

export { bodyHasPrice };

// ---------------------------------------------------------------- giao diện

type Document = { id: number };

/** Hai loại phiếu dùng chung một form (đợt 4.4c). Mọi khác biệt nằm ở đây, không rải `if` theo loại trong form. */
export type InboundKind = "RECEIPT" | "OPENING";
type KindConfig = {
  /** Khóa nháp: mỗi loại phiếu một nháp và một `requestId` riêng. */
  form: PricedForm;
  title: string;
  confirmTitle: string;
  writePath: string;
  /** Chỉ phiếu nhập có xác nhận số lượng lớn; tồn đầu không bao giờ gửi `confirmLargeQuantity`. */
  largeQuantity: boolean;
  /** Xem trước luôn đi qua `/api/receipts/preview` (Q6, docs/58 mục 2.1). */
  previewPath: string;
};
const KINDS: Record<InboundKind, KindConfig> = {
  RECEIPT: { form: "receipt", title: "Nhập kho", confirmTitle: "Ghi sổ phiếu nhập?", writePath: "/api/receipts", largeQuantity: true, previewPath: "/api/receipts/preview" },
  OPENING: { form: "opening", title: "Tồn đầu kỳ", confirmTitle: "Ghi sổ phiếu tồn đầu?", writePath: "/api/openings", largeQuantity: false, previewPath: "/api/receipts/preview" },
};

const REDACTED =
  "Vai trò đã bị hạ nên giá nhập đã được gỡ khỏi trình duyệt; nội dung này không gửi lại được nữa. Đưa mã yêu cầu trên cho quản lý để đối chiếu Chứng từ (theo người tạo, giờ và dòng hàng).";
const STAFF_DISCARD = "Chỉ quản lý hoặc chủ sở hữu được bỏ yêu cầu chưa rõ kết quả. Hãy báo quản lý kiểm tra Chứng từ.";
const PRICE_BLOCKED =
  "Nội dung đã gửi có giá nhập, được tạo khi bạn còn quyền quản lý, nên vai trò hiện tại không gửi lại được. Hãy đưa mã yêu cầu trên cho quản lý để cùng kiểm tra Chứng từ.";

/** Tóm tắt thân request đã gửi, đọc số từ chữ gốc. Không bao giờ hiện giá. */
function SentSummary({ body, sku }: { body: string; sku: (id: number) => string }) {
  const lines = field(parseJsonExact(body), "lines");
  return (
    <ul className="list-inside list-disc">
      {(Array.isArray(lines) ? lines : []).map((line, index) => {
        const lot = field(line, "lotCode");
        return (
          <li key={index}>
            {sku(Number(literalOf(field(line, "skuId"))))}: số lượng {formatQuantity(plainDecimal(literalOf(field(line, "enteredQty")) ?? ""))}
            {typeof lot === "string" ? `, lô ${lot}` : ""}
          </li>
        );
      })}
    </ul>
  );
}

/** SKU đã có phiếu tồn đầu **đang ghi sổ** (không tính phiếu đã đảo hoặc đã hủy). Đọc không được thì không cảnh báo. */
function useExistingOpenings(skuIds: number[], enabled: boolean) {
  const queries = useQueries({
    queries: skuIds.map((id) => ({
      queryKey: [INVENTORY_KEY, "openings-posted", id],
      enabled,
      queryFn: ({ signal }: { signal: AbortSignal }) => apiFetch<Page<DocumentListItem>>(withQuery("/api/documents", { type: "OPENING", status: "POSTED", skuId: id, size: 1 }), { signal }),
    })),
  });
  return new Map(skuIds.flatMap((id, index) => (queries[index]?.data && queries[index].data.totalItems > 0 ? [[id, queries[index].data] as const] : [])));
}

/** Phiếu Nhập kho (đợt 4.4b; docs/56) hoặc Tồn đầu kỳ (đợt 4.4c; docs/58): cùng khung, khác cấu hình. */
export function InboundForm({ kind }: { kind: InboundKind }) {
  const config = KINDS[kind];
  const { user } = useSession();
  const router = useRouter();
  const client = useQueryClient();
  const [roleError, setRoleError] = useState<ApiError | null>(null);
  const priced = canManageCatalog(user.role);
  const [initial] = useState(emptyReceipt);
  const draft = useDraft<ReceiptData>(user.id, config.form, initial);
  const flow = useDocumentSubmit<ReceiptData, ReceiptPreview, Document>({ draft, previewPath: config.previewPath, writePath: config.writePath });
  const [checked, setChecked] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [sure, setSure] = useState(false);
  const [resending, setResending] = useState(false);
  const { data } = draft;
  // Giữ khung "chưa rõ" trong lúc đang gửi lại.
  const showUnresolved = draft.unresolved || resending;

  const ids = [...new Set(data.lines.flatMap((line) => (line.skuId === null ? [] : [line.skuId])))];
  const skus = useQueries({ queries: ids.map((id) => ({ queryKey: skuKey(id), queryFn: ({ signal }: { signal: AbortSignal }) => fetchSkuExact(id, signal) })) });
  const byId = new Map<number, ExactSku>(skus.flatMap((query) => (query.data ? [[query.data.sku.id, query.data] as const] : [])));
  const trackExpiry = (id: number) => byId.get(id)?.sku.trackExpiry;

  // Hạ xuống STAFF: nháp **chưa gửi** bỏ giá và thời điểm. Lần gửi chưa rõ kết quả thì không đụng vào (Q8).
  // Lần gửi chưa rõ thì thân đã gửi cũng bị gỡ giá (còn `requestId` và dòng hàng để đối soát), và từ đó không gửi lại được.
  const hasHidden = !priced && !draft.busy && (data.occurredAt !== "" || data.lines.some((line) => line.unitCost !== ""));
  const sentHasPrice = !priced && !draft.busy && draft.sent !== undefined && !draft.sent.redacted && bodyHasPrice(draft.sent.body);
  useEffect(() => {
    if (hasHidden) draft.setData({ ...data, occurredAt: "", lines: data.lines.map((line) => ({ ...line, unitCost: "" })) });
    if (sentHasPrice && draft.sent) draft.redact(withoutKey(draft.sent.body, "unitCost"));
  });

  // Nháp của loại phiếu kia (không đang mở ở trang này) cũng không được giữ giá khi vai trò đã bị hạ.
  useEffect(() => {
    if (!priced) stripPrices(user.id, PRICED_FORMS.filter((form) => form !== config.form));
  }, [priced, user.id, config.form]);

  const problems = data.lines.map((line) => checkReceiptLine(line, line.skuId === null ? undefined : trackExpiry(line.skuId), priced));
  const headerProblems = {
    note: data.note.trim().length > 500 ? "Tối đa 500 ký tự" : undefined,
    occurredAt: priced && data.occurredAt !== "" && vietnamTime(data.occurredAt) === null ? "Thời điểm không hợp lệ" : undefined,
  };
  const valid = problems.every((line) => Object.keys(line).length === 0) && !headerProblems.note && !headerProblems.occurredAt;
  const payload = valid ? receiptPayload(data, { priced, trackExpiry, orders: kind === "RECEIPT" }) : null;
  const previewBody = payload ? previewPayload(payload) : null;
  // Bản xem trước chỉ dùng được khi nội dung còn đúng như lúc xem.
  const signature = previewBody ? stringifyExact(previewBody) : "";
  const preview = flow.preview && flow.preview.signature === signature ? flow.preview.data : null;

  const serverLines = lineErrors(flow.failure);
  const locked = draft.busy || draft.unresolved || flow.done !== null;
  const redacted = draft.sent?.redacted === true;
  const priceBlocked = !priced && draft.sent !== undefined && !redacted && bodyHasPrice(draft.sent.body);
  const needsConfirmation = config.largeQuantity && flow.failure?.code === "CONFIRMATION_REQUIRED" && draft.sent !== undefined && !priceBlocked && !redacted;
  const skuName = (id: number) => byId.get(id)?.sku.code ?? data.lines.find((line) => line.skuId === id)?.skuLabel ?? `SKU #${id}`;

  function setLines(lines: ReceiptLine[]) {
    flow.clearFailure();
    draft.setData({ ...data, lines });
  }
  const setLine = (index: number, patch: Partial<ReceiptLine>) => setLines(data.lines.map((line, at) => (at === index ? { ...line, ...patch } : line)));

  async function runPreview() {
    setChecked(true);
    if (previewBody && !locked) await flow.runPreview(previewBody, signature);
  }

  function opened(document: Document | null) {
    if (document && canOpenDocument(document.id)) router.push(`/documents/${document.id}`);
  }

  /**
   * Trang có thể còn giữ vai trò cũ: trước khi gửi lại thân có giá thì đọc lại vai trò (QĐ4).
   * Không đọc được hoặc không còn quyền thì không gửi; thân request giữ nguyên.
   */
  async function mayResend(): Promise<boolean> {
    setRoleError(null);
    if (!draft.sent || draft.sent.redacted) return false;
    if (!bodyHasPrice(draft.sent.body)) return true;
    try {
      const me = await apiFetch<CurrentUser>("/api/auth/me");
      if (canManageCatalog(me.role)) return true;
      void client.invalidateQueries({ queryKey: ["me"] });
      return false;
    } catch (error) {
      setRoleError(asApiError(error));
      return false;
    }
  }

  async function resend(amend?: (body: string) => string) {
    setResending(draft.unresolved);
    try {
      if (!(await mayResend())) return;
      opened(await flow.resend(amend));
    } finally {
      setResending(false);
    }
  }

  async function post() {
    if (!payload || !preview) return;
    setConfirming(false);
    opened(await flow.submit(payload, receiptBody(payload, config.largeQuantity && preview.requiresConfirmation)));
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void runPreview();
    }
  }

  const problem = (index: number, name: keyof LineProblems) => serverLines[index]?.[name] ?? (checked ? problems[index]?.[name] : undefined);
  const existing = useExistingOpenings(ids, kind === "OPENING" && priced);
  const largeList = (items: LargeQuantity[]) => (
    <ul className="list-inside list-disc">
      {items.map((item, index) => {
        const sku = byId.get(item.skuId)?.sku;
        const unit = sku?.baseUnit ?? "";
        return (
          <li key={index}>
            {skuName(item.skuId)}: nhập {formatWithUnit(item.requestedBaseQty, unit)}, ngưỡng {formatWithUnit(item.thresholdBaseQty, unit)}
          </li>
        );
      })}
    </ul>
  );

  if (flow.done) {
    return (
      <div className="grid max-w-xl gap-3">
        <h1 className="text-xl font-semibold">{config.title}</h1>
        <p role="status">
          Đã ghi sổ phiếu #{flow.done.id}.
          {canOpenDocument(flow.done.id) ? " Đang mở chứng từ…" : " Mã phiếu dài hơn 15 chữ số nên trang chi tiết hiện chưa mở được; tra phiếu trong danh sách Chứng từ."}
        </p>
        <Link href="/documents" className="text-accent underline underline-offset-4">
          Đến Chứng từ
        </Link>
      </div>
    );
  }

  return (
    <div className="grid gap-3" onKeyDown={onKeyDown}>
      <h1 className="text-xl font-semibold">{config.title}</h1>
      {!draft.stored && <p role="alert" className="text-[13px] text-danger">Trình duyệt không lưu được nháp: tải lại trang sẽ mất phiếu và mã yêu cầu.</p>}

      {showUnresolved && (
        <UnresolvedPanel
          requestId={draft.requestId}
          sentAt={draft.sent?.at}
          summary={draft.sent && <SentSummary body={draft.sent.body} sku={skuName} />}
          pending={draft.busy}
          resendBlocked={redacted ? REDACTED : priceBlocked ? PRICE_BLOCKED : draft.sent ? undefined : "Không còn nội dung đã gửi để gửi lại."}
          discardBlocked={priced ? undefined : STAFF_DISCARD}
          onResend={() => void resend()}
          onDiscard={() => {
            draft.startNewRequest();
            flow.reset();
          }}
        />
      )}

      {flow.failure && !(config.largeQuantity && flow.failure.code === "CONFIRMATION_REQUIRED") && <ErrorAlert error={flow.failure} />}
      {roleError && <ErrorAlert error={roleError} />}

      {!showUnresolved && (
        <>
          <fieldset disabled={locked} className="grid min-w-0 items-start gap-3 rounded-panel border border-line bg-surface p-4 shadow-panel sm:grid-cols-2">
            <Field label="Ghi chú" error={headerProblems.note}>
              {(control) => <Input {...control} value={data.note} onChange={(event) => draft.setData({ ...data, note: event.target.value })} />}
            </Field>
            {priced && (
              <Field label="Thời điểm nghiệp vụ (giờ Việt Nam)" hint="Để trống = giờ máy chủ. Lùi tối đa 48 giờ." error={headerProblems.occurredAt}>
                {(control) => <Input {...control} type="datetime-local" value={data.occurredAt} onChange={(event) => draft.setData({ ...data, occurredAt: event.target.value })} />}
              </Field>
            )}
          </fieldset>

          {kind === "OPENING" && (
            <p className="text-[13px] text-muted">Tồn đầu cộng thêm vào tồn hiện có, không thay thế. Ghi lùi tối đa 48 giờ.</p>
          )}

          <LineTable
            lines={data.lines}
            disabled={locked}
            onAdd={() => setLines([...data.lines, newReceiptLine()])}
            onRemove={(index) => setLines(data.lines.filter((_, at) => at !== index))}
          >
            {(line, index) => {
              const exact = line.skuId === null ? undefined : byId.get(line.skuId);
              return (
                <>
                  <div className="min-w-56 flex-[2]">
                    <SkuPicker
                      label="SKU"
                      selected={line.skuLabel}
                      error={problem(index, "skuId")}
                      onSelect={(sku) => setLine(index, { skuId: sku?.id ?? null, skuLabel: sku ? `${sku.code} — ${sku.name}` : "", unitId: "", expiryDate: "", expectedOrderId: "" })}
                    />
                  </div>
                  <div className="min-w-40 flex-1">
                    <Field label="Đơn vị" error={problem(index, "unitId")}>
                      {(control) => (
                        <Select {...control} value={line.unitId} onChange={(event) => setLine(index, { unitId: event.target.value })}>
                          <option value="">—</option>
                          {exact?.sku.units.map((unit) => (
                            <option key={unit.id} value={unit.id}>
                              {unit.code} (× {formatQuantity(unitFactorText(exact, unit))})
                            </option>
                          ))}
                        </Select>
                      )}
                    </Field>
                  </div>
                  <div className="min-w-36 flex-1">
                    <Field label="Số lượng" error={problem(index, "enteredQty")}>
                      {(control) => <Input {...control} inputMode="decimal" className="text-right tabular-nums" value={line.qty} onChange={(event) => setLine(index, { qty: event.target.value })} />}
                    </Field>
                  </div>
                  <div className="min-w-32 flex-1">
                    <Field label="Mã lô" error={problem(index, "lotCode")}>
                      {(control) => <Input {...control} placeholder="Tự sinh" value={line.lotCode} onChange={(event) => setLine(index, { lotCode: event.target.value })} />}
                    </Field>
                  </div>
                  {exact?.sku.trackExpiry && (
                    <div className="min-w-36 flex-1">
                      <Field label="Hạn dùng" error={problem(index, "expiryDate")}>
                        {(control) => <Input {...control} type="date" value={line.expiryDate} onChange={(event) => setLine(index, { expiryDate: event.target.value })} />}
                      </Field>
                    </div>
                  )}
                  {priced && (
                    <div className="min-w-36 flex-1">
                      <Field label="Giá nhập / ĐVT gốc" error={problem(index, "unitCost")}>
                        {(control) => <Input {...control} inputMode="decimal" className="text-right tabular-nums" value={line.unitCost} onChange={(event) => setLine(index, { unitCost: event.target.value })} />}
                      </Field>
                    </div>
                  )}
                  {kind === "RECEIPT" && line.skuId !== null && (
                    <OrderSelect
                      skuId={line.skuId}
                      baseUnit={exact?.sku.baseUnit}
                      value={line.expectedOrderId ?? ""}
                      error={problem(index, "expectedOrderId")}
                      onChange={(value) => setLine(index, { expectedOrderId: value })}
                    />
                  )}
                </>
              );
            }}
          </LineTable>

          {[...existing].map(([id, page]) => {
            const latest = page.items[0];
            return (
              <p key={id} role="status" className="text-[13px] text-warning">
                {skuName(id)} đã có {page.totalItems} phiếu tồn đầu đang ghi sổ
                {latest ? ` (mới nhất #${latest.id}, ${formatDate(latest.occurredAt)})` : ""}. Phiếu mới sẽ cộng thêm vào tồn.
              </p>
            );
          })}

          {preview && (
            <PreviewPanel lines={preview.lines} extra={{ header: "Hạn dùng", cell: (line) => formatDate(line.expiryDate) }}>
              {preview.warnings.map((warning, index) => (
                <p key={index} className="text-[13px] text-danger">
                  Cận hạn: {skuName(warning.skuId)}, hạn {formatDate(warning.expiryDate)} (còn {warning.daysLeft} ngày).
                </p>
              ))}
              {config.largeQuantity && preview.requiresConfirmation && (
                <div className="text-[13px] text-danger">
                  <p>Số lượng lớn bất thường, cần xác nhận khi ghi sổ:</p>
                  {largeList(preview.largeQuantities)}
                </div>
              )}
            </PreviewPanel>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button loading={flow.previewing} disabled={locked} onClick={() => void runPreview()}>
              Xem trước
            </Button>
            <Button
              variant="primary"
              loading={draft.busy}
              disabled={!preview || locked}
              onClick={() => {
                setSure(false);
                setConfirming(true);
              }}
            >
              Ghi sổ
            </Button>
            <span className="text-[13px] text-muted">Ctrl+Enter để xem trước</span>
          </div>
        </>
      )}

      <ConfirmReceipt
        open={confirming}
        title={config.confirmTitle}
        label="Ghi sổ"
        requireCheck={config.largeQuantity && preview?.requiresConfirmation === true}
        sure={sure}
        setSure={setSure}
        onClose={() => setConfirming(false)}
        onConfirm={() => void post()}
      >
        <p>{data.lines.length} dòng. Phiếu đã ghi sổ không sửa được.</p>
        {config.largeQuantity && preview?.requiresConfirmation && largeList(preview.largeQuantities)}
      </ConfirmReceipt>

      {/* Backend yêu cầu xác nhận sau khi đã gửi: chỉ thêm cờ vào đúng thân request cũ, cùng `requestId`. */}
      <ConfirmReceipt
        open={needsConfirmation}
        title="Xác nhận số lượng lớn"
        label="Xác nhận và ghi sổ"
        requireCheck
        sure={sure}
        setSure={setSure}
        onClose={() => {
          setSure(false);
          flow.reset();
        }}
        onConfirm={() => {
          setSure(false);
          void resend((body) => appendFlag(body, "confirmLargeQuantity"));
        }}
      >
        {needsConfirmation && largeList((flow.failure?.extensions.items as LargeQuantity[] | undefined) ?? [])}
      </ConfirmReceipt>
    </div>
  );
}

/**
 * Gắn dòng nhập vào một đơn đã đặt còn mở của cùng SKU (đợt 4.6; docs/54 Q7). Chỉ hiện khi SKU có đơn mở.
 * Backend kiểm đơn (`EXPECTED_ORDER_MISMATCH`, `EXPECTED_ORDER_CLOSED`); nhận đủ hay dư không tự đóng đơn.
 */
function OrderSelect({ skuId, baseUnit, value, error, onChange }: { skuId: number; baseUnit: BaseUnit | undefined; value: string; error: string | undefined; onChange: (value: string) => void }) {
  const orders = useQuery({
    queryKey: openOrdersKey(skuId),
    queryFn: ({ signal }) => fetchExact<Page<ExpectedOrder>>(withQuery("/api/expected-orders", { status: "OPEN", skuId, size: 100 }), signal),
  });
  const open = (orders.data?.items ?? []).filter(isOpenOrder);
  // Đơn đã chọn mà không còn trong danh sách đơn mở: vẫn hiện để người dùng thấy và bỏ chọn, không âm thầm đổi.
  if (open.length === 0 && value === "") return null;
  const listed = open.some((order) => String(order.id) === value);
  return (
    <div className="min-w-56 flex-1">
      <Field label="Gắn đơn đã đặt" hint="Tùy chọn. Chỉ để ghi nhận hàng đã về theo đơn." error={error}>
        {(control) => (
          <Select {...control} value={value} onChange={(event) => onChange(event.target.value)}>
            <option value="">Không gắn đơn</option>
            {!listed && value !== "" && <option value={value}>Đơn #{value} (không còn trong danh sách đơn mở)</option>}
            {open.map((order) => (
              <option key={order.id} value={order.id}>
                #{order.id} · hạn {formatDate(order.expectedDate)} · còn {baseUnit ? formatWithUnit(order.remainingQty, baseUnit) : formatQuantity(order.remainingQty)}
              </option>
            ))}
          </Select>
        )}
      </Field>
    </div>
  );
}

type ConfirmProps = {
  open: boolean;
  title: string;
  label: string;
  /** Phải tick xác nhận số lượng mới bấm được. */
  requireCheck: boolean;
  sure: boolean;
  setSure: (sure: boolean) => void;
  onClose: () => void;
  onConfirm: () => void;
  children: ReactNode;
};

function ConfirmReceipt({ open, title, label, requireCheck, sure, setSure, onClose, onConfirm, children }: ConfirmProps) {
  return (
    <AlertDialog.Root open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={dialogOverlay} />
        <AlertDialog.Content className={dialogPanel}>
          <AlertDialog.Title className="text-base font-semibold">{title}</AlertDialog.Title>
          <AlertDialog.Description asChild>
            <div className="mt-1 grid gap-2 text-muted">{children}</div>
          </AlertDialog.Description>
          {requireCheck && (
            <label className="mt-3 flex items-center gap-2">
              <input type="checkbox" checked={sure} onChange={(event) => setSure(event.target.checked)} />
              Tôi xác nhận số lượng đúng
            </label>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <AlertDialog.Cancel asChild>
              <Button>Quay lại</Button>
            </AlertDialog.Cancel>
            <Button variant="primary" disabled={requireCheck && !sure} onClick={onConfirm}>
              {label}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
