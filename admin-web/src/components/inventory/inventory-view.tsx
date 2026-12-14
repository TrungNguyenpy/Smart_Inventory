"use client";

import { useSearchParams } from "next/navigation";
import { LotList } from "./lot-list";
import { RefreshButton, SubNav } from "./parts";
import { StockList } from "./stock-list";

export function InventoryView() {
  const lots = useSearchParams().get("tab") === "lots";
  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Tồn kho</h1>
        <RefreshButton />
      </div>
      <SubNav
        label="Cách xem tồn kho"
        items={[
          { href: "/inventory", label: "Theo SKU", current: !lots },
          { href: "/inventory?tab=lots", label: "Theo lô", current: lots },
        ]}
      />
      {lots ? <LotList key="lots" /> : <StockList key="stock" />}
    </div>
  );
}
