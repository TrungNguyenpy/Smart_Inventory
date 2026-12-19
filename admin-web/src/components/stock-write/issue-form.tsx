"use client";

import { useQueries, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { useSession } from "@/components/session/session-provider";
import { AlertDialog } from "radix-ui";
import { Button } from "@/components/ui/button";
import { ErrorAlert } from "@/components/ui/error-alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { dialogOverlay, dialogPanel } from "@/components/ui/styles";
import { apiFetch, asApiError } from "@/lib/api";
import type { CurrentUser } from "@/lib/auth";
import { plainDecimal } from "@/lib/exact-decode";
import { field, JsonNumber, literalOf, parseJsonExact, stringifyExact } from "@/lib/exact-json";
import { parseQuantityInput } from "@/lib/form/quantity";
import { canManageCatalog } from "@/lib/form/roles";
import { formatDate, formatQuantity } from "@/lib/format";
import { selectable, shortagesOf, type IssueCandidate, type IssuePreview } from "@/lib/issue-preview";
import type { ApiError } from "@/lib/problem";
import { fetchSkuExact, skuKey, unitFactorText, type ExactSku } from "@/lib/skus";
import { canOpenDocument, lineErrors, newLineBase, vietnamTime, type LineBase } from "@/lib/stock-write";
import { useDraft } from "@/lib/use-draft";
import { IssuePreviewPanel, ShortageList } from "./issue-preview-panel";
import { LineTable } from "./line-table";
import { SkuPicker } from "./sku-picker";
import { UnresolvedPanel } from "./unresolved-panel";
import { useDocumentSubmit } from "./use-document-submit";

// ---------------------------------------------------------------- trường, kiểm tra trước khi gửi, thân request

/** `lotId`/`lotLabel`/`reason`: chỉ định lô (ghi đè FEFO), chỉ OWNER/MANAGER. Cả hai cùng có hoặc cùng không. */
export type IssueLine = LineBase & { lotId: number | null; lotLabel: string; reason: string };
export type IssueData = { note: string; occurredAt: string; lines: IssueLine[] };

export const newIssueLine = (): IssueLine => ({ ...newLineBase(), lotId: null, lotLabel: "", reason: "" });
export const emptyIssue = (): IssueData => ({ note: "", occurredAt: "", lines: [newIssueLine()] });

export const MIN_REASON = 3;
export const MAX_REASON = 200;

export type IssueProblems = Partial<Record<"skuId" | "unitId" | "enteredQty" | "reason", string>>;

/** Chỉ kiểm hình thức. Tồn, FEFO, hạn dùng, quy đổi do Backend quyết định. `known`: đã tải xong chi tiết SKU. */
export function checkIssueLine(line: IssueLine, known: boolean): IssueProblems {
  const problems: IssueProblems = {};
  if (line.skuId === null) problems.skuId = "Chọn SKU";
  else if (!known) problems.skuId = "Chưa tải xong thông tin SKU";
  if (line.unitId === "") problems.unitId = "Chọn đơn vị";
  const quantity = parseQuantityInput(line.qty);
  if (!quantity.ok) problems.enteredQty = line.qty.trim() === "" ? "Nhập số lượng" : quantity.message;
  if (line.lotId !== null) {
    const reason = line.reason.trim().length;
    if (reason < MIN_REASON || reason > MAX_REASON) problems.reason = `Lý do ghi đè ${MIN_REASON}-${MAX_REASON} ký tự`;
  }
  return problems;
}

function literal(parsed: ReturnType<typeof parseQuantityInput>): JsonNumber {
  if (!parsed.ok) throw new Error("Dòng chưa được kiểm tra trước khi gửi.");
  return new JsonNumber(parsed.literal);
}

/** `override`: người dùng được chỉ định lô và nhập thời điểm. STAFF không bao giờ gửi `lotId`, lý do, `occurredAt`. */
export function issuePayload(data: IssueData, override: boolean) {
  return {
    occurredAt: override && data.occurredAt !== "" ? (vietnamTime(data.occurredAt) ?? undefined) : undefined,
    note: data.note.trim() || undefined,
    lines: data.lines.map((line) => ({
      skuId: line.skuId!,
      unitId: Number(line.unitId),
      enteredQty: literal(parseQuantityInput(line.qty)),
      lotId: override && line.lotId !== null ? line.lotId : undefined,
      fefoOverrideReason: override && line.lotId !== null ? line.reason.trim() : undefined,
    })),
  };
}

/** Xem trước không nhận ghi chú. Mọi trường còn lại đổi thì bản xem trước cũ không còn dùng được. */
export function issuePreviewPayload(payload: ReturnType<typeof issuePayload>) {
  return { occurredAt: payload.occurredAt, lines: payload.lines };
}

export const issueBody = (payload: ReturnType<typeof issuePayload>) => (requestId: string) => stringifyExact({ requestId, ...payload });

/** Thân đã gửi có chỉ định lô (cần quyền quản lý khi gửi lại). */
export function bodyHasOverride(body: string): boolean {
  const parsed = JSON.parse(body) as { lines?: { lotId?: unknown }[] };
  return parsed.lines?.some((line) => line.lotId !== undefined) ?? false;
}

// ---------------------------------------------------------------- giao diện

type Document = { id: number };

const OVERRIDE_BLOCKED =
  "Nội dung đã gửi có chỉ định lô, được tạo khi bạn còn quyền quản lý, nên vai trò hiện tại không gửi lại được. Hãy đưa mã yêu cầu trên cho quản lý để cùng kiểm tra Chứng từ.";
const STAFF_DISCARD = "Chỉ quản lý hoặc chủ sở hữu được bỏ yêu cầu chưa rõ kết quả. Hãy báo quản lý kiểm tra Chứng từ.";

function SentSummary({ body, sku }: { body: string; sku: (id: number) => string }) {
  const lines = field(parseJsonExact(body), "lines");
  return (
    <ul className="list-inside list-disc">
      {(Array.isArray(lines) ? lines : []).map((line, index) => {
        const lot = literalOf(field(line, "lotId"));
        return (
          <li key={index}>
            {sku(Number(literalOf(field(line, "skuId"))))}: số lượng {formatQuantity(plainDecimal(literalOf(field(line, "enteredQty")) ?? ""))}
            {lot ? `, chỉ định lô #${lot}` : ""}
          </li>
        );
      })}
    </ul>
  );
}

/** Cờ "đã bỏ chỉ định lô do hạ quyền" cho lần hiển thị này (không lưu, không cần lưu). */
const droppedFlag = (() => {
  let value = false;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next: boolean) => {
      if (value === next) return;
      value = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
})();

const lotLabel = (candidate: IssueCandidate) =>
  `${candidate.lotCode} · ${candidate.expiryDate ? `hạn ${formatDate(candidate.expiryDate)}` : "không hạn"} · khả dụng ${formatQuantity(candidate.availableAtTime)}`;

/** Phiếu Xuất kho (đợt 4.4d; docs/60). FEFO do Backend phân bổ; OWNER/MANAGER có thể chỉ định lô kèm lý do. */
export function IssueForm() {
  const { user } = useSession();
  const router = useRouter();
  const client = useQueryClient();
  const [roleError, setRoleError] = useState<ApiError | null>(null);
  const override = canManageCatalog(user.role);
  const [initial] = useState(emptyIssue);
  const draft = useDraft<IssueData>(user.id, "issue", initial);
  const flow = useDocumentSubmit<IssueData, IssuePreview, Document>({ draft, previewPath: "/api/issues/preview", writePath: "/api/issues" });
  const [checked, setChecked] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [resending, setResending] = useState(false);
  const dropped = useSyncExternalStore(droppedFlag.subscribe, droppedFlag.get, () => false);
  useEffect(() => () => droppedFlag.set(false), []);
  const { data } = draft;
  const showUnresolved = draft.unresolved || resending;

  const ids = [...new Set(data.lines.flatMap((line) => (line.skuId === null ? [] : [line.skuId])))];
  const skus = useQueries({ queries: ids.map((id) => ({ queryKey: skuKey(id), queryFn: ({ signal }: { signal: AbortSignal }) => fetchSkuExact(id, signal) })) });
  const byId = new Map<number, ExactSku>(skus.flatMap((query) => (query.data ? [[query.data.sku.id, query.data] as const] : [])));

  // Hạ xuống STAFF: nháp **chưa gửi** bỏ chỉ định lô, lý do và thời điểm. Lần gửi chưa rõ thì thân đã gửi bất biến (Q8).
  const hasHidden = !override && !draft.busy && (data.occurredAt !== "" || data.lines.some((line) => line.lotId !== null || line.reason !== ""));
  useEffect(() => {
    if (!hasHidden) return;
    draft.setData({ ...data, occurredAt: "", lines: data.lines.map((line) => ({ ...line, lotId: null, lotLabel: "", reason: "" })) });
    droppedFlag.set(true);
  });

  const problems = data.lines.map((line) => checkIssueLine(line, line.skuId === null ? false : byId.has(line.skuId)));
  const headerProblems = {
    note: data.note.trim().length > 500 ? "Tối đa 500 ký tự" : undefined,
    occurredAt: override && data.occurredAt !== "" && vietnamTime(data.occurredAt) === null ? "Thời điểm không hợp lệ" : undefined,
  };
  const valid = problems.every((line) => Object.keys(line).length === 0) && !headerProblems.note && !headerProblems.occurredAt;
  const payload = valid ? issuePayload(data, override) : null;
  const previewBody = payload ? issuePreviewPayload(payload) : null;
  // Chỉ dùng được khi nội dung (SKU, đơn vị, số lượng, lô, lý do, thời điểm) còn đúng như lúc xem.
  const signature = previewBody ? stringifyExact(previewBody) : "";
  const shortageFailure = flow.failure?.code === "INSUFFICIENT_STOCK" || flow.failure?.code === "INSUFFICIENT_STOCK_AT_TIME";
  // Tồn đã đổi sau bản xem trước (Backend trả 409): bản cũ không còn đáng tin, phải xem trước lại.
  const preview = flow.preview && flow.preview.signature === signature && !shortageFailure ? flow.preview.data : null;
  // Ứng viên lấy từ lần xem trước gần nhất (dù đã cũ) để chọn lô; Backend kiểm lại khi xem trước và ghi sổ.
  const candidates = flow.preview?.data.candidates ?? [];

  const serverLines = lineErrors(flow.failure);
  const locked = draft.busy || draft.unresolved || flow.done !== null;
  const overrideBlocked = !override && draft.sent !== undefined && bodyHasOverride(draft.sent.body);
  const skuName = (id: number) => byId.get(id)?.sku.code ?? data.lines.find((line) => line.skuId === id)?.skuLabel ?? `SKU #${id}`;

  function setLines(lines: IssueLine[]) {
    flow.clearFailure();
    draft.setData({ ...data, lines });
  }
  const setLine = (index: number, patch: Partial<IssueLine>) => setLines(data.lines.map((line, at) => (at === index ? { ...line, ...patch } : line)));

  async function runPreview() {
    setChecked(true);
    if (previewBody && !locked) await flow.runPreview(previewBody, signature);
  }

  function opened(document: Document | null) {
    if (document && canOpenDocument(document.id)) router.push(`/documents/${document.id}`);
  }

  /** Thân có chỉ định lô: đọc lại vai trò trước khi gửi lại (trang có thể còn giữ vai trò cũ). */
  async function mayResend(): Promise<boolean> {
    setRoleError(null);
    if (!draft.sent) return false;
    if (!bodyHasOverride(draft.sent.body)) return true;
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

  async function resend() {
    setResending(draft.unresolved);
    try {
      if (!(await mayResend())) return;
      opened(await flow.resend());
    } finally {
      setResending(false);
    }
  }

  async function post() {
    if (!payload || !preview?.feasible) return;
    setConfirming(false);
    opened(await flow.submit(payload, issueBody(payload)));
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void runPreview();
    }
  }

  const problem = (index: number, name: keyof IssueProblems | "lotId") => serverLines[index]?.[name] ?? (checked ? problems[index]?.[name as keyof IssueProblems] : undefined);

  if (flow.done) {
    return (
      <div className="grid max-w-xl gap-3">
        <h1 className="text-xl font-semibold">Xuất kho</h1>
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
      <h1 className="text-xl font-semibold">Xuất kho</h1>
      {!draft.stored && <p role="alert" className="text-[13px] text-danger">Trình duyệt không lưu được nháp: tải lại trang sẽ mất phiếu và mã yêu cầu.</p>}
      {dropped && !override && (
        <p role="status" className="text-[13px] text-muted">
          Vai trò đã thay đổi nên chỉ định lô và thời điểm trong nháp đã được bỏ; Backend phân bổ FEFO tự động.
        </p>
      )}

      {showUnresolved && (
        <UnresolvedPanel
          requestId={draft.requestId}
          sentAt={draft.sent?.at}
          summary={draft.sent && <SentSummary body={draft.sent.body} sku={skuName} />}
          pending={draft.busy}
          resendBlocked={overrideBlocked ? OVERRIDE_BLOCKED : draft.sent ? undefined : "Không còn nội dung đã gửi để gửi lại."}
          discardBlocked={override ? undefined : STAFF_DISCARD}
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
          Không có gì được ghi. Nháp còn nguyên: sửa số lượng nếu cần rồi bấm Xem trước để lấy phân bổ mới.
        </p>
      )}
      {roleError && <ErrorAlert error={roleError} />}

      {!showUnresolved && (
        <>
          <fieldset disabled={locked} className="grid min-w-0 items-start gap-3 rounded-panel border border-line bg-surface p-4 shadow-panel sm:grid-cols-2">
            <Field label="Ghi chú" error={headerProblems.note}>
              {(control) => <Input {...control} value={data.note} onChange={(event) => draft.setData({ ...data, note: event.target.value })} />}
            </Field>
            {override && (
              <Field label="Thời điểm nghiệp vụ (giờ Việt Nam)" hint="Để trống = giờ máy chủ. Lùi tối đa 48 giờ." error={headerProblems.occurredAt}>
                {(control) => <Input {...control} type="datetime-local" value={data.occurredAt} onChange={(event) => draft.setData({ ...data, occurredAt: event.target.value })} />}
              </Field>
            )}
          </fieldset>

          <LineTable
            lines={data.lines}
            disabled={locked}
            onAdd={() => setLines([...data.lines, newIssueLine()])}
            onRemove={(index) => setLines(data.lines.filter((_, at) => at !== index))}
          >
            {(line, index) => {
              const exact = line.skuId === null ? undefined : byId.get(line.skuId);
              const options = candidates.filter((candidate) => candidate.skuId === line.skuId && selectable(candidate));
              const chosenMissing = line.lotId !== null && !options.some((candidate) => candidate.lotId === line.lotId);
              return (
                <>
                  <div className="min-w-56 flex-[2]">
                    <SkuPicker
                      label="SKU"
                      selected={line.skuLabel}
                      error={problem(index, "skuId")}
                      includeInactive
                      onSelect={(sku) => setLine(index, { skuId: sku?.id ?? null, skuLabel: sku ? `${sku.code} — ${sku.name}` : "", unitId: "", lotId: null, lotLabel: "", reason: "" })}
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
                  {override && (options.length > 0 || line.lotId !== null) && (
                    <>
                      <div className="min-w-56 flex-[2]">
                        <Field label="Chỉ định lô" hint="Mặc định Backend phân bổ FEFO" error={problem(index, "lotId")}>
                          {(control) => (
                            <Select
                              {...control}
                              value={line.lotId === null ? "" : String(line.lotId)}
                              onChange={(event) => {
                                const chosen = options.find((candidate) => String(candidate.lotId) === event.target.value);
                                setLine(index, chosen ? { lotId: chosen.lotId, lotLabel: lotLabel(chosen) } : { lotId: null, lotLabel: "", reason: "" });
                              }}
                            >
                              <option value="">Tự động (FEFO)</option>
                              {chosenMissing && line.lotId !== null && <option value={String(line.lotId)}>{line.lotLabel}</option>}
                              {options.map((candidate) => (
                                <option key={candidate.lotId} value={String(candidate.lotId)}>
                                  {lotLabel(candidate)}
                                </option>
                              ))}
                            </Select>
                          )}
                        </Field>
                      </div>
                      {line.lotId !== null && (
                        <div className="min-w-56 flex-[2]">
                          <Field label="Lý do ghi đè FEFO" error={problem(index, "reason")}>
                            {(control) => <Input {...control} value={line.reason} onChange={(event) => setLine(index, { reason: event.target.value })} />}
                          </Field>
                        </div>
                      )}
                    </>
                  )}
                </>
              );
            }}
          </LineTable>

          {preview && <IssuePreviewPanel preview={preview} showCandidates={override} skuName={skuName} />}

          <div className="flex flex-wrap items-center gap-2">
            <Button loading={flow.previewing} disabled={locked} onClick={() => void runPreview()}>
              Xem trước
            </Button>
            <Button variant="primary" loading={draft.busy} disabled={!preview || !preview.feasible || locked} onClick={() => setConfirming(true)}>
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
            <AlertDialog.Title className="text-base font-semibold">Ghi sổ phiếu xuất?</AlertDialog.Title>
            <AlertDialog.Description asChild>
              <div className="mt-1 grid gap-2 text-muted">
                <p>{data.lines.length} dòng. Backend tính lại phân bổ khi ghi sổ. Phiếu đã ghi sổ không sửa được.</p>
                {data.lines.some((line) => line.lotId !== null) && <p>Có dòng chỉ định lô (ghi đè FEFO); lý do sẽ được lưu cùng phiếu.</p>}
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
