import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SkuDetail } from "@/components/inventory/sku-detail";
import { LoadingState } from "@/components/states";

export const metadata: Metadata = { title: "Chi tiết SKU" };

export default async function SkuPage({ params }: { params: Promise<{ skuId: string }> }) {
  const { skuId } = await params;
  if (!/^[1-9]\d{0,14}$/.test(skuId)) notFound();
  return (
    <Suspense fallback={<LoadingState />}>
      <SkuDetail skuId={Number(skuId)} />
    </Suspense>
  );
}
