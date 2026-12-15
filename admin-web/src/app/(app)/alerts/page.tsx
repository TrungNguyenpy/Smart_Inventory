import type { Metadata } from "next";
import { Suspense } from "react";
import { AlertList } from "@/components/alerts/alert-list";
import { LoadingState } from "@/components/states";

export const metadata: Metadata = { title: "Cảnh báo" };

export default function AlertsPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <AlertList />
    </Suspense>
  );
}
