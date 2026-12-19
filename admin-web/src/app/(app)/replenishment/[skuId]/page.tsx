import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SuggestionDetail } from "@/components/replenishment/suggestion-detail";
import { LoadingState } from "@/components/states";

export const metadata: Metadata = { title: "Chi tiết gợi ý nhập" };

export default async function SuggestionPage({ params }: { params: Promise<{ skuId: string }> }) {
  const { skuId } = await params;
  if (!/^[1-9]\d{0,14}$/.test(skuId)) notFound();
  return (
    <Suspense fallback={<LoadingState />}>
      <SuggestionDetail skuId={Number(skuId)} />
    </Suspense>
  );
}
