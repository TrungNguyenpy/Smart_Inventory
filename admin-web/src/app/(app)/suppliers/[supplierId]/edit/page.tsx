import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SupplierEdit } from "@/components/suppliers/supplier-pages";

export const metadata: Metadata = { title: "Sửa nhà cung cấp" };

export default async function EditSupplierPage({ params }: { params: Promise<{ supplierId: string }> }) {
  const { supplierId } = await params;
  if (!/^[1-9]\d{0,14}$/.test(supplierId)) notFound();
  return <SupplierEdit supplierId={Number(supplierId)} />;
}
