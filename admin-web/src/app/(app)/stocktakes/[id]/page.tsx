import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LoadingState } from "@/components/states";
import { StocktakeEntry } from "@/components/stocktakes/stocktake-entry";

export const metadata: Metadata = { title: "Đếm kiểm kê" };

export default async function StocktakeCountPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // ID chỉ gồm chữ số, tối đa 15 chữ số (cùng quy tắc `canOpenDocument`): chuỗi khác không gọi Backend.
  if (!/^[1-9]\d{0,14}$/.test(id)) notFound();
  return (
    <Suspense fallback={<LoadingState />}>
      <StocktakeEntry key={id} id={Number(id)} />
    </Suspense>
  );
}
