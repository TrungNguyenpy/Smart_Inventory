import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/states";
import { SupplierList } from "@/components/suppliers/supplier-list";

export const metadata: Metadata = { title: "Nhà cung cấp" };

export default function SuppliersPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <SupplierList />
    </Suspense>
  );
}
