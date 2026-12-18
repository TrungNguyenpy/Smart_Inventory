import type { Metadata } from "next";
import { StocktakeCreatePage } from "@/components/stocktakes/stocktake-create";

export const metadata: Metadata = { title: "Tạo đợt kiểm kê" };

export default function NewStocktakePage() {
  return <StocktakeCreatePage />;
}
