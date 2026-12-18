import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/states";
import { ReversalListPage } from "@/components/reversals/reversal-list";

export const metadata: Metadata = { title: "Đảo phiếu" };

export default function ReversalsPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <ReversalListPage />
    </Suspense>
  );
}
