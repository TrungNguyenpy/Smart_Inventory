"use client";

import { useQuery } from "@tanstack/react-query";
import { RequireRole } from "@/components/form/form-parts";
import { ErrorState, LoadingState } from "@/components/states";
import { apiFetch, asApiError } from "@/lib/api";
import { supplierKey, type Supplier } from "@/lib/catalog";
import { canManageCatalog } from "@/lib/form/roles";
import { SupplierForm } from "./supplier-form";

const gate = { allow: canManageCatalog, backHref: "/suppliers", backLabel: "Nhà cung cấp" } as const;

export function SupplierCreate() {
  return (
    <RequireRole {...gate}>
      <SupplierForm />
    </RequireRole>
  );
}

/**
 * Form sửa khởi tạo từ chi tiết vừa đọc (PUT thay toàn bộ nên không dựng từ dòng danh sách).
 * Luôn đọc lại khi mở, không dùng cache cũ: phần so sánh trước khi gửi lấy mốc từ đây.
 */
export function SupplierEdit({ supplierId }: { supplierId: number }) {
  return (
    <RequireRole {...gate}>
      <EditLoader supplierId={supplierId} />
    </RequireRole>
  );
}

function EditLoader({ supplierId }: { supplierId: number }) {
  const supplier = useQuery({
    queryKey: supplierKey(supplierId),
    queryFn: ({ signal }) => apiFetch<Supplier>(`/api/suppliers/${supplierId}`, { signal }),
    refetchOnMount: "always",
  });
  if (supplier.error) return <ErrorState error={asApiError(supplier.error)} onRetry={() => void supplier.refetch()} />;
  if (!supplier.data || !supplier.isFetchedAfterMount) return <LoadingState />;
  return <SupplierForm key={supplier.data.id} supplier={supplier.data} />;
}
