"use client";

import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useListParams } from "@/components/data/use-list-params";
import { RequireRole } from "@/components/form/form-parts";
import { Field } from "@/components/inventory/parts";
import { ErrorState, LoadingState } from "@/components/states";
import { useSession } from "@/components/session/session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { asApiError } from "@/lib/api";
import { CATALOG_KEY } from "@/lib/catalog";
import { EMPTY, formatDateTime, formatQuantity, formatWithUnit } from "@/lib/format";
import { INVENTORY_KEY } from "@/lib/inventory";
import { findSkuByCode, normalizeSkuCode } from "@/lib/skus";
import { fetchBlindSummary } from "@/lib/stocktake-count";
import { canApproveStocktake, fetchReview, REVIEW_KEY, type ApprovalResult, type ReviewFilters, type ReviewLine, type ReviewView } from "@/lib/stocktake-review";
import { unresolvedApprove } from "@/lib/stocktake-approve";
import { ApproveDialog } from "./approve-dialog";
import { ApproveReconcile } from "./approve-reconcile";
import { ResultSection } from "./result-section";

const link = "text-accent underline-offset-4 hover:underline";
const th = "px-2 py-1 font-medium";
const num = "px-2 py-1 text-right tabular-nums";

export const BLIND_NOTE =
  "Đếm mù chỉ là quy ước giao diện để người đếm không bị ảnh hưởng, không phải cơ chế bảo mật của máy chủ. Màn này hiện số hệ thống lúc đếm và chênh lệch của đợt.";

/** Hủy truy vấn đang chạy và xóa mọi số liệu đối chiếu khỏi cache (khi rời màn, mất quyền, hoặc đã duyệt xong). */
function usePurgeReview(): () => void {
  const client = useQueryClient();
  const purge = () => {
    void client.cancelQueries({ queryKey: [INVENTORY_KEY, REVIEW_KEY] });
    client.removeQueries({ queryKey: [INVENTORY_KEY, REVIEW_KEY] });
  };
  useEffect(() => purge, []); // eslint-disable-line react-hooks/exhaustive-deps -- chỉ khi gỡ màn
  return purge;
}

function Row({ line }: { line: ReviewLine }) {
  return (
    <tr className="border-t border-line align-top">
      <td className="px-2 py-1">
        <span className="font-mono">{line.skuCode}</span> <span className="text-muted">{line.skuName}</span>
        <div className="font-mono text-muted">Lô {line.lotCode}</div>
      </td>
      <td className={num}>{formatWithUnit(line.systemQty, line.baseUnit)}</td>
      <td className={num}>{line.countedQty === null ? "Chưa đếm" : formatWithUnit(line.countedQty, line.baseUnit)}</td>
      <td className={num}>{line.variance === null ? EMPTY : formatWithUnit(line.variance, line.baseUnit)}</td>
      <td className={num}>{line.variancePercent === null ? EMPTY : `${formatQuantity(line.variancePercent)}%`}</td>
      <td className="px-2 py-1">
        {line.countedBy?.name ?? EMPTY}
        {line.countedAt && <div className="text-muted">{formatDateTime(line.countedAt)}</div>}
      </td>
      <td className="max-w-64 px-2 py-1">{line.note ?? EMPTY}</td>
      <td className={num}>{formatWithUnit(line.currentQty, line.baseUnit)}</td>
    </tr>
  );
}

function expectedTotal(view: ReviewView, filters: ReviewFilters): number | null {
  if (filters.skuId !== null) return null; // tổng theo SKU không có trong tóm tắt toàn đợt
  return filters.onlyVariance ? view.summary.withVariance : view.summary.lines;
}

function ReviewTable({ id, onResult }: { id: number; onResult: (result: ApprovalResult) => void }) {
  const { values, page, setFilter, setPage, reset } = useListParams(["variance", "sku"]);
  const [dialog, setDialog] = useState(false);
  const { user } = useSession();
  const purge = usePurgeReview();
  const onlyVariance = values.variance !== "all";
  const skuCode = normalizeSkuCode(values.sku);
  const [skuText, setSkuText] = useState(values.sku);

  const lookup = useQuery({
    queryKey: [CATALOG_KEY, "sku-by-code", skuCode],
    queryFn: ({ signal }) => findSkuByCode(skuCode, signal),
    enabled: skuCode !== "",
  });
  const skuId = skuCode !== "" && lookup.data ? lookup.data.id : null;
  const skuMissing = skuCode !== "" && lookup.isSuccess && lookup.data === null;
  const lookupDone = skuCode === "" || lookup.isSuccess;
  const filters: ReviewFilters = { onlyVariance, skuId, page };

  const view = useQuery({
    queryKey: [INVENTORY_KEY, REVIEW_KEY, id, filters],
    queryFn: ({ signal }) => fetchReview(id, filters, signal),
    enabled: lookupDone,
    gcTime: 0,
    placeholderData: keepPreviousData,
  });
  const data = view.data;
  const shown = view.isPlaceholderData ? undefined : data;
  const expected = shown ? expectedTotal(shown, filters) : null;
  const mismatch = shown && expected !== null && shown.lines.totalItems !== expected;
  const locked = unresolvedApprove(user.id, id) !== null;
  const filtersActive = !onlyVariance || skuCode !== "";

  if (!data) {
    return view.error ? <ErrorState error={asApiError(view.error)} onRetry={() => void view.refetch()} /> : <LoadingState />;
  }

  return (
    <div className="grid gap-3">
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
        <span>
          Tổng dòng: <strong className="tabular-nums">{data.summary.lines}</strong>
        </span>
        <span>
          Đã đếm: <strong className="tabular-nums">{data.summary.counted}</strong>
        </span>
        <span>
          Chưa đếm: <strong className="tabular-nums">{data.summary.uncounted}</strong>
        </span>
        <span>
          Có chênh lệch: <strong className="tabular-nums">{data.summary.withVariance}</strong>
        </span>
        <span>
          Lô chưa có dòng: <strong className="tabular-nums">{data.unlistedTotal}</strong>
        </span>
      </p>

      {data.unlistedTotal > 0 && (
        <p role="status" className="rounded-panel border border-warning bg-warning-soft px-3 py-2 text-[13px] text-warning">
          Còn {data.unlistedTotal} lô chưa có dòng. Máy chủ sẽ từ chối duyệt tới khi các lô này được đếm.{" "}
          <Link href={`/stocktakes/${id}`} className={link}>
            Mở màn đếm
          </Link>
        </p>
      )}
      {data.summary.uncounted > 0 && (
        <p role="status" className="text-[13px] text-warning">
          Còn {data.summary.uncounted} dòng chưa đếm.{" "}
          <Link href={`/stocktakes/${id}?counted=no`} className={link}>
            Mở danh sách chưa đếm
          </Link>
        </p>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <Field>
          <Select aria-label="Phạm vi dòng" className="w-auto" value={values.variance} onChange={(event) => setFilter("variance", event.target.value)}>
            <option value="">Chỉ dòng có chênh lệch</option>
            <option value="all">Tất cả dòng</option>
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
        <div className="ml-auto">
          <Button variant="primary" disabled={locked} onClick={() => setDialog(true)}>
            Duyệt và ghi sổ
          </Button>
        </div>
      </div>
      {locked && <p className="text-[13px] text-muted">Còn lần duyệt chưa rõ kết quả: đối soát ở khung phía trên trước khi duyệt tiếp.</p>}

      {mismatch && (
        <p role="alert" className="rounded-panel border border-warning bg-warning-soft px-3 py-2 text-[13px] text-warning">
          Số dòng không khớp: bảng báo {shown.lines.totalItems} dòng nhưng tóm tắt toàn đợt là {expected} (dữ liệu vừa đổi). Bấm Tải lại trước khi duyệt.
        </p>
      )}
      {skuMissing && (
        <p role="status" className="text-[13px] text-warning">
          Không có SKU mã {skuCode}.
        </p>
      )}
      {view.error && <ErrorState error={asApiError(view.error)} onRetry={() => void view.refetch()} />}

      {data.lines.items.length === 0 ? (
        <p role="status" className="rounded-panel border border-line px-3 py-6 text-center text-[13px] text-muted">
          {skuMissing ? "Không có dòng nào để hiện." : onlyVariance && skuCode === "" ? "Không có dòng nào chênh lệch." : "Không có dòng nào khớp bộ lọc."}
        </p>
      ) : (
        <div className="max-h-[70vh] overflow-auto rounded-panel border border-line">
          <table aria-label="Bảng đối chiếu kiểm kê" className="w-full text-[13px]">
            <thead className="sticky top-0 z-[1] bg-subtle text-left">
              <tr>
                <th className={th}>SKU / Lô</th>
                <th className={`${th} text-right`}>Tồn hệ thống lúc đếm</th>
                <th className={`${th} text-right`}>Đã đếm</th>
                <th className={`${th} text-right`}>Chênh lệch</th>
                <th className={`${th} text-right`}>%</th>
                <th className={th}>Người đếm</th>
                <th className={th}>Ghi chú</th>
                <th className={`${th} text-right`}>Tồn hiện tại</th>
              </tr>
            </thead>
            <tbody>
              {data.lines.items.map((line) => (
                <Row key={line.id} line={line} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data.lines.totalPages > 1 && (
        <div className="flex items-center gap-2 text-[13px]">
          <Button size="sm" disabled={page <= 0} onClick={() => setPage(page - 1)}>
            Trang trước
          </Button>
          <span className="tabular-nums">
            Trang {data.lines.page + 1}/{data.lines.totalPages} · {data.lines.totalItems} dòng
          </span>
          <Button size="sm" disabled={page + 1 >= data.lines.totalPages} onClick={() => setPage(page + 1)}>
            Trang sau
          </Button>
        </div>
      )}

      {dialog && (
        <ApproveDialog
          stocktakeId={id}
          summary={data.summary}
          unlistedTotal={data.unlistedTotal}
          onClose={() => setDialog(false)}
          onApproved={(result) => {
            setDialog(false);
            purge();
            onResult(result);
          }}
        />
      )}
    </div>
  );
}

function ReviewBody({ id }: { id: number }) {
  const [confirmed, setConfirmed] = useState(false);
  const [result, setResult] = useState<ApprovalResult | null>(null);
  const purge = usePurgeReview();
  // Chỉ đọc trạng thái và tóm tắt đếm mù: không có số hệ thống/chênh lệch trước khi người dùng xác nhận.
  const gate = useQuery({ queryKey: [INVENTORY_KEY, "stocktake", id], queryFn: ({ signal }) => fetchBlindSummary(id, signal) });
  const status = gate.data?.status;

  function resolved(next: ApprovalResult) {
    purge();
    setResult(next);
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Đối chiếu và duyệt kiểm kê #{id}</h1>
        <div className="flex flex-wrap items-center gap-2">
          {status && <Badge tone={status === "DRAFT" ? "info" : status === "POSTED" ? "success" : "neutral"}>{status === "DRAFT" ? "Đang kiểm" : status === "POSTED" ? "Đã ghi sổ" : "Đã hủy"}</Badge>}
          <Link href={`/documents/${id}`} className={link}>
            Chi tiết chứng từ
          </Link>
          <Link href={`/stocktakes/${id}`} className={link}>
            {status === "POSTED" ? "Xem kết quả" : "Màn đếm"}
          </Link>
        </div>
      </div>

      <ApproveReconcile stocktakeId={id} onResolved={resolved} />

      {result ? (
        <ResultSection id={id} fresh={result} />
      ) : gate.error && !gate.data ? (
        <ErrorState error={asApiError(gate.error)} onRetry={() => void gate.refetch()} />
      ) : !gate.data ? (
        <LoadingState />
      ) : status !== "DRAFT" ? (
        <p role="alert" className="rounded-panel border border-line bg-subtle px-3 py-2 text-[13px]">
          {status === "POSTED" ? "Đợt đã được ghi sổ nên không đối chiếu hay duyệt lại." : "Đợt đã bị hủy nên không duyệt được."}{" "}
          <Link href={status === "POSTED" ? `/stocktakes/${id}` : `/documents/${id}`} className={link}>
            {status === "POSTED" ? "Xem kết quả" : "Xem chứng từ"}
          </Link>
        </p>
      ) : !confirmed ? (
        <section aria-label="Xác nhận trước khi xem số liệu đối chiếu" className="grid max-w-2xl gap-2 rounded-panel border border-line px-4 py-3 text-[13px]">
          <h2 className="text-[15px] font-semibold">Xem số liệu đối chiếu?</h2>
          <p>{BLIND_NOTE}</p>
          <p>Chỉ tiếp tục khi việc đếm đã xong và bạn là người duyệt. Người đã từng đếm đợt này không được duyệt đợt đó.</p>
          <div>
            <Button variant="primary" onClick={() => setConfirmed(true)}>
              Xem số liệu đối chiếu
            </Button>
          </div>
        </section>
      ) : (
        <ReviewTable id={id} onResult={resolved} />
      )}
    </div>
  );
}

/** Màn đối chiếu và duyệt (đợt 4.5e, docs/74 N1-N6). Chỉ OWNER/MANAGER; máy chủ vẫn là nơi quyết định quyền và điều kiện nghiệp vụ. */
export function ReviewScreen({ id }: { id: number }) {
  return (
    <RequireRole allow={canApproveStocktake} backHref="/stocktakes" backLabel="Về danh sách kiểm kê">
      <ReviewBody key={id} id={id} />
    </RequireRole>
  );
}
