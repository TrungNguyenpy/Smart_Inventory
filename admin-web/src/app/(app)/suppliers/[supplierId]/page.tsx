import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LoadingState } from "@/components/states";
import { SupplierDetail } from "@/components/suppliers/supplier-detail";

export const metadata: Metadata = { title: "Nhà cung cấp" };

export default async function SupplierPage({ params }: { params: Promise<{ supplierId: string }> }) {
  const { supplierId } = await params;
  if (!/^[1-9]\d{0,14}$/.test(supplierId)) notFound();
  return (
    <Suspense fallback={<LoadingState />}>
      <SupplierDetail supplierId={Number(supplierId)} />
    </Suspense>
  );
}
