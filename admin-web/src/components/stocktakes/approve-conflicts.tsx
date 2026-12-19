"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { asApiError } from "@/lib/api";
import {
  buildLotIndex,
  conflictLotIds,
  conflictRemainder,
  lotLabel,
  type Conflict,
  type LotIndex,
} from "@/lib/stocktake-review";
import { formatDateTime, formatQuantity } from "@/lib/format";

const link = "text-accent underline-offset-4 hover:underline";

const TITLES: Record<Conflict["code"], string> = {
  STOCKTAKE_INCOMPLETE: "Đợt kiểm kê chưa đầy đủ",
  STOCKTAKE_RETROACTIVE: "Có biến động hồi tố sau khi đếm",
  STOCKTAKE_HISTORY_NEGATIVE: "Điều chỉnh làm tồn lịch sử âm",
};

const HELP: Record<Conflict["code"], string> = {
  STOCKTAKE_INCOMPLETE: "Còn dòng chưa đếm hoặc lô chưa có dòng. Đếm xong các mục dưới đây rồi duyệt lại.",
  STOCKTAKE_RETROACTIVE: "Các dòng dưới đây có biến động kho ghi nhận với thời điểm trước giờ đếm. Hãy đếm lại các dòng đó sau biến động, hoặc hủy đợt và tạo đợt mới.",
  STOCKTAKE_HISTORY_NEGATIVE: "Ghi sổ điều chỉnh sẽ làm số tồn tại một thời điểm trong lịch sử xuống dưới 0. Kiểm tra lại số đếm hoặc các phiếu kho liên quan.",
};

/**
 * Danh sách lỗi của Backend (tối đa 50 mục, kèm tổng thật). Backend chỉ trả ID nên tên SKU/lô được tra **từ toàn đợt** (không theo bộ lọc
 * đang xem), theo `lotId` và có đối chiếu `skuId`, tuần tự và tối đa 20 trang. Không tra được thì hiện ID chính xác (docs/74 N7).
 */
/** Mỗi lỗi mới là một lần gắn mới (nơi gọi gỡ rồi gắn lại khi gửi lại), nên không cần đặt lại state trong effect. */
export function ApproveConflicts({ stocktakeId, conflict }: { stocktakeId: number; conflict: Conflict }) {
  const [index, setIndex] = useState<LotIndex | null>(null);
  const [lookupFailed, setLookupFailed] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    buildLotIndex(stocktakeId, conflictLotIds(conflict), controller.signal)
      .then(setIndex)
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setLookupFailed(asApiError(caught).detail);
      });
    return () => controller.abort();
  }, [stocktakeId, conflict]);

  const label = (skuId: number, lotId: number) => lotLabel(index, skuId, lotId);
  /** Tới màn đếm đúng SKU khi tra được mã (khớp cả `skuId`); không thì chỉ lọc "Chưa đếm". */
  const countHref = (skuId: number, lotId: number) => {
    const found = index?.get(lotId);
    const sku = found && found.skuId === skuId ? `&sku=${encodeURIComponent(found.skuCode)}` : "";
    return `/stocktakes/${stocktakeId}?counted=no${sku}`;
  };
  const more = (total: number, shown: number) => {
    const rest = conflictRemainder(total, shown);
    return rest > 0 ? <li className="text-muted">và {rest} mục khác (máy chủ chỉ liệt kê tối đa {conflict.limit} mục)</li> : null;
  };

  return (
    <section aria-label="Lý do chưa duyệt được" className="grid gap-1.5 rounded-panel border border-danger bg-danger-soft px-3 py-2 text-[13px]">
      <p className="font-medium text-danger" data-code={conflict.code}>
        {TITLES[conflict.code]}
      </p>
      <p>{HELP[conflict.code]}</p>
      {lookupFailed && <p className="text-muted">Chưa tra được tên SKU/lô ({lookupFailed}); đang hiện mã định danh.</p>}
      <div className="max-h-56 overflow-auto">
        {conflict.code === "STOCKTAKE_INCOMPLETE" && (
          <>
            <p className="font-medium">Dòng chưa đếm: {conflict.uncountedTotal}</p>
            <ul className="ml-4 list-disc">
              {conflict.uncountedLines.map((line) => (
                <li key={line.lineId}>
                  <Link href={countHref(line.skuId, line.lotId)} className={link}>
                    {label(line.skuId, line.lotId)}
                  </Link>
                </li>
              ))}
              {more(conflict.uncountedTotal, conflict.uncountedLines.length)}
            </ul>
            <p className="mt-1 font-medium">Lô chưa có dòng: {conflict.unlistedTotal}</p>
            <ul className="ml-4 list-disc">
              {conflict.unlistedLots.map((lot) => (
                <li key={lot.lotId}>
                  {label(lot.skuId, lot.lotId)}
                  {lot.currentQty !== null && <span className="text-muted"> · tồn hiện tại {formatQuantity(lot.currentQty)}</span>}
                </li>
              ))}
              {more(conflict.unlistedTotal, conflict.unlistedLots.length)}
            </ul>
          </>
        )}
        {conflict.code === "STOCKTAKE_RETROACTIVE" && (
          <>
            <p className="font-medium">Dòng bị ảnh hưởng: {conflict.total}</p>
            <ul className="ml-4 list-disc">
              {conflict.lines.map((line) => (
                <li key={line.lineId}>{label(line.skuId, line.lotId)}</li>
              ))}
              {more(conflict.total, conflict.lines.length)}
            </ul>
          </>
        )}
        {conflict.code === "STOCKTAKE_HISTORY_NEGATIVE" && (
          <>
            <p className="font-medium">Mốc làm tồn âm: {conflict.total}</p>
            <ul className="ml-4 list-disc">
              {conflict.items.map((item, position) => (
                <li key={`${item.lotId}-${item.at}-${position}`}>
                  {label(item.skuId, item.lotId)} · lúc {formatDateTime(item.at)} · tồn sẽ là <span className="tabular-nums">{formatQuantity(item.running)}</span>
                </li>
              ))}
              {more(conflict.total, conflict.items.length)}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
