import type { Metadata } from "next";
import { Overview } from "@/components/shell/overview";

export const metadata: Metadata = { title: "Tổng quan" };

export default function OverviewPage() {
  return <Overview />;
}
