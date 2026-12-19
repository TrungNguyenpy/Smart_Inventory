"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { CreateOrderDialog } from "@/components/expected-orders/order-dialogs";
import { RequireRole } from "@/components/form/form-parts";
import { Facts, RefreshButton } from "@/components/inventory/parts";
import { useSession } from "@/components/session/session-provider";
import { ErrorState, LoadingState } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { asApiError } from "@/lib/api";
import { NO_AUTO_REFRESH } from "@/lib/alerts";
import { canManageOrders } from "@/lib/expected-orders";
import type { Quantity } from "@/lib/exact-decode";
import { baseUnitLabel, EMPTY, formatDate, formatQuantity, formatWithUnit, type BaseUnit } from "@/lib/format";
import {
  CONFIDENCE_LABELS,
  fetchSuggestionDetail,
  hasSuggestedQty,
  suggestionDetailKey,
  USAGE_SOURCE_LABELS,
  WARNING_INFO,
  type Suggestion,
  type SuggestionDetail as Detail,
} from "@/lib/replenishment";
import { WarningBadge } from "./parts";

const link = "text-accent underline-offset-4 hover:underline";
const th = "border-b border-line px-3 py-1.5 text-left text-xs font-medium text-muted";
const td = "border-b border-line px-3 py-1.5 align-top";

type Row = { symbol: string; name: string; value: ReactNode; how: string };

const days = (value: number | null) => (value === null ? EMPTY : `${value} ngày`);

/**
 * Bảng diễn giải: ký hiệu theo BA (docs/01 mục 4.4), giá trị do Backend trả, công thức viết ra để đối chiếu.
 * Web không tính lại số nào; ô không có giá trị hiện "—" (Backend không đủ dữ liệu để tính).
 */
function formulaRows(s: Suggestion): Row[] {
  const unit: BaseUnit = s.sku.baseUnit;
  const amount = (value: Quantity | null) => formatWithUnit(value, unit);
  const source = USAGE_SOURCE_LABELS[s.usageSource];
  return [
    { symbol: "W", name: "Số ngày xét lịch sử", value: days(s.windowDays), how: "Cửa sổ cố định theo cấu hình" },
    {
      symbol: "D",
      name: "Số ngày hợp lệ",
      value: days(s.validDays),
      how: `Bỏ ${s.excludedDays.beforeFirstReceipt} ngày trước lần nhập đầu, ${s.excludedDays.noStock} ngày không có tồn, ${s.excludedDays.depleted} ngày cạn hàng giữa ngày`,
    },
    { symbol: "C", name: "Tổng tiêu thụ trong D ngày", value: amount(s.consumedQty), how: "Tổng xuất kho đã ghi sổ trong các ngày hợp lệ" },
    {
      symbol: "d",
      name: "Tiêu thụ mỗi ngày",
      value: amount(s.dailyUsage),
      how: `d = C / D khi đủ dữ liệu, hoặc ước lượng tay. Nguồn: ${source}. Độ tin cậy: ${CONFIDENCE_LABELS[s.confidence]}`,
    },
    { symbol: "L", name: "Thời gian giao hàng", value: days(s.leadTimeDays), how: "Từ SKU hoặc nhà cung cấp; thiếu thì không đề xuất số lượng" },
    { symbol: "R", name: "Chu kỳ rà soát", value: days(s.reviewDays), how: "Cấu hình SKU" },
    { symbol: "S", name: "Số ngày tồn an toàn", value: days(s.safetyDays), how: "Cấu hình SKU" },
    { symbol: "M", name: "Tồn tối thiểu", value: amount(s.minStock), how: "Cấu hình SKU" },
    { symbol: "SS", name: "Tồn an toàn", value: amount(s.safetyStock), how: "SS = max(M, d × S)" },
    { symbol: "ROP", name: "Điểm đặt hàng", value: amount(s.reorderPoint), how: "ROP = d × L + SS" },
    {
      symbol: "U",
      name: "Lượng dùng kịp (theo FEFO)",
      value: amount(s.usableQty),
      how: `Phần tồn dự kiến dùng trước hạn. Khác tồn khả dụng ${amount(s.availableQty)} (tồn trừ hàng đã hết hạn)`,
    },
    { symbol: "O", name: "Đang đặt, chưa về", value: amount(s.onOrderQty), how: "Tổng phần còn thiếu của các đơn đã đặt còn mở, kể cả đơn quá ngày dự kiến" },
    { symbol: "IP", name: "Tồn dự kiến", value: amount(s.inventoryPosition), how: "IP = U + O" },
    { symbol: "Cần đặt", name: "Điều kiện đặt hàng", value: s.needsOrder ? "Có" : "Chưa", how: "Cần đặt khi IP ≤ ROP và ROP > 0" },
    { symbol: "Q_thô", name: "Lượng thô", value: amount(s.rawOrderQty), how: "Q_thô = max(0, d × (L + R) + SS − IP)" },
    {
      symbol: "Q",
      name: "Lượng đề xuất",
      value: <span className="font-medium">{amount(s.suggestedQty)}</span>,
      how: `Làm tròn Q_thô lên theo quy cách đặt (${amount(s.orderPackQty)}), rồi bảo đảm không dưới tối thiểu đặt MOQ (${amount(s.moqQty)}). Q_thô = 0 thì Q = 0`,
    },
    {
      symbol: "Q_max",
      name: "Lượng tối đa dùng kịp",
      value: amount(s.maxOrderQty),
      how: `Q_max = max(0, d × (L + H) − IP), H = ${days(s.shelfLifeDays)} dùng điển hình. Q lớn hơn Q_max thì cảnh báo, không tự cắt`,
    },
    { symbol: "U / d", name: "Số ngày còn lại", value: s.daysOfCover === null ? EMPTY : `${formatQuantity(s.daysOfCover)} ngày`, how: "Ngày còn lại = U / d; không tiêu thụ thì không có" },
    {
      symbol: "Kiểm kê",
      name: "Thiếu hụt khi kiểm kê",
      value: amount(s.shortageQty),
      how: `Tỷ lệ thiếu hụt (0 đến 1): ${formatQuantity(s.shortageRatio)}. Chỉ hiển thị cạnh gợi ý, không đưa vào công thức. ${s.negativeHistoryDays} ngày có tồn dựng lại âm`,
    },
  ];
}

function FormulaTable({ rows }: { rows: Row[] }) {
  return (
    <div className="overflow-x-auto rounded-panel border border-line bg-surface">
      <table aria-label="Diễn giải công thức" className="w-full border-collapse">
        <thead>
          <tr>
            <th className={th}>Ký hiệu</th>
            <th className={th}>Đại lượng</th>
            <th className={`${th} text-right`}>Giá trị</th>
            <th className={th}>Cách tính / nguồn</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.symbol}>
              <td className={`${td} font-mono`}>{row.symbol}</td>
              <td className={td}>{row.name}</td>
              <td className={`${td} text-right tabular-nums`}>{row.value}</td>
              <td className={`${td} text-muted`}>{row.how}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LotsTable({ detail }: { detail: Detail }) {
  const unit = detail.suggestion.sku.baseUnit;
  if (detail.lots.length === 0) return <p className="text-muted">Không có lô nào còn tồn.</p>;
  return (
    <div className="overflow-x-auto rounded-panel border border-line bg-surface">
      <table aria-label="Lô hàng theo FEFO" className="w-full border-collapse">
        <thead>
          <tr>
            <th className={th}>Lô</th>
            <th className={th}>Hạn dùng</th>
            <th className={`${th} text-right`}>Tồn</th>
            <th className={`${th} text-right`}>Ngày dùng hết</th>
            <th className={`${th} text-right`}>Dùng kịp</th>
            <th className={`${th} text-right`}>Có nguy cơ bỏ</th>
            <th className={`${th} text-right`}>Còn lại sau khi dùng</th>
          </tr>
        </thead>
        <tbody>
          {detail.lots.map((lot) => (
            <tr key={lot.lot.id}>
              <td className={td}>{lot.lot.code}</td>
              <td className={td}>{formatDate(lot.expiryDate)}</td>
              <td className={`${td} text-right tabular-nums`}>{formatWithUnit(lot.qty, unit)}</td>
              <td className={`${td} text-right tabular-nums`}>{lot.daysToUse === null ? EMPTY : `${lot.daysToUse} ngày`}</td>
              <td className={`${td} text-right tabular-nums`}>{formatWithUnit(lot.usedQty, unit)}</td>
              <td className={`${td} text-right tabular-nums`}>{formatWithUnit(lot.wasteRiskQty, unit)}</td>
              <td className={`${td} text-right tabular-nums`}>{formatWithUnit(lot.usableAfter, unit)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Trạng thái từng ngày do Backend trả (`DayStatus`). Ngày hợp lệ là COUNTED và DEPLETED_COUNTED. */
const DAY_STATUS_LABELS: Record<string, string> = {
  COUNTED: "Hợp lệ",
  DEPLETED_COUNTED: "Hợp lệ (cạn hàng cuối ngày)",
  DEPLETED_EXCLUDED: "Loại: cạn hàng giữa ngày",
  NO_STOCK: "Loại: không có tồn",
  BEFORE_FIRST_RECEIPT: "Loại: trước lần nhập đầu",
};

function DaysTable({ detail }: { detail: Detail }) {
  const unit = detail.suggestion.sku.baseUnit;
  if (detail.days.length === 0) return <p className="text-muted">Chưa có ngày nào trong cửa sổ.</p>;
  return (
    <div className="max-h-96 overflow-auto rounded-panel border border-line bg-surface">
      <table aria-label="Tiêu thụ theo ngày" className="w-full border-collapse">
        <thead>
          <tr>
            <th className={th}>Ngày</th>
            <th className={`${th} text-right`}>Tiêu thụ</th>
            <th className={th}>Trạng thái</th>
          </tr>
        </thead>
        <tbody>
          {detail.days.map((day) => (
            <tr key={day.date}>
              <td className={td}>{formatDate(day.date)}</td>
              <td className={`${td} text-right tabular-nums`}>{formatWithUnit(day.consumedQty, unit)}</td>
              <td className={td}>{DAY_STATUS_LABELS[day.status] ?? day.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Detail({ skuId }: { skuId: number }) {
  const { user } = useSession();
  const [ordering, setOrdering] = useState(false);
  const detail = useQuery({
    queryKey: suggestionDetailKey(skuId),
    queryFn: ({ signal }) => fetchSuggestionDetail(skuId, signal),
    ...NO_AUTO_REFRESH,
  });
  const back = (
    <Link href="/replenishment" className="justify-self-start text-accent underline-offset-4 hover:underline">
      ← Gợi ý nhập
    </Link>
  );
  if (!detail.data) {
    const failure = detail.error ? asApiError(detail.error) : null;
    return (
      <div className="grid gap-3">
        {back}
        {failure?.code === "SKU_INACTIVE" ? (
          <p role="alert" className="text-danger">
            SKU đã ngừng dùng nên không có gợi ý nhập. <Link href={`/inventory/${skuId}`} className={link}>Xem tồn kho</Link>
          </p>
        ) : failure ? (
          <ErrorState error={failure} onRetry={() => void detail.refetch()} />
        ) : (
          <LoadingState />
        )}
      </div>
    );
  }

  const s = detail.data.suggestion;
  const unit = s.sku.baseUnit;
  return (
    <div className="grid gap-4">
      {back}
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">
          {s.sku.code} · {s.sku.name}
        </h1>
        {s.needsOrder ? <Badge tone="danger">Cần đặt</Badge> : <Badge>Chưa cần đặt</Badge>}
        <span className="ml-auto flex items-center gap-2">
          {canManageOrders(user.role) && (
            <Button variant="primary" onClick={() => setOrdering(true)}>
              Ghi nhận đặt hàng
            </Button>
          )}
          <RefreshButton />
        </span>
      </div>
      <Facts
        label="Tóm tắt gợi ý"
        items={[
          ["Tính đến", formatDate(s.asOf)],
          ["Lượng đề xuất (Q)", formatWithUnit(s.suggestedQty, unit)],
          ["Dùng được (U)", formatWithUnit(s.usableQty, unit)],
          ["Đang đặt (O)", formatWithUnit(s.onOrderQty, unit)],
          ["Ngày còn lại", s.daysOfCover === null ? EMPTY : `${formatQuantity(s.daysOfCover)} ngày`],
        ]}
      />
      <p className="text-[13px] text-muted">
        Mọi số do máy chủ tính; web chỉ hiển thị. Đơn vị: {baseUnitLabel(unit)}.{" "}
        <Link href={`/expected-orders?skuId=${s.sku.id}`} className={link}>
          Đơn đã đặt của SKU này
        </Link>
        {" · "}
        <Link href={`/inventory/${s.sku.id}`} className={link}>
          Tồn kho
        </Link>
      </p>
      {s.warnings.length > 0 && (
        <section aria-label="Cảnh báo" className="grid gap-1">
          <h2 className="text-base font-semibold">Cảnh báo</h2>
          <ul className="grid gap-1">
            {s.warnings.map((code) => (
              <li key={code} className="flex flex-wrap items-center gap-2">
                <WarningBadge code={code} />
                <span className="text-[13px] text-muted">{WARNING_INFO[code]?.hint ?? `Mã cảnh báo ${code}.`}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-label="Diễn giải công thức" className="grid gap-1">
        <h2 className="text-base font-semibold">Diễn giải công thức</h2>
        <FormulaTable rows={formulaRows(s)} />
      </section>
      <section aria-label="Lô hàng" className="grid gap-1">
        <h2 className="text-base font-semibold">Lô hàng theo FEFO</h2>
        <LotsTable detail={detail.data} />
      </section>
      <section aria-label="Tiêu thụ theo ngày" className="grid gap-1">
        <h2 className="text-base font-semibold">Tiêu thụ theo ngày</h2>
        <DaysTable detail={detail.data} />
      </section>
      {ordering && (
        <CreateOrderDialog
          initialSku={{ id: s.sku.id, label: `${s.sku.code} — ${s.sku.name}` }}
          hint={hasSuggestedQty(s.suggestedQty) ? `Lượng đề xuất: ${formatWithUnit(s.suggestedQty, unit)} (đơn vị gốc). Chọn đơn vị và nhập số lượng thật sự đã đặt.` : undefined}
          onClose={() => setOrdering(false)}
          onDone={() => setOrdering(false)}
        />
      )}
    </div>
  );
}

/** Chỉ OWNER và MANAGER. SKU vô hiệu: Backend trả 422 `SKU_INACTIVE`. */
export function SuggestionDetail({ skuId }: { skuId: number }) {
  return (
    <RequireRole allow={(role) => role === "OWNER" || role === "MANAGER"} backHref="/" backLabel="Tổng quan">
      <Detail skuId={skuId} />
    </RequireRole>
  );
}
