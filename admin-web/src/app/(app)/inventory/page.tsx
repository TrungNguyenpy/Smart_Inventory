import type { Metadata } from "next";
import { Suspense } from "react";
import { InventoryView } from "@/components/inventory/inventory-view";
import { LoadingState } from "@/components/states";

export const metadata: Metadata = { title: "Tồn kho" };

export default function InventoryPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <InventoryView />
    </Suspense>
  );
}
