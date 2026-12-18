"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { useRouter } from "next/navigation";
import { CatalogRefreshButton } from "@/components/catalog/parts";
import { useSupplierOptions } from "@/components/catalog/use-supplier-options";
import { DataTable } from "@/components/data/data-table";
import { FilterBar, FilterSelect, SearchInput } from "@/components/data/filter-bar";
import { useListParams } from "@/components/data/use-list-params";
import { LinkButton } from "@/components/form/form-parts";
import { Field } from "@/components/inventory/parts";
import { useSession } from "@/components/session/session-provider";
import { Badge } from "@/components/ui/badge";
import { apiFetch, asApiError } from "@/lib/api";
import { canManageCatalog } from "@/lib/form/roles";
import { baseUnitLabel } from "@/lib/format";
import { withQuery } from "@/lib/inventory";
import type { Page } from "@/lib/page";
import { listQuantity, SKU_LISTS_KEY, type SkuListItem } from "@/lib/skus";

const ACTIVE_OPTIONS = [
  { value: "true", label: "Đang dùng" },
  { value: "false", label: "Ngừng dùng" },
];

/** Chưa có tên (đang tải, lỗi, vượt giới hạn trang) thì hiện `#mã`, không đoán tên. */
export function SupplierName({ id }: { id: number | null }) {
  const suppliers = useSupplierOptions();
  if (id === null) return <>—</>;
  return <>{suppliers.nameOf(id) ?? `#${id}`}</>;
}

const columns: ColumnDef<SkuListItem>[] = [
  { accessorKey: "code", header: "Mã", cell: ({ row }) => <span className="font-medium tabular-nums">{row.original.code}</span> },
  { accessorKey: "name", header: "Tên" },
  { id: "category", header: "Nhóm", cell: ({ row }) => row.original.category ?? "—" },
  { id: "baseUnit", header: "ĐVT", cell: ({ row }) => baseUnitLabel(row.original.baseUnit) },
  { id: "trackExpiry", header: "Theo dõi hạn", cell: ({ row }) => (row.original.trackExpiry ? "Có" : "Không") },
  { id: "minStock", header: "Tồn tối thiểu", meta: { align: "right" }, cell: ({ row }) => listQuantity(row.original.minStock, row.original.baseUnit) },
  { id: "supplier", header: "Nhà cung cấp", cell: ({ row }) => <SupplierName id={row.original.supplierId} /> },
  { id: "active", header: "Trạng thái", cell: ({ row }) => (row.original.active ? <Badge tone="success">Đang dùng</Badge> : <Badge>Ngừng dùng</Badge>) },
];

/** Danh sách SKU. Tên tham số trên URL trùng tên tham số API. */
export function SkuList() {
  const router = useRouter();
  const { user } = useSession();
  const suppliers = useSupplierOptions();
  const { values, page, active, setFilter, setPage, reset } = useListParams(["q", "category", "supplierId", "active"]);
  const path = withQuery("/api/skus", { ...values, page });
  const skus = useQuery({
    queryKey: [...SKU_LISTS_KEY, "list", path],
    queryFn: ({ signal }) => apiFetch<Page<SkuListItem>>(path, { signal }),
    placeholderData: keepPreviousData,
  });

  const wantedSupplier = /^[1-9]\d{0,14}$/.test(values.supplierId) ? Number(values.supplierId) : null;
  const supplierOptions = [
    ...suppliers.items.map((item) => ({ value: String(item.id), label: item.active ? item.name : `${item.name} (ngừng hoạt động)` })),
    ...(wantedSupplier !== null && !suppliers.byId.has(wantedSupplier) ? [{ value: String(wantedSupplier), label: `Nhà cung cấp #${wantedSupplier}` }] : []),
  ];

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">SKU</h1>
        <div className="flex items-center gap-2">
          <CatalogRefreshButton />
          {canManageCatalog(user.role) && <LinkButton href="/skus/new">Thêm SKU</LinkButton>}
        </div>
      </div>
      <FilterBar active={active} onReset={reset}>
        <Field wide>
          <SearchInput label="Tìm theo mã hoặc tên" value={values.q} onChange={(value) => setFilter("q", value)} />
        </Field>
        <Field>
          <SearchInput label="Nhóm hàng" value={values.category} onChange={(value) => setFilter("category", value)} shortcut={false} />
        </Field>
        <Field>
          <FilterSelect label="Nhà cung cấp" value={values.supplierId} options={supplierOptions} onChange={(value) => setFilter("supplierId", value)} />
        </Field>
        <Field>
          <FilterSelect label="Trạng thái" value={values.active} options={ACTIVE_OPTIONS} onChange={(value) => setFilter("active", value)} />
        </Field>
      </FilterBar>
      {suppliers.ready && !suppliers.complete && <p className="text-[13px] text-muted">Danh sách nhà cung cấp chưa đầy đủ: một số tên có thể hiện dạng #mã.</p>}
      <DataTable
        label="SKU"
        columns={columns}
        page={skus.data}
        getRowId={(row) => String(row.id)}
        loading={skus.isFetching}
        error={skus.error ? asApiError(skus.error) : null}
        onRetry={() => void skus.refetch()}
        onPageChange={setPage}
        onRowOpen={(row) => router.push(`/skus/${row.id}`)}
        emptyTitle={active ? "Không có SKU khớp bộ lọc" : "Chưa có SKU nào"}
      />
    </div>
  );
}
