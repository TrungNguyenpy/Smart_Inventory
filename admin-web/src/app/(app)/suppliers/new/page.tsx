import type { Metadata } from "next";
import { SupplierCreate } from "@/components/suppliers/supplier-pages";

export const metadata: Metadata = { title: "Thêm nhà cung cấp" };

export default function NewSupplierPage() {
  return <SupplierCreate />;
}
