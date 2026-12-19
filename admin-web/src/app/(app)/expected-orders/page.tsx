import type { Metadata } from "next";
import { Suspense } from "react";
import { OrderList } from "@/components/expected-orders/order-list";
import { LoadingState } from "@/components/states";

export const metadata: Metadata = { title: "Đơn đã đặt" };

export default function ExpectedOrdersPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <OrderList />
    </Suspense>
  );
}
