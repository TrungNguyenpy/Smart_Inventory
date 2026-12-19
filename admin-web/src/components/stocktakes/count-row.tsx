"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { useSession } from "@/components/session/session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { apiFetch, asApiError } from "@/lib/api";
import { CATALOG_KEY } from "@/lib/catalog";
import { loadLine, removeLine, saveLine, snapshot, subscribe, submitCount, type LineData, type SendOutcome } from "@/lib/count-drafts";
import { classifyFailure } from "@/lib/form/failure";
import { EMPTY, formatDate, formatDateTime, formatQuantity } from "@/lib/format";
import type { SkuUnit } from "@/lib/skus";
import { inputProblems, NOTE_MAX, NOTE_REQUIRED_TEXT, type BlindCount } from "@/lib/stocktake-count";
import { newIntent } from "@/lib/write-intent";
import { cn } from "@/lib/cn";

/** Dòng hiển thị: dòng kiểm kê, lô chưa có dòng, hoặc dòng "vừa lưu" đã rời bộ lọc hiện tại (bản chụp lần lưu của chính mình). */
export type RowTarget = {
  lotId: number;
  skuId: number;
  skuCode: string;
  skuName: string;
  baseUnit: string;
  lotCode: string;
  expiryDate: string | null;
  countedQty: string | null;
  countedAt: string | null;
  countedByName: string | null;
  countCount: number | null;
  note: string | null;
  kind: "line" | "unlisted" | "pinned";
};

export type SavedInfo = { snapshot: BlindCount; replayed: boolean; notice: string | null };

export type RowHandlers = {
  register: (lotId: number, element: HTMLInputElement | null) => void;
  /** Mũi tên: sang ô số của dòng liền kề (không lưu). */
  onNavigate: (lotId: number, direction: -1 | 1) => void;
  /** Enter sau khi lưu: sang dòng chưa đếm kế tiếp. */
  onAdvance: (lotId: number) => void;
  /** Lưu xong: màn đếm tải lại từ Backend, ghim dòng, rồi nhảy tới dòng chưa đếm kế tiếp. */
  onSent: (target: RowTarget, outcome: Extract<SendOutcome, { status: "sent" }>, seen: number | null) => Promise<void>;
  onHistory: (target: RowTarget) => void;
  /** Backend báo đợt không còn DRAFT. */
  onClosed: () => void;
  /** Có lần đếm chưa rõ kết quả mới (để màn hình hiện khung đối soát). */
  onFailure?: () => void;
};

const unitsKey = (skuId: number) => [CATALOG_KEY, "sku-units", skuId] as const;
const touch = "[@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:min-w-11";

const labelOf = (target: RowTarget) => `${target.skuCode} · lô ${target.lotCode}`;

/** Ô nhập của một dòng. Mọi trạng thái bền (nội dung đang nhập, ý định, chưa rõ kết quả) nằm ở kho nháp, không ở state của dòng. */
export function CountRow({ stocktakeId, target, closed, saved, handlers }: { stocktakeId: number; target: RowTarget; closed: boolean; saved: SavedInfo | null; handlers: RowHandlers }) {
  const { user } = useSession();
  const client = useQueryClient();
  useSyncExternalStore(subscribe, snapshot, () => 0);
  const stored = loadLine(user.id, stocktakeId, target.lotId);
  const [typed, setTyped] = useState<LineData | null>(null);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wantUnits, setWantUnits] = useState(false);
  const [message, setMessage] = useState<{ tone: "danger" | "warning" | "info"; text: string } | null>(null);
  const [serverProblems, setServerProblems] = useState<{ qty?: string; note?: string }>({});

  const empty: LineData = { qty: "", unitId: "", note: "", noteOpen: false, seen: null, label: labelOf(target) };
  const data = typed ?? stored?.data ?? empty;
  const unresolved = stored?.intent.unresolved === true && stored.sent !== undefined;
  const locked = closed || unresolved || busy || target.kind === "pinned";

  const units = useQuery({
    queryKey: unitsKey(target.skuId),
    queryFn: ({ signal }) => apiFetch<SkuUnit[]>(`/api/skus/${target.skuId}/units`, { signal }),
    enabled: wantUnits,
    staleTime: 5 * 60_000,
  });
  const baseUnitId = units.data?.find((unit) => unit.factor === 1)?.id;
  const problems = checked ? inputProblems(data) : {};

  function persist(next: LineData) {
    setTyped(next);
    if (next.qty === "" && next.note === "" && !next.noteOpen) removeLine(user.id, stocktakeId, target.lotId);
    else saveLine(user.id, stocktakeId, target.lotId, next, stored?.intent ?? newIntent(), undefined);
  }

  function edit(change: Partial<LineData>) {
    setMessage(null);
    setServerProblems({});
    persist({ ...data, seen: data.seen ?? target.countCount ?? 0, label: labelOf(target), ...change });
  }

  async function ensureUnitId(): Promise<string> {
    if (data.unitId !== "") return data.unitId;
    const list: SkuUnit[] = units.data ?? (await client.fetchQuery<SkuUnit[]>({ queryKey: unitsKey(target.skuId), queryFn: ({ signal }) => apiFetch<SkuUnit[]>(`/api/skus/${target.skuId}/units`, { signal }), staleTime: 5 * 60_000 }));
    const base = list.find((unit) => unit.factor === 1);
    if (!base) throw new Error("SKU không có đơn vị gốc.");
    return String(base.id);
  }

  async function save(advance: boolean) {
    if (locked) return;
    setChecked(true);
    if (Object.keys(inputProblems(data)).length > 0) return;
    setBusy(true);
    setMessage(null);
    setServerProblems({});
    try {
      const unitId = await ensureUnitId();
      const sending: LineData = { ...data, unitId, label: labelOf(target) };
      const outcome = await submitCount({ userId: user.id, stocktakeId, lotId: target.lotId, data: sending });
      if (outcome.status === "blocked") {
        setMessage({ tone: "warning", text: "Lần gửi trước chưa rõ kết quả: kiểm tra và gửi lại ở khung đối soát, không sửa nội dung." });
        return;
      }
      if (outcome.status === "busy") return;
      setTyped(null);
      setChecked(false);
      await handlers.onSent(target, outcome, sending.seen);
      if (advance) handlers.onAdvance(target.lotId);
    } catch (caught) {
      const error = asApiError(caught);
      const kind = classifyFailure(caught);
      if (kind === "silent") return;
      if (kind === "unknown") {
        handlers.onFailure?.();
        setMessage({ tone: "warning", text: "Chưa biết máy chủ đã ghi số đếm này hay chưa. Dòng bị khóa; kiểm tra và gửi lại ở khung đối soát phía trên." });
      } else if (error.code === "NOTE_REQUIRED") {
        setTyped((current) => ({ ...(current ?? data), noteOpen: true }));
        saveLine(user.id, stocktakeId, target.lotId, { ...data, noteOpen: true }, loadLine(user.id, stocktakeId, target.lotId)?.intent ?? newIntent(), undefined);
        setMessage({ tone: "warning", text: NOTE_REQUIRED_TEXT });
      } else if (error.code === "STATE_CONFLICT") {
        handlers.onClosed();
        setMessage({ tone: "danger", text: "Đợt kiểm kê không còn ở trạng thái đang kiểm, không ghi thêm số đếm được." });
      } else if (error.code === "LOT_NOT_IN_SCOPE") {
        setMessage({ tone: "danger", text: "Lô này ngoài phạm vi đợt kiểm kê. Tải lại danh sách." });
      } else if (error.errors.length > 0) {
        setServerProblems({ qty: error.fieldError("enteredQty") ?? error.fieldError("unitId"), note: error.fieldError("note") });
        setMessage({ tone: "danger", text: error.detail });
      } else {
        setMessage({ tone: "danger", text: error.detail });
      }
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    if (locked) return;
    setTyped(null);
    setChecked(false);
    setMessage(null);
    setServerProblems({});
    removeLine(user.id, stocktakeId, target.lotId);
  }

  function key(event: KeyboardEvent<HTMLElement>) {
    if (event.altKey && event.key.toLowerCase() === "h") {
      event.preventDefault();
      handlers.onHistory(target);
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      handlers.onNavigate(target.lotId, event.key === "ArrowUp" ? -1 : 1);
    } else if (event.key === "Escape") {
      reset();
    }
  }

  function enter(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      void save(true);
    } else key(event);
  }

  const name = `${target.skuCode} lô ${target.lotCode}`;
  const qtyProblem = problems.qty ?? serverProblems.qty;
  const noteProblem = problems.note ?? serverProblems.note;
  const unitList = units.data ?? [];

  return (
    <tr className={cn("border-t border-line align-top", saved && "bg-accent-soft/40")} data-lot-id={target.lotId}>
      <td className="px-2 py-1.5">
        <div className="font-mono font-medium">{target.skuCode}</div>
        <div className="max-w-56 truncate text-muted" title={target.skuName}>
          {target.skuName}
        </div>
      </td>
      <td className="px-2 py-1.5">
        <div>{target.lotCode}</div>
        <div className="text-muted">{target.expiryDate ? `HSD ${formatDate(target.expiryDate)}` : "Không hạn"}</div>
      </td>
      <td className="px-2 py-1.5">
        {target.countedQty === null ? (
          <span className="text-muted">Chưa đếm</span>
        ) : (
          <>
            <div className="tabular-nums font-medium">
              {formatQuantity(target.countedQty)} {target.baseUnit}
            </div>
            <div className="text-muted">
              {target.countedByName ?? EMPTY} · {formatDateTime(target.countedAt)}
              {target.countCount !== null && ` · ${target.countCount} lần`}
            </div>
          </>
        )}
        {target.kind === "unlisted" && <Badge tone="warning">Chưa có dòng</Badge>}
        {saved && (
          <div role="status" className="mt-0.5 grid gap-0.5 text-[12px]">
            <Badge tone="success">{target.kind === "pinned" ? "Vừa lưu (đã rời bộ lọc)" : "Vừa lưu"}</Badge>
            {saved.replayed && <span className="text-muted">Máy chủ đã nhận lần gửi trước, không ghi thêm.</span>}
            {saved.notice && <span className="text-warning">{saved.notice}</span>}
          </div>
        )}
      </td>
      <td className="px-2 py-1.5">
        {unresolved ? (
          <p role="status" className="text-[13px] text-warning">
            Chưa rõ kết quả lần gửi trước (số {formatQuantity(data.qty)}): xem khung đối soát ở đầu trang.
          </p>
        ) : target.kind === "pinned" ? (
          <span className="text-muted">Đã lưu lúc {formatDateTime(target.countedAt)}</span>
        ) : (
          <div className="grid gap-1">
            <div className="flex flex-wrap items-start gap-1.5">
              <Input
                ref={(element) => handlers.register(target.lotId, element)}
                aria-label={`Số đếm ${name}`}
                aria-invalid={qtyProblem ? true : undefined}
                inputMode="decimal"
                enterKeyHint="next"
                autoComplete="off"
                className={cn("w-28 tabular-nums", touch)}
                value={data.qty}
                disabled={locked}
                onFocus={() => setWantUnits(true)}
                onChange={(event) => edit({ qty: event.target.value })}
                onKeyDown={enter}
              />
              {unitList.length > 1 ? (
                <Select
                  aria-label={`Đơn vị ${name}`}
                  className={cn("w-auto", touch)}
                  value={data.unitId || String(baseUnitId ?? "")}
                  disabled={locked}
                  onChange={(event) => edit({ unitId: event.target.value })}
                  onKeyDown={key}
                >
                  {unitList.map((unit) => (
                    <option key={unit.id} value={unit.id}>
                      {unit.code}
                    </option>
                  ))}
                </Select>
              ) : (
                <span className="self-center text-muted">{target.baseUnit}</span>
              )}
              <Button size="sm" variant="ghost" className={touch} disabled={locked} aria-expanded={data.noteOpen} aria-label={`Ghi chú ${name}`} onClick={() => edit({ noteOpen: !data.noteOpen })}>
                Ghi chú
              </Button>
              <Button size="sm" variant="primary" className={touch} loading={busy} disabled={locked} aria-label={`Lưu ${name}`} onClick={() => void save(false)}>
                Lưu
              </Button>
              <Button size="sm" variant="ghost" className={touch} aria-label={`Lịch sử ${name}`} onClick={() => handlers.onHistory(target)} onKeyDown={key}>
                Lịch sử
              </Button>
            </div>
            {qtyProblem && (
              <p role="alert" className="text-[13px] text-danger">
                {qtyProblem}
              </p>
            )}
            {data.noteOpen && (
              <div className="grid gap-0.5">
                <Input
                  aria-label={`Nội dung ghi chú ${name}`}
                  aria-invalid={noteProblem ? true : undefined}
                  maxLength={NOTE_MAX + 50}
                  autoComplete="off"
                  className={cn("w-full max-w-md", touch)}
                  value={data.note}
                  disabled={locked}
                  placeholder="Ghi chú 3-200 ký tự"
                  onChange={(event) => edit({ note: event.target.value })}
                  onKeyDown={(event) => (event.key === "Enter" ? (event.preventDefault(), void save(true)) : key(event))}
                />
                {noteProblem && (
                  <p role="alert" className="text-[13px] text-danger">
                    {noteProblem}
                  </p>
                )}
              </div>
            )}
            {message && (
              <p role={message.tone === "danger" ? "alert" : "status"} className={cn("text-[13px]", message.tone === "danger" ? "text-danger" : "text-warning")}>
                {message.text}
              </p>
            )}
          </div>
        )}
      </td>
    </tr>
  );
}
