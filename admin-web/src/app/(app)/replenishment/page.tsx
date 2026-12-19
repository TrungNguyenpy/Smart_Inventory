import type { Metadata } from "next";
import { Suspense } from "react";
import { SuggestionListPage } from "@/components/replenishment/suggestion-list";
import { LoadingState } from "@/components/states";

export const metadata: Metadata = { title: "Gợi ý nhập" };

export default function ReplenishmentPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <SuggestionListPage />
    </Suspense>
  );
}
