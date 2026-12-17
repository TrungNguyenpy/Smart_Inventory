"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ErrorState, LoadingState } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { asApiError } from "@/lib/api";
import type { Quantity } from "@/lib/exact-decode";
import { baseUnitLabel, formatWithUnit } from "@/lib/format";
import { fetchSkuStock, INVENTORY_KEY } from "@/lib/inventory";
import { fetchSkuExact, showNumber, unitFactorText } from "@/lib/skus";
import { LotList } from "./lot-list";
import { MovementList } from "./movement-list";
import { Facts, RefreshButton, SubNav } from "./parts";

export function SkuDetail({ skuId }: { skuId: number }) {
  const ledger = useSearchParams().get("view") === "ledger";
  const sku = useQuery({
    // Khóa riêng: dữ liệu là ExactSku (giữ số nguyên văn, W1), khác kiểu của `[INVENTORY_KEY, "sku", id]` ở các trang khác.
    queryKey: [INVENTORY_KEY, "sku-exact", skuId],
    queryFn: ({ signal }) => fetchSkuExact(skuId, signal),
  });
  const code = sku.data?.sku.code;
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

  const exact = sku.data;
  const item = exact.sku;
  const unit = baseUnitLabel(item.baseUnit);
  const conversions = item.units.filter((entry) => entry.factor !== 1);
  const totals = stock.data;
  const amount = (value: Quantity) => formatWithUnit(value, item.baseUnit);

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
          ["Đơn vị quy đổi", conversions.length === 0 ? "—" : conversions.map((entry) => `1 ${entry.code} = ${formatWithUnit(unitFactorText(exact, entry), item.baseUnit)}`).join("; ")],
          ["Theo dõi hạn", item.trackExpiry ? "Có" : "Không"],
          ["Tồn tối thiểu", showNumber(exact, "minStock", item.baseUnit)],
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

      <p className="text-[13px] text-muted">
        <Link href={`/documents?skuId=${skuId}`} className="text-accent underline-offset-4 hover:underline">
          Chứng từ của SKU này
        </Link>{" "}
        (không gồm phiếu kiểm kê và phiếu đảo) ·{" "}
        <Link href={`/alerts?skuId=${skuId}`} className="text-accent underline-offset-4 hover:underline">
          Cảnh báo của SKU này
        </Link>
      </p>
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
