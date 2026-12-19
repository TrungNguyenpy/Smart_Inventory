"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { useSession } from "@/components/session/session-provider";
import { ErrorState, LoadingState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { ErrorAlert } from "@/components/ui/error-alert";
import { asApiError } from "@/lib/api";
import { EMPTY, formatDateTime, formatQuantity, formatWithUnit } from "@/lib/format";
import { INVENTORY_KEY } from "@/lib/inventory";
import { loadApproved, recalledResult, replayApproval } from "@/lib/stocktake-approve";
import { fetchResult, RESULT_KEY, RESULT_PAGE_SIZE, type Adjustment, type Approval, type ApprovalResult, type ReviewLine } from "@/lib/stocktake-review";

const link = "text-accent underline-offset-4 hover:underline";
const th = "px-2 py-1 font-medium";
const money = "px-2 py-1 text-right tabular-nums";

export const CORRECTION_TEXT =
  "Nếu kiểm kê đã ghi sổ bị sai, hãy tạo một đợt kiểm kê điều chỉnh mới (Kiểm kê, Tạo đợt) và đếm lại. Không dùng chức năng đảo phiếu cho việc này, và không đếm hay duyệt lại đợt đã ghi sổ.";

/** Hàng chung cho hai nguồn: phản hồi duyệt (có tồn trước duyệt) và bảng dòng của GET (không có). */
type Row = {
  lotId: number;
  skuCode: string;
  skuName: string;
  baseUnit: string;
  lotCode: string;
  systemQty: string | null;
  preQty: string | null;
  driftQty: string | null;
  countedQty: string | null;
  delta: string | null;
};

const fromAdjustment = (item: Adjustment): Row => ({ ...item, delta: item.delta });
const fromLine = (line: ReviewLine): Row => ({ ...line, preQty: null, driftQty: null, delta: line.variance });

function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (page: number) => void }) {
  if (pages <= 1) return null;
  return (
    <div className="flex items-center gap-2 text-[13px]">
      <Button size="sm" disabled={page <= 0} onClick={() => onPage(page - 1)}>
        Trang trước
      </Button>
      <span className="tabular-nums">
        Trang {page + 1}/{pages}
      </span>
      <Button size="sm" disabled={page + 1 >= pages} onClick={() => onPage(page + 1)}>
        Trang sau
      </Button>
    </div>
  );
}

function AdjustmentTable({ rows }: { rows: Row[] }) {
  return (
    <div className="max-h-[60vh] overflow-auto rounded-panel border border-line">
      <table aria-label="Các dòng đã điều chỉnh" className="w-full text-[13px]">
        <thead className="sticky top-0 z-[1] bg-subtle text-left">
          <tr>
            <th className={th}>SKU</th>
            <th className={th}>Lô</th>
            <th className={`${th} text-right`}>Tồn lúc đếm</th>
            <th className={`${th} text-right`}>Tồn trước duyệt</th>
            <th className={`${th} text-right`}>Biến động từ lúc đếm</th>
            <th className={`${th} text-right`}>Đã đếm</th>
            <th className={`${th} text-right`}>Điều chỉnh</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.lotId} className="border-t border-line">
              <td className="px-2 py-1">
                <span className="font-mono">{row.skuCode}</span> <span className="text-muted">{row.skuName}</span>
              </td>
              <td className="px-2 py-1 font-mono">{row.lotCode}</td>
              <td className={money}>{formatWithUnit(row.systemQty, row.baseUnit)}</td>
              <td className={money}>{row.preQty === null ? EMPTY : formatWithUnit(row.preQty, row.baseUnit)}</td>
              <td className={money}>{row.driftQty === null ? EMPTY : formatWithUnit(row.driftQty, row.baseUnit)}</td>
              <td className={money}>{formatWithUnit(row.countedQty, row.baseUnit)}</td>
              <td className={money}>{row.delta === null ? EMPTY : formatWithUnit(row.delta, row.baseUnit)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ApprovalFacts({ approval }: { approval: Approval }) {
  const s = approval.summary;
  return (
    <dl aria-label="Tóm tắt kết quả duyệt" className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px] md:grid-cols-[auto_1fr_auto_1fr]">
      <dt className="text-muted">Ghi sổ lúc</dt>
      <dd>{formatDateTime(approval.postedAt)}</dd>
      <dt className="text-muted">Người duyệt</dt>
      <dd>{approval.postedBy?.name || EMPTY}</dd>
      <dt className="text-muted">Lý do duyệt</dt>
      <dd>{approval.reason ?? EMPTY}</dd>
      <dt className="text-muted">Tổng dòng</dt>
      <dd className="tabular-nums">{formatQuantity(s.lines)}</dd>
      <dt className="text-muted">Dòng điều chỉnh</dt>
      <dd className="tabular-nums">{formatQuantity(s.adjusted)}</dd>
      <dt className="text-muted">Dòng không đổi</dt>
      <dd className="tabular-nums">{formatQuantity(s.unchanged)}</dd>
      <dt className="text-muted">Dòng tăng</dt>
      <dd className="tabular-nums">{formatQuantity(s.increasedLines)}</dd>
      <dt className="text-muted">Dòng giảm</dt>
      <dd className="tabular-nums">{formatQuantity(s.decreasedLines)}</dd>
    </dl>
  );
}

/**
 * Kết quả của đợt đã ghi sổ (docs/74 N9, N10). Hai nguồn:
 * - **Phản hồi duyệt** (ngay sau khi duyệt, hoặc sau "Tải lại chi tiết điều chỉnh"): đủ `preQty` và `driftQty`, tối đa 2000 dòng, chia trang ở trình duyệt.
 * - **GET** (mở lại, tab khác): chỉ các dòng có chênh lệch, phân trang theo Backend; tồn trước duyệt và biến động hiện "—" (không thay bằng 0, không tự tính).
 * Tổng theo SKU giữ riêng từng đơn vị gốc, không cộng chéo.
 */
export function ResultSection({ id, fresh }: { id: number; fresh?: ApprovalResult }) {
  const { user } = useSession();
  const [detail, setDetail] = useState<ApprovalResult | null>(() => fresh ?? recalledResult(user.id, id));
  const [page, setPage] = useState(0);
  const [replaying, setReplaying] = useState(false);
  const [replayError, setReplayError] = useState<ReturnType<typeof asApiError> | null>(null);

  const view = useQuery({
    queryKey: [INVENTORY_KEY, RESULT_KEY, id, page],
    queryFn: ({ signal }) => fetchResult(id, page, signal),
    enabled: detail === null,
    placeholderData: keepPreviousData,
  });

  const approval = detail?.approval ?? view.data?.approval ?? null;
  if (!approval) {
    return view.error ? (
      <ErrorState error={asApiError(view.error)} onRetry={() => void view.refetch()} />
    ) : view.data ? (
      <p role="status" className="text-[13px] text-warning">
        Đợt đã ghi sổ nhưng máy chủ chưa trả phần kết quả duyệt. Bấm Tải lại trang để đọc lại.
      </p>
    ) : (
      <LoadingState />
    );
  }

  const info = loadApproved(user.id, id);
  const canReplay = detail === null && info !== null && approval.postedBy?.id === user.id && (approval.reason ?? "").trim() === info.reason.trim();

  async function replay() {
    setReplaying(true);
    setReplayError(null);
    try {
      const response = await replayApproval({ userId: user.id, stocktakeId: id });
      setDetail(response.result);
      setPage(0);
    } catch (caught) {
      setReplayError(asApiError(caught));
    } finally {
      setReplaying(false);
    }
  }

  const fromPost = detail !== null;
  const all = detail?.adjustments ?? [];
  const pages = fromPost ? Math.max(1, Math.ceil(all.length / RESULT_PAGE_SIZE)) : (view.data?.lines.totalPages ?? 0);
  const rows: Row[] = fromPost ? all.slice(page * RESULT_PAGE_SIZE, (page + 1) * RESULT_PAGE_SIZE).map(fromAdjustment) : (view.data?.lines.items ?? []).map(fromLine);
  const total = fromPost ? all.length : (view.data?.lines.totalItems ?? 0);
  const mismatch = (fromPost || view.data !== undefined) && !view.isPlaceholderData && total !== approval.summary.adjusted;

  return (
    <section aria-label="Kết quả duyệt" className="grid gap-3">
      <h2 className="text-base font-semibold">Kết quả duyệt</h2>
      <ApprovalFacts approval={approval} />

      <div className="grid gap-1.5">
        <h3 className="text-[15px] font-semibold">Tổng theo SKU</h3>
        <p className="text-[13px] text-muted">Mỗi SKU có đơn vị gốc riêng nên số lượng chỉ cộng trong từng SKU, không có tổng chung toàn đợt.</p>
        {approval.bySku.length === 0 ? (
          <p role="status" className="text-[13px] text-muted">Không có SKU nào được điều chỉnh.</p>
        ) : (
          <div className="overflow-auto rounded-panel border border-line">
            <table aria-label="Tổng điều chỉnh theo SKU" className="w-full text-[13px]">
              <thead className="bg-subtle text-left">
                <tr>
                  <th className={th}>SKU</th>
                  <th className={`${th} text-right`}>Dòng điều chỉnh</th>
                  <th className={`${th} text-right`}>Dòng tăng</th>
                  <th className={`${th} text-right`}>Dòng giảm</th>
                  <th className={`${th} text-right`}>Tổng tăng</th>
                  <th className={`${th} text-right`}>Tổng giảm</th>
                </tr>
              </thead>
              <tbody>
                {approval.bySku.map((sku) => (
                  <tr key={sku.skuId} className="border-t border-line">
                    <td className="px-2 py-1">
                      <span className="font-mono">{sku.skuCode}</span> <span className="text-muted">{sku.skuName}</span>
                    </td>
                    <td className={money}>{formatQuantity(sku.adjustedLines)}</td>
                    <td className={money}>{formatQuantity(sku.increasedLines)}</td>
                    <td className={money}>{formatQuantity(sku.decreasedLines)}</td>
                    <td className={money}>{formatWithUnit(sku.increaseBaseQty, sku.baseUnit)}</td>
                    <td className={money}>{formatWithUnit(sku.decreaseBaseQty, sku.baseUnit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="grid gap-1.5">
        <h3 className="text-[15px] font-semibold">Các dòng đã điều chỉnh ({formatQuantity(total)})</h3>
        {!fromPost && (
          <p role="status" className="text-[13px] text-muted">
            Tồn trước duyệt và biến động từ lúc đếm chỉ có trong phản hồi của lần duyệt; mở lại bằng cách đọc dữ liệu thì hiện &quot;—&quot;, không phải 0.
          </p>
        )}
        {canReplay && (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" loading={replaying} onClick={() => void replay()}>
              Tải lại chi tiết điều chỉnh
            </Button>
            <span className="text-[13px] text-muted">Gửi lại đúng yêu cầu duyệt đã thành công của tài khoản này; máy chủ trả lại kết quả cũ, không ghi thêm.</span>
          </div>
        )}
        {replayError && <ErrorAlert error={replayError} />}
        {mismatch && (
          <p role="alert" className="rounded-panel border border-warning bg-warning-soft px-3 py-2 text-[13px] text-warning">
            Số dòng không khớp: bảng báo {total} dòng nhưng tóm tắt duyệt là {approval.summary.adjusted}. Tải lại trang trước khi tin vào bảng.
          </p>
        )}
        {view.error && detail === null && <ErrorState error={asApiError(view.error)} onRetry={() => void view.refetch()} />}
        {rows.length === 0 && !view.isFetching ? (
          <p role="status" className="rounded-panel border border-line px-3 py-6 text-center text-[13px] text-muted">
            Không có dòng nào được điều chỉnh.
          </p>
        ) : (
          <AdjustmentTable rows={rows} />
        )}
        <Pager page={page} pages={pages} onPage={setPage} />
      </div>

      <p className="text-[13px]">
        Biến động kho sinh ra từ lần duyệt nằm ở{" "}
        <Link href={`/documents/${id}`} className={link}>
          chi tiết chứng từ
        </Link>
        .
      </p>
      <p className="text-[13px] text-muted">{CORRECTION_TEXT}</p>
    </section>
  );
}
