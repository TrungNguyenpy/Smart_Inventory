"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { DataTable } from "@/components/data/data-table";
import { DateFilter, FilterBar, FilterSelect } from "@/components/data/filter-bar";
import { useListParams } from "@/components/data/use-list-params";
import { asApiError } from "@/lib/api";
import { quantitySign } from "@/lib/exact-decode";
import { baseUnitLabel, formatDateTime, formatQuantity, type BaseUnit } from "@/lib/format";
import { DOC_TYPE_LABELS, INVENTORY_KEY, options, withQuery, type Movement } from "@/lib/inventory";
import type { Page } from "@/lib/page";
import { fetchExact } from "@/lib/raw-fetch";
import { DateRangeHint, Field } from "./parts";

function movementColumns(unit: BaseUnit): ColumnDef<Movement>[] {
  return [
    { id: "occurredAt", header: "Thời điểm", cell: ({ row }) => formatDateTime(row.original.occurredAt) },
    { id: "docType", header: "Loại", cell: ({ row }) => DOC_TYPE_LABELS[row.original.docType] ?? row.original.docType },
    {
      id: "document",
      header: "Chứng từ",
      cell: ({ row }) => (
        <Link href={`/documents/${row.original.documentId}`} className="text-accent underline-offset-4 hover:underline">
          #{row.original.documentId}
        </Link>
      ),
    },
    { accessorKey: "lotCode", header: "Mã lô" },
    {
      id: "qtyDelta",
      header: "Biến động",
      meta: { align: "right" },
      cell: ({ row }) => (
        <span className={quantitySign(row.original.qtyDelta) < 0 ? "text-danger" : "text-success"}>
          {quantitySign(row.original.qtyDelta) > 0 ? "+" : ""}
          {formatQuantity(row.original.qtyDelta)}
        </span>
      ),
    },
    { id: "unit", header: "ĐVT", cell: () => baseUnitLabel(unit) },
    { id: "createdBy", header: "Người tạo", cell: ({ row }) => row.original.createdBy.fullName },
    { id: "createdAt", header: "Ghi sổ lúc", cell: ({ row }) => formatDateTime(row.original.createdAt) },
  ];
}

/** Sổ cái của một SKU (không có trang sổ cái toàn kho). Chỉ đọc. */
export function MovementList({ skuId, baseUnit }: { skuId: number; baseUnit: BaseUnit }) {
  const { values, page, active, setFilter, setPage, reset } = useListParams(["type", "from", "to"]);
  const path = withQuery("/api/inventory/movements", { skuId, ...values, page });
  const movements = useQuery({
    queryKey: [INVENTORY_KEY, "movements", path],
    queryFn: ({ signal }) => fetchExact<Page<Movement>>(path, signal),
    placeholderData: keepPreviousData,
  });

  return (
    <div className="grid gap-3">
      <FilterBar active={active} onReset={reset}>
        <Field>
          <FilterSelect label="Loại phiếu" value={values.type} options={options(DOC_TYPE_LABELS)} onChange={(value) => setFilter("type", value)} />
        </Field>
        <DateFilter label="Từ ngày" value={values.from} onChange={(value) => setFilter("from", value)} />
        <DateFilter label="Đến ngày" value={values.to} onChange={(value) => setFilter("to", value)} />
      </FilterBar>
      <DateRangeHint from={values.from} to={values.to} />
      <DataTable
        label="Sổ cái biến động"
        columns={movementColumns(baseUnit)}
        page={movements.data}
        getRowId={(row) => String(row.id)}
        loading={movements.isFetching}
        error={movements.error ? asApiError(movements.error) : null}
        onRetry={() => void movements.refetch()}
        onPageChange={setPage}
        emptyTitle={active ? "Không có biến động khớp bộ lọc" : "SKU này chưa có biến động"}
      />
    </div>
  );
}
