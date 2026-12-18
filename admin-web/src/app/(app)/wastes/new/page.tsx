import type { Metadata } from "next";
import { WasteForm } from "@/components/stock-write/waste-form";

export const metadata: Metadata = { title: "Hủy hàng" };

export default function NewWastePage() {
  return <WasteForm />;
}
