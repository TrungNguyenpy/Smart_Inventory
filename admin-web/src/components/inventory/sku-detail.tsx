"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { ErrorState, LoadingState } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { apiFetch, asApiError } from "@/lib/api";
import { baseUnitLabel, formatWithUnit } from "@/lib/format";
import { fetchSkuStock, INVENTORY_KEY, type Sku } from "@/lib/inventory";
import { LotList } from "./lot-list";
import { MovementList } from "./movement-list";
import { RefreshButton, SubNav } from "./parts";

function Facts({ label, items }: { label: string; items: [string, ReactNode][] }) {
  return (
    <dl aria-label={label} className="flex flex-wrap gap-x-8 gap-y-2 rounded-panel border border-line bg-surface px-3 py-2">
      {items.map(([term, value]) => (
        <div key={term}>
          <dt className="text-xs text-muted">{term}</dt>
          <dd className="font-medium tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function SkuDetail({ skuId }: { skuId: number }) {
  const ledger = useSearchParams().get("view") === "ledger";
  const sku = useQuery({
    queryKey: [INVENTORY_KEY, "sku", skuId],
    queryFn: ({ signal }) => apiFetch<Sku>(`/api/skus/${skuId}`, { signal }),
  });
  const code = sku.data?.code;
  const stock = useQuery({
    queryKey: [INVENTORY_KEY, "sku-stock", skuId, code],
    queryFn: ({ signal }) => fetchSkuStock({ id: skuId, code: code! }, signal),
    enabled: code !== undefined,
  });

  const back = (
    <Link href="/inventory" className="justify-self-start text-accent underline-offset-4 hover:underline">
      ← Tồn kho
    </Link>
  );

  if (!sku.data) {
    return (
      <div className="grid gap-3">
        {back}
        {sku.error ? <ErrorState error={asApiError(sku.error)} onRetry={() => void sku.refetch()} /> : <LoadingState />}
      </div>
    );
  }

  const item = sku.data;
  const unit = baseUnitLabel(item.baseUnit);
  const conversions = item.units.filter((entry) => entry.factor !== 1);
  const totals = stock.data;
  const amount = (value: number) => formatWithUnit(value, item.baseUnit);

  return (
    <div className="grid gap-3">
      {back}
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">
          {item.code} · {item.name}
        </h1>
        {!item.active && <Badge>Ngừng dùng</Badge>}
        {totals?.belowMin && <Badge tone="warning">Dưới tối thiểu</Badge>}
        <span className="ml-auto">
          <RefreshButton />
        </span>
      </div>
      {sku.error && <ErrorState error={asApiError(sku.error)} onRetry={() => void sku.refetch()} />}

      <Facts
        label="Thông tin SKU"
        items={[
          ["Nhóm hàng", item.category ?? "—"],
          ["Đơn vị gốc", unit],
          ["Đơn vị quy đổi", conversions.length === 0 ? "—" : conversions.map((entry) => `1 ${entry.code} = ${amount(entry.factor)}`).join("; ")],
          ["Theo dõi hạn", item.trackExpiry ? "Có" : "Không"],
          ["Tồn tối thiểu", amount(item.minStock)],
          ["Cảnh báo cận hạn trước", `${item.expiryWarnDays} ngày`],
        ]}
      />

      {stock.error ? (
        <ErrorState error={asApiError(stock.error)} onRetry={() => void stock.refetch()} />
      ) : totals ? (
        <Facts
          label="Số lượng tồn"
          items={[
            ["Tổng tồn", amount(totals.quantity)],
            ["Khả dụng", amount(totals.availableQty)],
            ["Hết hạn", amount(totals.expiredQty)],
            ["Cận hạn", amount(totals.nearExpiryQty)],
          ]}
        />
      ) : totals === null ? (
        <p className="text-muted">Không có số liệu tồn cho SKU này.</p>
      ) : (
        <LoadingState rows={2} />
      )}

      <SubNav
        label="Chi tiết SKU"
        items={[
          { href: `/inventory/${skuId}`, label: "Lô (FEFO)", current: !ledger },
          { href: `/inventory/${skuId}?view=ledger`, label: "Sổ cái", current: ledger },
        ]}
      />
      {ledger ? <MovementList skuId={skuId} baseUnit={item.baseUnit} /> : <LotList skuId={skuId} />}
    </div>
  );
}
