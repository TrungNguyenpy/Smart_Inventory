"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { fetchSupplierOptions, SUPPLIER_OPTIONS_KEY, type Supplier } from "@/lib/catalog";

/**
 * Bảng tra nhà cung cấp cho SKU (tối đa 20 trang, Q14). Chưa tải xong hoặc lỗi thì `nameOf` trả `null`:
 * giao diện hiện `#id`, không bao giờ đoán tên.
 */
export function useSupplierOptions() {
  const query = useQuery({ queryKey: SUPPLIER_OPTIONS_KEY, queryFn: ({ signal }) => fetchSupplierOptions(signal) });
  const byId = useMemo(() => new Map<number, Supplier>((query.data?.items ?? []).map((item) => [item.id, item])), [query.data]);
  return {
    items: query.data?.items ?? [],
    byId,
    loading: query.isPending,
    failed: query.isError,
    /** Đã đọc hết; `false` khi lỗi, đang tải hoặc vượt 20 trang. */
    complete: query.data?.complete ?? false,
    ready: query.data !== undefined,
    nameOf: (id: number | null): string | null => (id === null ? null : (byId.get(id)?.name ?? null)),
    refetch: query.refetch,
  };
}

export type SupplierOptionsState = ReturnType<typeof useSupplierOptions>;
