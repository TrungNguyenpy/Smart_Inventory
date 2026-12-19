"use client";

import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useListParams } from "@/components/data/use-list-params";
import { Field } from "@/components/inventory/parts";
import { ErrorState, LoadingState } from "@/components/states";
import { useSession } from "@/components/session/session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { asApiError } from "@/lib/api";
import { CATALOG_KEY } from "@/lib/catalog";
import type { SendOutcome } from "@/lib/count-drafts";
import { unresolvedLines } from "@/lib/count-drafts";
import { formatDateTime } from "@/lib/format";
import { INVENTORY_KEY } from "@/lib/inventory";
import { findSkuByCode, normalizeSkuCode } from "@/lib/skus";
import {
  COUNT_PAGE_SIZE,
  countingFinished,
  fetchBlindStocktake,
  reconcile,
  type BlindCount,
  type BlindLine,
  type BlindStocktake,
  type BlindUnlisted,
  type CountFilters,
  type CountResult,
} from "@/lib/stocktake-count";
import { CountHistory } from "./count-history";
import { CountReconcile } from "./count-reconcile";
import { CountRow, type RowHandlers, type RowTarget, type SavedInfo } from "./count-row";

const link = "text-accent underline-offset-4 hover:underline";
const COUNTED_OPTIONS = [
  { value: "", label: "Tất cả dòng" },
  { value: "no", label: "Chưa đếm" },
  { value: "yes", label: "Đã đếm" },
] as const;

const lineTarget = (line: BlindLine): RowTarget => ({
  lotId: line.lotId,
  skuId: line.skuId,
  skuCode: line.skuCode,
  skuName: line.skuName,
  baseUnit: line.baseUnit,
  lotCode: line.lotCode,
  expiryDate: line.expiryDate,
  countedQty: line.countedQty,
  countedAt: line.countedAt,
  countedByName: line.countedBy?.name ?? null,
  countCount: line.countCount,
  note: line.note,
  kind: "line",
});

const unlistedTarget = (lot: BlindUnlisted): RowTarget => ({
  lotId: lot.lotId,
  skuId: lot.skuId,
  skuCode: lot.skuCode,
  skuName: lot.skuName,
  baseUnit: lot.baseUnit,
  lotCode: lot.lotCode,
  expiryDate: lot.expiryDate,
  countedQty: null,
  countedAt: null,
  countedByName: null,
  countCount: null,
  note: null,
  kind: "unlisted",
});

/** Bản chụp lần lưu của chính mình, hiện khi dòng không còn nằm trong bộ lọc/trang đang xem. Không phải số hiện hành. */
const pinnedTarget = (count: BlindCount): RowTarget => ({
  lotId: count.lotId,
  skuId: count.skuId,
  skuCode: count.skuCode,
  skuName: count.skuName,
  baseUnit: count.baseUnit,
  lotCode: count.lotCode,
  expiryDate: count.expiryDate,
  countedQty: count.countedQty,
  countedAt: count.countedAt,
  countedByName: count.countedBy.name,
  countCount: null,
  note: count.note,
  kind: "pinned",
});

type Saved = { info: SavedInfo; anchor: number | null };
type SavedState = { signature: string; items: Record<number, Saved> };

const COLUMNS = ["SKU", "Lô", "Đã đếm", "Nhập số đếm"];

function Head() {
  return (
    <thead className="sticky top-0 z-[1] bg-subtle text-left">
      <tr>
        {COLUMNS.map((name) => (
          <th key={name} className="px-2 py-1 font-medium">
            {name}
          </th>
        ))}
      </tr>
    </thead>
  );
}

/** Màn đếm (đợt 4.5d, docs/72). Đếm mù: dữ liệu đi qua `toBlindStocktake`, nên không có số hệ thống/chênh lệch ở bất kỳ đâu trong màn này. */
export function CountScreen({ id }: { id: number }) {
  const { user } = useSession();
  const client = useQueryClient();
  const { values, page, setFilter, setPage, reset } = useListParams(["counted", "sku"]);
  const counted: CountFilters["counted"] = values.counted === "yes" ? "yes" : values.counted === "no" ? "no" : "all";
  const skuCode = normalizeSkuCode(values.sku);
  const [skuText, setSkuText] = useState(values.sku);
  const [closedByServer, setClosedByServer] = useState(false);
  const [history, setHistory] = useState<RowTarget | null>(null);
  const [saved, setSaved] = useState<SavedState>({ signature: "", items: {} });
  const [endOfPage, setEndOfPage] = useState(false);
  const inputs = useRef(new Map<number, HTMLInputElement>());
  const order = useRef<{ lotId: number; open: boolean }[]>([]);

  const lookup = useQuery({
    queryKey: [CATALOG_KEY, "sku-by-code", skuCode],
    queryFn: ({ signal }) => findSkuByCode(skuCode, signal),
    enabled: skuCode !== "",
  });
  const lookupDone = skuCode === "" || lookup.isSuccess;
  const skuMissing = skuCode !== "" && lookup.isSuccess && lookup.data === null;
  const skuId = skuCode !== "" && lookup.data ? lookup.data.id : null;
  const filters: CountFilters = { counted, skuId, page };
  const signature = `${counted}|${skuId ?? ""}|${page}`;

  const view = useQuery({
    queryKey: [INVENTORY_KEY, "stocktake-count", id, filters],
    queryFn: ({ signal }) => fetchBlindStocktake(id, filters, signal),
    enabled: lookupDone,
    placeholderData: keepPreviousData,
  });
  const data: BlindStocktake | undefined = view.data;
  const shown = view.isPlaceholderData ? undefined : data;
  const closed = closedByServer || (data !== undefined && data.status !== "DRAFT");
  const activeSaved = saved.signature === signature ? saved.items : {};

  // Dòng hiển thị: dòng của trang (dữ liệu Backend) + dòng "vừa lưu" đã rời bộ lọc, đặt sau dòng liền trước lúc lưu.
  const rows: { target: RowTarget; saved: SavedInfo | null }[] = (data?.lines.items ?? []).map((line) => ({ target: lineTarget(line), saved: activeSaved[line.lotId]?.info ?? null }));
  for (const [lot, item] of Object.entries(activeSaved)) {
    const lotId = Number(lot);
    if (rows.some((row) => row.target.lotId === lotId)) continue;
    const at = item.anchor === null ? -1 : rows.findIndex((row) => row.target.lotId === item.anchor);
    rows.splice(at + 1, 0, { target: pinnedTarget(item.info.snapshot), saved: item.info });
  }
  const unlistedRows = (data?.unlisted ?? []).filter((lot) => !(lot.lotId in activeSaved)).map(unlistedTarget);

  const pendingLots = new Set(unresolvedLines(user.id, id).map((entry) => entry.lotId));
  useEffect(() => {
    order.current = [...unlistedRows, ...rows.map((row) => row.target)].map((target) => ({
      lotId: target.lotId,
      open: target.kind !== "pinned" && target.countedQty === null && !(target.lotId in activeSaved) && !pendingLots.has(target.lotId),
    }));
  });

  async function reload(): Promise<BlindStocktake | undefined> {
    void client.invalidateQueries({ queryKey: [INVENTORY_KEY], predicate: (query) => query.queryKey[1] !== "stocktake-count" });
    return (await view.refetch()).data;
  }

  async function pin(count: BlindCount, replayed: boolean, seen: number | null) {
    const anchorIndex = rows.findIndex((row) => row.target.lotId === count.lotId);
    const anchor = anchorIndex > 0 ? rows[anchorIndex - 1]!.target.lotId : null;
    const fresh = await reload();
    const line = fresh?.lines.items.find((item) => item.lotId === count.lotId);
    let notice: string | null = null;
    // Phản hồi gửi là BẢN CHỤP lần đếm đó; số hiện hành luôn lấy lại từ Backend (đã tải lại ở trên), không ghi đè bằng bản chụp.
    if (line?.countedAt && Date.parse(line.countedAt) > Date.parse(count.countedAt)) {
      notice = "Sau lần đếm này đã có lần đếm mới hơn; số hiện hành là số của lần ghi sau cùng. Xem lịch sử.";
    } else if (line && !replayed && seen !== null && line.countCount - seen > 1) {
      notice = "Có người khác cũng đếm dòng này trong lúc bạn nhập; số hiện hành là số của lần ghi sau cùng. Xem lịch sử.";
    }
    setSaved((current) => ({ signature, items: { ...(current.signature === signature ? current.items : {}), [count.lotId]: { info: { snapshot: count, replayed, notice }, anchor } } }));
  }

  const handlers: RowHandlers = {
    register: (lotId, element) => {
      if (element) inputs.current.set(lotId, element);
      else inputs.current.delete(lotId);
    },
    onNavigate: (lotId, direction) => {
      const list = order.current;
      let index = list.findIndex((item) => item.lotId === lotId);
      if (index < 0) return;
      for (index += direction; index >= 0 && index < list.length; index += direction) {
        const element = inputs.current.get(list[index]!.lotId);
        if (element) return void element.focus();
      }
    },
    onAdvance: (lotId) => {
      const list = order.current;
      const index = list.findIndex((item) => item.lotId === lotId);
      for (let next = index + 1; index >= 0 && next < list.length; next += 1) {
        const entry = list[next]!;
        const element = entry.open ? inputs.current.get(entry.lotId) : undefined;
        if (element) {
          setEndOfPage(false);
          return void element.focus();
        }
      }
      setEndOfPage(true);
    },
    onSent: async (target, outcome: Extract<SendOutcome, { status: "sent" }>, seen) => {
      await pin(outcome.result.count, outcome.result.replayed, seen);
      void target;
    },
    onHistory: setHistory,
    onClosed: () => {
      setClosedByServer(true);
      void reload();
    },
    onFailure: () => void reload(),
  };

  async function resolved(result: CountResult | null) {
    if (result) await pin(result.count, result.replayed, null);
    else await reload();
  }

  function clearSaved() {
    setSaved({ signature: "", items: {} });
    setEndOfPage(false);
  }

  const mismatch = shown ? reconcile(shown, filters) : ({ ok: true } as const);
  const lastPage = data ? Math.max(0, data.lines.totalPages - 1) : 0;
  const first = data && data.lines.totalItems > 0 ? data.lines.page * data.lines.size + 1 : 0;
  const lastShown = data ? Math.min(data.lines.totalItems, data.lines.page * data.lines.size + data.lines.items.length) : 0;
  const filtersActive = counted !== "all" || skuCode !== "";

  if (!data) {
    return view.error ? (
      <div className="grid gap-3">
        <ErrorState error={asApiError(view.error)} onRetry={() => void view.refetch()} />
        <CountReconcile stocktakeId={id} onResolved={resolved} />
      </div>
    ) : (
      <div className="grid gap-3">
        <LoadingState />
        <CountReconcile stocktakeId={id} onResolved={resolved} />
      </div>
    );
  }

  const done = data.summary.counted;
  const total = data.summary.lines;

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Đếm kiểm kê #{data.id}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={data.status === "DRAFT" ? "info" : data.status === "POSTED" ? "success" : "neutral"}>{data.status === "DRAFT" ? "Đang kiểm" : data.status === "POSTED" ? "Đã ghi sổ" : "Đã hủy"}</Badge>
          <Link href={`/documents/${data.id}`} className={link}>
            Chi tiết chứng từ
          </Link>
          <Button
            size="sm"
            loading={view.isFetching}
            onClick={() => {
              clearSaved();
              void reload();
            }}
          >
            Tải lại
          </Button>
        </div>
      </div>
      <p className="text-[13px] text-muted">
        {data.reason ?? "Không có lý do"} · kho {data.locationCode} · tạo {formatDateTime(data.createdAt)}
        {data.createdBy ? ` bởi ${data.createdBy.name}` : ""}
      </p>

      <CountReconcile stocktakeId={id} onResolved={resolved} />

      {closed ? (
        <div role="alert" className="rounded-panel border border-line bg-subtle px-3 py-2 text-[13px]">
          <p className="font-medium">Đợt kiểm kê không còn ở trạng thái đang kiểm, không đếm thêm được.</p>
          <p>
            Xem{" "}
            <Link href={`/documents/${data.id}`} className={link}>
              chi tiết chứng từ
            </Link>
            . Nếu còn lần đếm chưa rõ kết quả, khung đối soát ở trên vẫn dùng được.
          </p>
        </div>
      ) : (
        <>
          <section aria-label="Tiến độ đếm" className="grid gap-1 text-[13px]">
            <p className="flex flex-wrap gap-x-4 gap-y-1">
              <span>
                Tổng dòng: <strong className="tabular-nums">{total}</strong>
              </span>
              <span>
                Đã đếm: <strong className="tabular-nums">{done}</strong>
              </span>
              <span>
                Chưa đếm: <strong className="tabular-nums">{data.summary.uncounted}</strong>
              </span>
              <span>
                Lô chưa có dòng: <strong className="tabular-nums">{data.unlistedTotal}</strong>
              </span>
            </p>
            <div role="progressbar" aria-label="Tiến độ đếm" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} className="h-1.5 w-full max-w-md overflow-hidden rounded-control bg-subtle">
              <div className="h-full bg-accent" style={{ width: total === 0 ? "0%" : `${Math.min(100, (done / total) * 100)}%` }} />
            </div>
            {countingFinished(data) ? (
              <p role="status" className="text-success">
                Mọi dòng đã có số đếm và không còn lô chưa có dòng. Việc duyệt do OWNER/MANAGER thực hiện ở màn đối chiếu; điều kiện duyệt do máy chủ quyết định.
              </p>
            ) : data.summary.uncounted === 0 && data.unlistedTotal > 0 ? (
              <p role="status" className="text-warning">
                Mọi dòng đã có số đếm nhưng còn {data.unlistedTotal} lô chưa có dòng: chưa đếm xong.
              </p>
            ) : null}
            <p className="text-muted">Số liệu tiến độ tính trên toàn đợt, không phụ thuộc bộ lọc và không đếm các dòng vừa lưu đang giữ lại trên màn hình.</p>
          </section>

          {data.unlisted.length > 0 || data.unlistedTotal > 0 ? (
            <section aria-label="Lô chưa có dòng" className="grid gap-1.5">
              <h2 className="text-[15px] font-semibold">Lô chưa có dòng ({data.unlistedTotal})</h2>
              <p className="text-[13px] text-muted">
                Các lô này phát sinh sau khi tạo đợt nên chưa nằm trong bảng dòng. Đếm từng lô tại đây.
                {data.unlistedTotal > data.unlisted.length &&
                  ` Đang hiện ${data.unlisted.length} trong ${data.unlistedTotal} lô: đếm xong các lô này rồi bấm Tải lại để hiện tiếp.`}
              </p>
              {unlistedRows.length > 0 && (
                <div className="max-h-[28rem] overflow-auto rounded-panel border border-line">
                  <table aria-label="Lô chưa có dòng" className="w-full text-[13px]">
                    <Head />
                    <tbody>
                      {unlistedRows.map((target) => (
                        <CountRow key={target.lotId} stocktakeId={id} target={target} closed={closed} saved={null} handlers={handlers} />
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : null}

          <section aria-label="Bảng đếm" className="grid gap-2">
            <div className="flex flex-wrap items-end gap-2">
              <Field>
                <Select aria-label="Trạng thái đếm" className="w-auto" value={values.counted} onChange={(event) => setFilter("counted", event.target.value)}>
                  {COUNTED_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <form
                className="flex items-center gap-1"
                onSubmit={(event) => {
                  event.preventDefault();
                  setFilter("sku", skuText.trim());
                }}
              >
                <Input aria-label="Lọc theo mã SKU" placeholder="Mã SKU chính xác" className="w-44" autoComplete="off" value={skuText} onChange={(event) => setSkuText(event.target.value)} />
                <Button type="submit" size="sm">
                  Lọc
                </Button>
              </form>
              {filtersActive && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setSkuText("");
                    reset();
                  }}
                >
                  Xóa bộ lọc
                </Button>
              )}
              <span className="text-[12px] text-muted">↑/↓ đổi dòng · Enter lưu và sang dòng chưa đếm kế tiếp · Esc hủy sửa · Alt+H lịch sử</span>
            </div>

            {!mismatch.ok && (
              <p role="alert" className="rounded-panel border border-warning bg-warning-soft px-3 py-2 text-[13px] text-warning">
                Số dòng không khớp: bảng báo {mismatch.actual} dòng nhưng tóm tắt toàn đợt là {mismatch.expected} (dữ liệu vừa đổi). Bấm Tải lại trước khi tin vào tiến độ.
              </p>
            )}
            {view.error && <ErrorState error={asApiError(view.error)} onRetry={() => void view.refetch()} />}
            {skuMissing && <p role="status" className="text-[13px] text-warning">Không có SKU mã {skuCode}.</p>}
            {data.lines.totalPages > 0 && data.lines.page > lastPage && (
              <p role="status" className="text-[13px] text-warning">
                Trang {data.lines.page + 1} vượt quá số trang hiện có ({data.lines.totalPages}).{" "}
                <button type="button" className={link} onClick={() => setPage(lastPage)}>
                  Về trang cuối
                </button>
              </p>
            )}

            {rows.length === 0 ? (
              <p role="status" className="rounded-panel border border-line px-3 py-6 text-center text-[13px] text-muted">
                {skuMissing ? "Không có dòng nào để hiện." : filtersActive ? "Không có dòng nào khớp bộ lọc trong đợt này." : "Đợt này chưa có dòng nào."}
              </p>
            ) : (
              <div className="max-h-[70vh] overflow-auto rounded-panel border border-line">
                <table aria-label="Bảng đếm kiểm kê" className="w-full text-[13px]">
                  <Head />
                  <tbody>
                    {rows.map((row) => (
                      <CountRow key={row.target.lotId} stocktakeId={id} target={row.target} closed={closed} saved={row.saved} handlers={handlers} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {endOfPage && (
              <p role="status" className="text-[13px] text-muted">
                Hết dòng chưa đếm trong trang này.
                {data.lines.page < lastPage && (
                  <>
                    {" "}
                    <button
                      type="button"
                      className={link}
                      onClick={() => {
                        setEndOfPage(false);
                        setPage(data.lines.page + 1);
                      }}
                    >
                      Sang trang kế
                    </button>
                  </>
                )}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
              <span aria-label="Vị trí trang">
                Dòng {first}-{lastShown} / {data.lines.totalItems} · trang {data.lines.totalPages === 0 ? 0 : data.lines.page + 1}/{data.lines.totalPages} (mỗi trang {COUNT_PAGE_SIZE} dòng)
              </span>
              <span className="flex gap-1">
                <Button size="sm" disabled={data.lines.page <= 0} onClick={() => (clearSaved(), setPage(data.lines.page - 1))}>
                  Trước
                </Button>
                <Button size="sm" disabled={data.lines.page >= lastPage} onClick={() => (clearSaved(), setPage(data.lines.page + 1))}>
                  Sau
                </Button>
                <Button size="sm" disabled={data.lines.page >= lastPage} onClick={() => (clearSaved(), setPage(lastPage))}>
                  Trang cuối
                </Button>
              </span>
            </div>
          </section>
        </>
      )}

      {history && <CountHistory stocktakeId={id} lotId={history.lotId} label={`${history.skuCode} · lô ${history.lotCode}`} baseUnit={history.baseUnit} onClose={() => setHistory(null)} />}
    </div>
  );
}
