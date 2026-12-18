import type { Metadata } from "next";
import { ReceiptForm } from "@/components/stock-write/receipt-form";

export const metadata: Metadata = { title: "Nhập kho" };

export default function NewReceiptPage() {
  return <ReceiptForm />;
}
