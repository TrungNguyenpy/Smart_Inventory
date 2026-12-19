import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LoadingState } from "@/components/states";
import { ReviewScreen } from "@/components/stocktakes/review-screen";

export const metadata: Metadata = { title: "Duyệt kiểm kê" };

export default async function StocktakeReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[1-9]\d{0,14}$/.test(id)) notFound();
  return (
    <Suspense fallback={<LoadingState />}>
      <ReviewScreen key={id} id={Number(id)} />
    </Suspense>
  );
}
