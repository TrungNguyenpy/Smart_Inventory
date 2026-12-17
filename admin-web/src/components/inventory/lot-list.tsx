"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { useRouter } from "next/navigation";
import { DataTable } from "@/components/data/data-table";
import { DateFilter, FilterBar, FilterCheckbox, FilterSelect } from "@/components/data/filter-bar";
import { useListParams } from "@/components/data/use-list-params";
import { useSession } from "@/components/session/session-provider";
import { Badge } from "@/components/ui/badge";
import { asApiError } from "@/lib/api";
import type { Role } from "@/lib/auth";
import { baseUnitLabel, formatDate, formatQuantity } from "@/lib/format";
import { EXPIRY_STATUS_LABELS, INVENTORY_KEY, options, withQuery, type Lot } from "@/lib/inventory";
import type { Page } from "@/lib/page";
import { fetchExact } from "@/lib/raw-fetch";
import { DateRangeHint, daysLeftText, ExpiryBadge, Field } from "./parts";

export function lotColumns(role: Role, withSku: boolean): ColumnDef<Lot>[] {
  const sku: ColumnDef<Lot>[] = [
    { accessorKey: "skuCode", header: "Mã SKU", cell: ({ row }) => <span className="font-medium">{row.original.skuCode}</span> },
    {
      id: "skuName",
      header: "Tên",
      cell: ({ row }) => (
        <span className="flex items-center gap-1">
          {row.original.skuName}
          {!row.original.active && <Badge>Ngừng dùng</Badge>}
        </span>
      ),
    },
  ];
  const cost: ColumnDef<Lot> = {
    id: "unitCost",
    header: "Giá nhập / ĐVT",
    meta: { align: "right" },
    cell: ({ row }) => formatQuantity(row.original.unitCost),
  };
  return [
    ...(withSku ? sku : []),
    { accessorKey: "lotCode", header: "Mã lô" },
    { id: "expiry", header: "Hạn dùng", cell: ({ row }) => formatDate(row.original.expiryDate) },
    { id: "daysLeft", header: "Còn lại", cell: ({ row }) => daysLeftText(row.original.daysLeft) },
    { id: "status", header: "Trạng thái", cell: ({ row }) => <ExpiryBadge status={row.original.expiryStatus} /> },
    { id: "quantity", header: "Số lượng", meta: { align: "right" }, cell: ({ row }) => formatQuantity(row.original.quantity) },
    { id: "unit", header: "ĐVT", cell: ({ row }) => baseUnitLabel(row.original.baseUnit) },
    // STAFF không xem giá nhập (BA mục 2). Backend đã trả null; ở đây bỏ luôn cột.
    ...(role === "STAFF" ? [] : [cost]),
  ];
}

/** Có `skuId`: lô của một SKU. Không có: lô toàn kho. Thứ tự FEFO do Backend sắp. */
export function LotList({ skuId }: { skuId?: number }) {
  const router = useRouter();
  const { user } = useSession();
  const { values, page, active, setFilter, setPage, reset } = useListParams(["status", "hasStock", "from", "to"]);
  const path = withQuery("/api/inventory/lots", { skuId, ...values, page });
  const lots = useQuery({
    queryKey: [INVENTORY_KEY, "lots", path],
    queryFn: ({ signal }) => fetchExact<Page<Lot>>(path, signal),
    placeholderData: keepPreviousData,
  });
  const global = skuId === undefined;

  return (
    <div className="grid gap-3">
      <FilterBar active={active} onReset={reset}>
        <Field>
          <FilterSelect label="Hạn dùng" value={values.status} options={options(EXPIRY_STATUS_LABELS)} onChange={(value) => setFilter("status", value)} />
        </Field>
        <DateFilter label="Hạn từ" value={values.from} onChange={(value) => setFilter("from", value)} />
        <DateFilter label="đến" value={values.to} onChange={(value) => setFilter("to", value)} />
        <FilterCheckbox label="Gồm lô đã hết hàng" checked={values.hasStock === "false"} onChange={(on) => setFilter("hasStock", on ? "false" : "")} />
      </FilterBar>
      <DateRangeHint from={values.from} to={values.to} />
      <p className="text-[13px] text-muted">Sắp theo hạn dùng gần nhất trước (FEFO). Lô đã hết hạn không được xuất.</p>
      <DataTable
        label={global ? "Lô toàn kho" : "Lô của SKU"}
        columns={lotColumns(user.role, global)}
        page={lots.data}
        getRowId={(row) => String(row.lotId)}
        loading={lots.isFetching}
        error={lots.error ? asApiError(lots.error) : null}
        onRetry={() => void lots.refetch()}
        onPageChange={setPage}
        onRowOpen={global ? (row) => router.push(`/inventory/${row.skuId}`) : undefined}
        emptyTitle={active ? "Không có lô khớp bộ lọc" : "Không có lô nào còn hàng"}
      />
    </div>
  );
}
