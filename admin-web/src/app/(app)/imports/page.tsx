import type { Metadata } from "next";
import { ImportScreen } from "@/components/imports/import-screen";

export const metadata: Metadata = { title: "Import CSV" };

export default function ImportsPage() {
  return <ImportScreen />;
}
