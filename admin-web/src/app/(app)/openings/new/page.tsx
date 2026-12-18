import type { Metadata } from "next";
import { OpeningForm } from "@/components/stock-write/opening-form";

export const metadata: Metadata = { title: "Tồn đầu kỳ" };

export default function NewOpeningPage() {
  return <OpeningForm />;
}
