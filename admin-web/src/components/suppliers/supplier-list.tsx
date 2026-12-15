"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { useRouter } from "next/navigation";
import { CatalogRefreshButton } from "@/components/catalog/parts";
import { DataTable } from "@/components/data/data-table";
import { FilterBar, FilterSelect, SearchInput } from "@/components/data/filter-bar";
import { useListParams } from "@/components/data/use-list-params";
import { LinkButton } from "@/components/form/form-parts";
import { Field } from "@/components/inventory/parts";
import { useSession } from "@/components/session/session-provider";
import { Badge } from "@/components/ui/badge";
import { apiFetch, asApiError } from "@/lib/api";
import { SUPPLIER_LISTS_KEY, type Supplier } from "@/lib/catalog";
import { canManageCatalog } from "@/lib/form/roles";
import { withQuery } from "@/lib/inventory";
import type { Page } from "@/lib/page";

const ACTIVE_OPTIONS = [
  { value: "true", label: "Đang hoạt động" },
  { value: "false", label: "Ngừng hoạt động" },
];

const columns: ColumnDef<Supplier>[] = [
  { accessorKey: "name", header: "Tên", cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
  { id: "leadTimeDays", header: "Thời gian giao (ngày)", meta: { align: "right" }, cell: ({ row }) => row.original.leadTimeDays ?? "—" },
  { id: "active", header: "Trạng thái", cell: ({ row }) => (row.original.active ? <Badge tone="success">Đang hoạt động</Badge> : <Badge>Ngừng hoạt động</Badge>) },
];

/** Danh sách nhà cung cấp. Tên tham số trên URL trùng tên tham số API. */
export function SupplierList() {
  const router = useRouter();
  const { user } = useSession();
  const { values, page, active, setFilter, setPage, reset } = useListParams(["q", "active"]);
  const path = withQuery("/api/suppliers", { ...values, page });
  const suppliers = useQuery({
    queryKey: [...SUPPLIER_LISTS_KEY, path],
    queryFn: ({ signal }) => apiFetch<Page<Supplier>>(path, { signal }),
    placeholderData: keepPreviousData,
  });

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Nhà cung cấp</h1>
        <div className="flex items-center gap-2">
          <CatalogRefreshButton />
          {canManageCatalog(user.role) && <LinkButton href="/suppliers/new">Thêm nhà cung cấp</LinkButton>}
        </div>
      </div>
      <FilterBar active={active} onReset={reset}>
        <Field wide>
          <SearchInput label="Tìm theo tên" value={values.q} onChange={(value) => setFilter("q", value)} />
        </Field>
        <Field>
          <FilterSelect label="Trạng thái" value={values.active} options={ACTIVE_OPTIONS} onChange={(value) => setFilter("active", value)} />
        </Field>
      </FilterBar>
      <DataTable
        label="Nhà cung cấp"
        columns={columns}
        page={suppliers.data}
        getRowId={(row) => String(row.id)}
        loading={suppliers.isFetching}
        error={suppliers.error ? asApiError(suppliers.error) : null}
        onRetry={() => void suppliers.refetch()}
        onPageChange={setPage}
        onRowOpen={(row) => router.push(`/suppliers/${row.id}`)}
        emptyTitle={active ? "Không có nhà cung cấp khớp bộ lọc" : "Chưa có nhà cung cấp nào"}
      />
    </div>
  );
}
