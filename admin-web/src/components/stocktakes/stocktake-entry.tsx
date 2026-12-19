"use client";

import { useQuery } from "@tanstack/react-query";
import { INVENTORY_KEY } from "@/lib/inventory";
import { fetchBlindSummary } from "@/lib/stocktake-count";
import { CountScreen } from "./count-screen";
import { ResultSection } from "./result-section";

/**
 * `/stocktakes/{id}`: màn đếm cho mọi trạng thái (đợt đã đóng giữ nguyên thông báo "không đếm thêm được" và khung đối soát lần đếm của 4.5d),
 * và đợt đã ghi sổ có thêm phần kết quả duyệt bên dưới. Trạng thái lấy từ bộ đọc đếm mù (chỉ `status`), nên màn đếm không chạm số hệ thống.
 */
export function StocktakeEntry({ id }: { id: number }) {
  const summary = useQuery({ queryKey: [INVENTORY_KEY, "stocktake", id], queryFn: ({ signal }) => fetchBlindSummary(id, signal) });
  return (
    <div className="grid gap-6">
      <CountScreen id={id} />
      {summary.data?.status === "POSTED" && <ResultSection id={id} />}
    </div>
  );
}
