import type { Metadata } from "next";
import { Suspense } from "react";
import { SkuList } from "@/components/skus/sku-list";
import { LoadingState } from "@/components/states";

export const metadata: Metadata = { title: "SKU" };

export default function SkusPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <SkuList />
    </Suspense>
  );
}
