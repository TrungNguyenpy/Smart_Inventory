"use client";

import { useQuery } from "@tanstack/react-query";
import { RequireRole } from "@/components/form/form-parts";
import { ErrorState, LoadingState } from "@/components/states";
import { asApiError } from "@/lib/api";
import { canManageCatalog } from "@/lib/form/roles";
import { fetchSkuExact, skuKey } from "@/lib/skus";
import { SkuForm } from "./sku-form";

const gate = { allow: canManageCatalog, backHref: "/skus", backLabel: "SKU" } as const;

export function SkuCreate() {
  return (
    <RequireRole {...gate}>
      <SkuForm />
    </RequireRole>
  );
}

/**
 * Form sửa khởi tạo từ chi tiết vừa đọc bằng văn bản JSON gốc (PUT thay toàn bộ nên không dựng từ dòng danh sách,
 * và số lớn phải kiểm trước khi cho sửa). Luôn đọc lại khi mở: phần so sánh trước khi gửi lấy mốc từ đây.
 */
export function SkuEdit({ skuId }: { skuId: number }) {
  return (
    <RequireRole {...gate}>
      <EditLoader skuId={skuId} />
    </RequireRole>
  );
}

function EditLoader({ skuId }: { skuId: number }) {
  const sku = useQuery({ queryKey: skuKey(skuId), queryFn: ({ signal }) => fetchSkuExact(skuId, signal), refetchOnMount: "always" });
  if (sku.error) return <ErrorState error={asApiError(sku.error)} onRetry={() => void sku.refetch()} />;
  if (!sku.data || !sku.isFetchedAfterMount) return <LoadingState />;
  return <SkuForm key={sku.data.sku.id} exact={sku.data} />;
}
