import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SkuEdit } from "@/components/skus/sku-pages";

export const metadata: Metadata = { title: "Sửa SKU" };

export default async function EditSkuPage({ params }: { params: Promise<{ skuId: string }> }) {
  const { skuId } = await params;
  if (!/^[1-9]\d{0,14}$/.test(skuId)) notFound();
  return <SkuEdit skuId={Number(skuId)} />;
}
