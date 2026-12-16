import type { Metadata } from "next";
import { SkuCreate } from "@/components/skus/sku-pages";

export const metadata: Metadata = { title: "Thêm SKU" };

export default function NewSkuPage() {
  return <SkuCreate />;
}
