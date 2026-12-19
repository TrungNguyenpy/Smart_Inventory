"use client";

import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type KeyboardEvent } from "react";
import { AlertDialog } from "radix-ui";
import { useSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { ErrorAlert } from "@/components/ui/error-alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { dialogOverlay, dialogPanel } from "@/components/ui/styles";
import { plainDecimal } from "@/lib/exact-decode";
import { field, JsonNumber, literalOf, parseJsonExact, stringifyExact } from "@/lib/exact-json";
import { parseQuantityInput } from "@/lib/form/quantity";
import { canManageCatalog } from "@/lib/form/roles";
import { formatDate, formatQuantity } from "@/lib/format";
import { INVENTORY_KEY, type Lot } from "@/lib/inventory";
import { shortagesOf } from "@/lib/issue-preview";
import { fetchAllLots } from "@/lib/sku-lots";
import { fetchSkuExact, skuKey, unitFactorText, type ExactSku } from "@/lib/skus";
import { canOpenDocument, lineErrors, newLineBase, vietnamTime, type LineBase } from "@/lib/stock-write";
import { useDraft } from "@/lib/use-draft";
import type { WastePreview } from "@/lib/waste-preview";
import { ShortageList } from "./issue-preview-panel";
import { LineTable } from "./line-table";
import { SkuPicker } from "./sku-picker";
import { UnresolvedPanel } from "./unresolved-panel";
import { useDocumentSubmit } from "./use-document-submit";
import { WastePreviewPanel } from "./waste-preview-panel";

// ---------------------------------------------------------------- trường, kiểm tra trước khi gửi, thân request

/** `lotId` bắt buộc ở mọi dòng (Backend không FEFO cho hủy hàng). `lotLabel` chỉ để hiển thị khi lô không còn trong danh sách. */
export type WasteLine = LineBase & { lotId: number | null; lotLabel: string };
/** `reason`: lý do hủy ở cấp phiếu. `occurredAt`: giờ Việt Nam dạng `datetime-local`, rỗng = giờ máy chủ. */
export type WasteData = { reason: string; occurredAt: string; lines: WasteLine[] };

export const newWasteLine = (): WasteLine => ({ ...newLineBase(), lotId: null, lotLabel: "" });
export const emptyWaste = (): WasteData => ({ reason: "", occurredAt: "", lines: [newWasteLine()] });

export const MIN_REASON = 3;
export const MAX_REASON = 200;

export type WasteProblems = Partial<Record<"skuId" | "unitId" | "enteredQty" | "lotId", string>>;

/** Chỉ kiểm hình thức. Tồn, hạn dùng, quy đổi do Backend quyết định. `known`: đã tải xong chi tiết SKU. */
export function checkWasteLine(line: WasteLine, known: boolean): WasteProblems {
  const problems: WasteProblems = {};
  if (line.skuId === null) problems.skuId = "Chọn SKU";
  else if (!known) problems.skuId = "Chưa tải xong thông tin SKU";
  if (line.unitId === "") problems.unitId = "Chọn đơn vị";
  const quantity = parseQuantityInput(line.qty);
  if (!quantity.ok) problems.enteredQty = line.qty.trim() === "" ? "Nhập số lượng" : quantity.message;
  if (line.lotId === null) problems.lotId = "Chọn lô cần hủy";
  return problems;
}

export const reasonProblem = (reason: string): string | undefined => {
  const length = reason.trim().length;
  return length < MIN_REASON || length > MAX_REASON ? `Lý do hủy ${MIN_REASON}-${MAX_REASON} ký tự` : undefined;
};

function literal(parsed: ReturnType<typeof parseQuantityInput>): JsonNumber {
  if (!parsed.ok) throw new Error("Dòng chưa được kiểm tra trước khi gửi.");
  return new JsonNumber(parsed.literal);
}

/**
 * Phần dùng chung của xem trước và ghi sổ: thời điểm và dòng. Thời điểm được gửi theo đúng nội dung nháp ở mọi vai trò:
 * web không tự bỏ hay sửa thời điểm khi vai trò bị hạ (Backend quyết định có chấp nhận hay không).
 */
export function wasteLinesPayload(data: WasteData) {
  return {
    occurredAt: data.occurredAt !== "" ? (vietnamTime(data.occurredAt) ?? undefined) : undefined,
    lines: data.lines.map((line) => ({
      skuId: line.skuId!,
      unitId: Number(line.unitId),
      enteredQty: literal(parseQuantityInput(line.qty)),
      lotId: line.lotId!,
    })),
  };
}

/** Xem trước không nhận lý do: đổi lý do không làm bản xem trước cũ mất hiệu lực. */
export const wastePreviewPayload = wasteLinesPayload;

export function wastePayload(data: WasteData) {
  const { occurredAt, lines } = wasteLinesPayload(data);
  return { occurredAt, reason: data.reason.trim(), lines };
}

export const wasteBody = (payload: ReturnType<typeof wastePayload>) => (requestId: string) => stringifyExact({ requestId, ...payload });

// ---------------------------------------------------------------- chọn lô

const lotText = (lot: Lot) =>
  `${lot.lotCode} · ${lot.expiryDate ? `hạn ${formatDate(lot.expiryDate)}` : "không hạn"}${lot.expiryStatus === "EXPIRED" ? " (hết hạn)" : ""} · tồn ${formatQuantity(lot.quantity)}`;

/** Danh sách lô còn tồn của SKU, đọc hết các trang (không dừng ở 100 lô đầu), kể cả lô hết hạn. */
function LotSelect({ line, error, disabled, onChange }: { line: WasteLine; error?: string; disabled: boolean; onChange: (lot: Lot | null) => void }) {
  const lots = useQuery({
    queryKey: [INVENTORY_KEY, "sku-lots", line.skuId],
    queryFn: ({ signal }) => fetchAllLots(line.skuId!, signal),
    enabled: line.skuId !== null,
  });
  const options = lots.data ?? [];
  const chosenMissing = line.lotId !== null && lots.data !== undefined && !options.some((lot) => lot.lotId === line.lotId);
  const empty = lots.data !== undefined && options.length === 0 && line.lotId === null;
  return (
    <Field label="Lô" hint={empty ? "SKU này không còn lô nào có tồn" : lots.isError ? "Không tải được danh sách lô" : undefined} error={error}>
      {(control) => (
        <Select
          {...control}
          disabled={disabled || line.skuId === null}
          value={line.lotId === null ? "" : String(line.lotId)}
          onChange={(event) => {
            const chosen = options.find((lot) => String(lot.lotId) === event.target.value);
            onChange(chosen ?? null);
          }}
        >
          <option value="">{lots.isFetching ? "Đang tải…" : "—"}</option>
          {chosenMissing && line.lotId !== null && <option value={String(line.lotId)}>{line.lotLabel || `Lô #${line.lotId}`}</option>}
          {options.map((lot) => (
            <option key={lot.lotId} value={String(lot.lotId)}>
              {lotText(lot)}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

// ---------------------------------------------------------------- giao diện

type Document = { id: number };

const STAFF_DISCARD = "Chỉ quản lý hoặc chủ sở hữu được bỏ yêu cầu chưa rõ kết quả. Hãy báo quản lý kiểm tra Chứng từ.";

function SentSummary({ body, sku }: { body: string; sku: (id: number) => string }) {
  const parsed = parseJsonExact(body);
  const lines = field(parsed, "lines");
  const raw = field(parsed, "reason");
  const reason = typeof raw === "string" ? raw : null;
  return (
    <div className="grid gap-1">
      <ul className="list-inside list-disc">
        {(Array.isArray(lines) ? lines : []).map((line, index) => (
          <li key={index}>
            {sku(Number(literalOf(field(line, "skuId"))))}: lô #{literalOf(field(line, "lotId"))}, số lượng {formatQuantity(plainDecimal(literalOf(field(line, "enteredQty")) ?? ""))}
          </li>
        ))}
      </ul>
      {reason && <p>Lý do: {reason}</p>}
    </div>
  );
}

/** Phiếu Hủy hàng (đợt 4.4e; docs/62). Chọn đích danh lô, lý do bắt buộc, không FEFO. Mọi vai trò dùng được. */
export function WasteForm() {
  const { user } = useSession();
  const router = useRouter();
  const client = useQueryClient();
  const manager = canManageCatalog(user.role);
  const [initial] = useState(emptyWaste);
  const draft = useDraft<WasteData>(user.id, "waste", initial);
  const flow = useDocumentSubmit<WasteData, WastePreview, Document>({ draft, previewPath: "/api/wastes/preview", writePath: "/api/wastes" });
  const [checked, setChecked] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [resending, setResending] = useState(false);
  const { data } = draft;
  const showUnresolved = draft.unresolved || resending;

  const ids = [...new Set(data.lines.flatMap((line) => (line.skuId === null ? [] : [line.skuId])))];
  const skus = useQueries({ queries: ids.map((id) => ({ queryKey: skuKey(id), queryFn: ({ signal }: { signal: AbortSignal }) => fetchSkuExact(id, signal) })) });
  const byId = new Map<number, ExactSku>(skus.flatMap((query) => (query.data ? [[query.data.sku.id, query.data] as const] : [])));

  const problems = data.lines.map((line) => checkWasteLine(line, line.skuId === null ? false : byId.has(line.skuId)));
  const timeProblem = data.occurredAt !== "" && vietnamTime(data.occurredAt) === null ? "Thời điểm không hợp lệ" : undefined;
  const reasonError = reasonProblem(data.reason);
  const linesValid = problems.every((line) => Object.keys(line).length === 0) && !timeProblem;
  const previewBody = linesValid ? wastePreviewPayload(data) : null;
  const payload = linesValid && !reasonError ? wastePayload(data) : null;
  // Chữ ký không có lý do: sửa lý do không làm mất bản xem trước; đổi SKU, lô, đơn vị, số lượng hoặc thời điểm thì có.
  const signature = previewBody ? stringifyExact(previewBody) : "";
  const shortageFailure = flow.failure?.code === "INSUFFICIENT_STOCK" || flow.failure?.code === "INSUFFICIENT_STOCK_AT_TIME";
  // Tồn đã đổi sau bản xem trước (Backend trả 409): bản cũ không còn đáng tin, phải xem trước lại.
  const preview = flow.preview && flow.preview.signature === signature && !shortageFailure ? flow.preview.data : null;

  const serverLines = lineErrors(flow.failure);
  const locked = draft.busy || draft.unresolved || flow.done !== null;
  const skuName = (id: number) => byId.get(id)?.sku.code ?? data.lines.find((line) => line.skuId === id)?.skuLabel ?? `SKU #${id}`;
  // STAFF chỉ thấy ô thời điểm khi nháp đã có giá trị (để thấy và xóa); web không tự bỏ giá trị đó.
  const showTime = manager || data.occurredAt !== "";

  function setLines(lines: WasteLine[]) {
    flow.clearFailure();
    draft.setData({ ...data, lines });
  }
  const setLine = (index: number, patch: Partial<WasteLine>) => setLines(data.lines.map((line, at) => (at === index ? { ...line, ...patch } : line)));

  async function runPreview() {
    setChecked(true);
    if (previewBody && !locked) await flow.runPreview(previewBody, signature);
  }

  function opened(document: Document | null) {
    if (document) void client.invalidateQueries({ queryKey: [INVENTORY_KEY] });
    if (document && canOpenDocument(document.id)) router.push(`/documents/${document.id}`);
  }

  async function resend() {
    setResending(draft.unresolved);
    try {
      opened(await flow.resend());
    } finally {
      setResending(false);
    }
  }

  async function post() {
    setChecked(true);
    if (!payload || !preview?.feasible) return;
    setConfirming(false);
    opened(await flow.submit(payload, wasteBody(payload)));
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void runPreview();
    }
  }

  const problem = (index: number, name: keyof WasteProblems) => serverLines[index]?.[name] ?? (checked ? problems[index]?.[name] : undefined);

  if (flow.done) {
    return (
      <div className="grid max-w-xl gap-3">
        <h1 className="text-xl font-semibold">Hủy hàng</h1>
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
      <h1 className="text-xl font-semibold">Hủy hàng</h1>
      {!draft.stored && <p role="alert" className="text-[13px] text-danger">Trình duyệt không lưu được nháp: tải lại trang sẽ mất phiếu và mã yêu cầu.</p>}

      {showUnresolved && (
        <UnresolvedPanel
          requestId={draft.requestId}
          sentAt={draft.sent?.at}
          summary={draft.sent && <SentSummary body={draft.sent.body} sku={skuName} />}
          pending={draft.busy}
          resendBlocked={draft.sent ? undefined : "Không còn nội dung đã gửi để gửi lại."}
          discardBlocked={manager ? undefined : STAFF_DISCARD}
          onResend={() => void resend()}
          onDiscard={() => {
            draft.startNewRequest();
            flow.reset();
          }}
        />
      )}

      {flow.failure && <ErrorAlert error={flow.failure} />}
      {shortageFailure && flow.failure && <ShortageList items={shortagesOf(flow.failure.extensions)} />}
      {shortageFailure && (
        <p role="status" className="text-[13px] text-muted">
          Không có gì được ghi. Nháp còn nguyên: sửa số lượng hoặc lô nếu cần rồi bấm Xem trước lại.
        </p>
      )}

      {!showUnresolved && (
        <>
          <fieldset disabled={locked} className="grid min-w-0 items-start gap-3 rounded-panel border border-line bg-surface p-4 shadow-panel sm:grid-cols-2">
            <Field label="Lý do hủy" hint="Bắt buộc, 3-200 ký tự" error={checked ? reasonError : undefined}>
              {(control) => <Input {...control} value={data.reason} onChange={(event) => draft.setData({ ...data, reason: event.target.value })} />}
            </Field>
            {showTime && (
              <Field
                label="Thời điểm nghiệp vụ (giờ Việt Nam)"
                hint={manager ? "Để trống = giờ máy chủ. Lùi tối đa 48 giờ." : "Vai trò hiện tại chỉ được lùi tối đa 5 phút; Backend có thể từ chối. Xóa ô này để dùng giờ máy chủ."}
                error={timeProblem}
              >
                {(control) => <Input {...control} type="datetime-local" value={data.occurredAt} onChange={(event) => draft.setData({ ...data, occurredAt: event.target.value })} />}
              </Field>
            )}
          </fieldset>

          <LineTable
            lines={data.lines}
            disabled={locked}
            onAdd={() => setLines([...data.lines, newWasteLine()])}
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
                      includeInactive
                      onSelect={(sku) => setLine(index, { skuId: sku?.id ?? null, skuLabel: sku ? `${sku.code} — ${sku.name}` : "", unitId: "", lotId: null, lotLabel: "" })}
                    />
                  </div>
                  <div className="min-w-56 flex-[2]">
                    <LotSelect
                      line={line}
                      error={problem(index, "lotId")}
                      disabled={locked}
                      onChange={(lot) => setLine(index, lot ? { lotId: lot.lotId, lotLabel: lotText(lot) } : { lotId: null, lotLabel: "" })}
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
                </>
              );
            }}
          </LineTable>

          {preview && <WastePreviewPanel preview={preview} />}

          <div className="flex flex-wrap items-center gap-2">
            <Button loading={flow.previewing} disabled={locked} onClick={() => void runPreview()}>
              Xem trước
            </Button>
            <Button variant="primary" loading={draft.busy} disabled={!preview || !preview.feasible || locked} onClick={() => (payload ? setConfirming(true) : setChecked(true))}>
              Ghi sổ
            </Button>
            <span className="text-[13px] text-muted">Ctrl+Enter để xem trước</span>
          </div>
        </>
      )}

      <AlertDialog.Root open={confirming} onOpenChange={(next) => (next ? undefined : setConfirming(false))}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className={dialogOverlay} />
          <AlertDialog.Content className={dialogPanel}>
            <AlertDialog.Title className="text-base font-semibold">Ghi sổ phiếu hủy?</AlertDialog.Title>
            <AlertDialog.Description asChild>
              <div className="mt-1 grid gap-2 text-muted">
                <p>{data.lines.length} dòng. Hàng bị hủy sẽ trừ khỏi tồn của lô đã chọn. Phiếu đã ghi sổ không sửa được.</p>
              </div>
            </AlertDialog.Description>
            <div className="mt-5 flex justify-end gap-2">
              <AlertDialog.Cancel asChild>
                <Button>Quay lại</Button>
              </AlertDialog.Cancel>
              <Button variant="primary" onClick={() => void post()}>
                Ghi sổ
              </Button>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </div>
  );
}
