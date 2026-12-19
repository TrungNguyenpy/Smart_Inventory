"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { asApiError } from "@/lib/api";
import { EMPTY, formatDateTime, formatQuantity } from "@/lib/format";
import { INVENTORY_KEY } from "@/lib/inventory";
import { fetchBlindHistory } from "@/lib/stocktake-count";

/**
 * Lịch sử đếm của một dòng, mới nhất trước. Chỉ hiện giờ, người đếm, số đếm (đơn vị gốc), ghi chú, nguồn và nhãn "đã bị thay thế":
 * bộ đọc đếm mù đã bỏ `systemQty`, `variance`, `variancePercent` ngay khi đọc.
 */
export function CountHistory({ stocktakeId, lotId, label, baseUnit, onClose }: { stocktakeId: number; lotId: number; label: string; baseUnit: string; onClose: () => void }) {
  const [page, setPage] = useState(0);
  const history = useQuery({
    queryKey: [INVENTORY_KEY, "stocktake-history", stocktakeId, lotId, page],
    queryFn: ({ signal }) => fetchBlindHistory(stocktakeId, lotId, page, signal),
    placeholderData: keepPreviousData,
  });
  const data = history.data;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title={`Lịch sử đếm: ${label}`} description="Mới nhất trước. Số đếm theo đơn vị gốc của SKU.">
      {history.error ? (
        <div role="alert" className="grid gap-2 text-danger">
          <p>{asApiError(history.error).detail}</p>
          <div>
            <Button size="sm" onClick={() => void history.refetch()}>
              Thử lại
            </Button>
          </div>
        </div>
      ) : !data ? (
        <p role="status" className="text-muted">
          Đang tải lịch sử…
        </p>
      ) : data.items.length === 0 ? (
        <p className="text-muted">Chưa có lần đếm nào.</p>
      ) : (
        <div className="grid gap-2">
          <div className="max-h-80 overflow-auto">
            <table aria-label="Lịch sử đếm" className="w-full text-[13px]">
              <thead className="sticky top-0 bg-subtle text-left">
                <tr>
                  <th className="px-2 py-1 font-medium">Lúc</th>
                  <th className="px-2 py-1 font-medium">Người đếm</th>
                  <th className="px-2 py-1 text-right font-medium">Số đếm</th>
                  <th className="px-2 py-1 font-medium">Ghi chú</th>
                  <th className="px-2 py-1 font-medium">Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => (
                  <tr key={item.id} className="border-t border-line">
                    <td className="px-2 py-1">{formatDateTime(item.countedAt)}</td>
                    <td className="px-2 py-1">{item.countedBy.name || EMPTY}</td>
                    <td className="px-2 py-1 text-right tabular-nums">
                      {formatQuantity(item.countedQty)} {baseUnit}
                    </td>
                    <td className="px-2 py-1">{item.note ?? EMPTY}</td>
                    <td className="px-2 py-1">{item.superseded ? "Đã bị thay thế" : "Hiện hành"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between gap-2 text-[13px]">
            <span>
              Trang {data.page + 1}/{Math.max(1, data.totalPages)} · {data.totalItems} lần đếm
            </span>
            <span className="flex gap-1">
              <Button size="sm" disabled={page <= 0} onClick={() => setPage(page - 1)}>
                Trước
              </Button>
              <Button size="sm" disabled={page + 1 >= data.totalPages} onClick={() => setPage(page + 1)}>
                Sau
              </Button>
            </span>
          </div>
        </div>
      )}
      <div className="mt-3 text-right">
        <Button onClick={onClose}>Đóng</Button>
      </div>
    </Dialog>
  );
}
