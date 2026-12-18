import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/states";
import { StocktakeList } from "@/components/stocktakes/stocktake-list";

export const metadata: Metadata = { title: "Kiểm kê" };

export default function StocktakesPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <StocktakeList />
    </Suspense>
  );
}
