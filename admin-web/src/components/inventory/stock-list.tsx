"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { useRouter } from "next/navigation";
import { DataTable } from "@/components/data/data-table";
import { FilterBar, FilterCheckbox, FilterSelect, SearchInput } from "@/components/data/filter-bar";
import { useListParams } from "@/components/data/use-list-params";
import { Badge } from "@/components/ui/badge";
import { asApiError } from "@/lib/api";
import { baseUnitLabel, formatDate, formatQuantity } from "@/lib/format";
import { INVENTORY_KEY, withQuery, type Stock } from "@/lib/inventory";
import type { Page } from "@/lib/page";
import { fetchExact } from "@/lib/raw-fetch";
import { daysLeftText, Field } from "./parts";

const ACTIVE_OPTIONS = [
  { value: "true", label: "Đang dùng" },
  { value: "false", label: "Ngừng dùng" },
];

const quantity = (key: "quantity" | "availableQty" | "expiredQty" | "nearExpiryQty" | "minStock" | "lotCount", header: string): ColumnDef<Stock> => ({
  id: key,
  header,
  meta: { align: "right" },
  cell: ({ row }) => formatQuantity(row.original[key]),
});

const columns: ColumnDef<Stock>[] = [
  { accessorKey: "code", header: "Mã SKU", cell: ({ row }) => <span className="font-medium">{row.original.code}</span> },
  { accessorKey: "name", header: "Tên" },
  { id: "category", header: "Nhóm", cell: ({ row }) => row.original.category ?? "—" },
  { id: "unit", header: "ĐVT", cell: ({ row }) => baseUnitLabel(row.original.baseUnit) },
  quantity("quantity", "Tồn"),
  quantity("availableQty", "Khả dụng"),
  quantity("expiredQty", "Hết hạn"),
  quantity("nearExpiryQty", "Cận hạn"),
  quantity("minStock", "Tối thiểu"),
  quantity("lotCount", "Số lô"),
  {
    id: "nearest",
    header: "Hạn gần nhất",
    cell: ({ row }) => {
      const { nearestExpiryDate: date, nearestDaysLeft: days } = row.original;
      return date ? `${formatDate(date)} · ${daysLeftText(days)}` : "—";
    },
  },
  {
    id: "flags",
    header: "Ghi chú",
    cell: ({ row }) => (
      <span className="flex gap-1">
        {row.original.belowMin && <Badge tone="warning">Dưới tối thiểu</Badge>}
        {!row.original.active && <Badge>Ngừng dùng</Badge>}
      </span>
    ),
  },
];

/** Tồn theo SKU. Tên tham số trên URL trùng tên tham số API. */
export function StockList() {
  const router = useRouter();
  const { values, page, active, setFilter, setPage, reset } = useListParams(["q", "category", "active", "belowMin", "hasStock"]);
  const path = withQuery("/api/inventory/stock", { ...values, page });
  const stock = useQuery({
    queryKey: [INVENTORY_KEY, "stock", path],
    queryFn: ({ signal }) => fetchExact<Page<Stock>>(path, signal),
    placeholderData: keepPreviousData,
  });

  return (
    <div className="grid gap-3">
      <FilterBar active={active} onReset={reset}>
        <Field wide>
          <SearchInput label="Tìm mã hoặc tên" value={values.q} onChange={(value) => setFilter("q", value)} />
        </Field>
        <Field wide>
          <SearchInput label="Nhóm hàng (đúng tên)" shortcut={false} value={values.category} onChange={(value) => setFilter("category", value)} />
        </Field>
        <Field>
          <FilterSelect label="Trạng thái SKU" value={values.active} options={ACTIVE_OPTIONS} onChange={(value) => setFilter("active", value)} />
        </Field>
        <FilterCheckbox label="Chỉ dưới tối thiểu" checked={values.belowMin === "true"} onChange={(on) => setFilter("belowMin", on ? "true" : "")} />
        <FilterCheckbox label="Gồm SKU hết tồn" checked={values.hasStock === "false"} onChange={(on) => setFilter("hasStock", on ? "false" : "")} />
      </FilterBar>
      <DataTable
        label="Tồn kho theo SKU"
        columns={columns}
        page={stock.data}
        getRowId={(row) => String(row.skuId)}
        loading={stock.isFetching}
        error={stock.error ? asApiError(stock.error) : null}
        onRetry={() => void stock.refetch()}
        onPageChange={setPage}
        onRowOpen={(row) => router.push(`/inventory/${row.skuId}`)}
        emptyTitle={active ? "Không có SKU khớp bộ lọc" : "Chưa có SKU nào còn tồn"}
      />
    </div>
  );
}
