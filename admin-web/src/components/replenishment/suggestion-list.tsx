"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { useRouter } from "next/navigation";
import { DataTable } from "@/components/data/data-table";
import { FilterBar, FilterSelect, SearchInput } from "@/components/data/filter-bar";
import { useListParams } from "@/components/data/use-list-params";
import { useSupplierOptions } from "@/components/catalog/use-supplier-options";
import { RequireRole } from "@/components/form/form-parts";
import { Field, RefreshButton } from "@/components/inventory/parts";
import { EmptyState } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { asApiError } from "@/lib/api";
import { baseUnitLabel, EMPTY, formatQuantity } from "@/lib/format";
import { withQuery } from "@/lib/inventory";
import type { Page } from "@/lib/page";
import { fetchExact } from "@/lib/raw-fetch";
import { isNeedsOrder, NEEDS_ORDER_OPTIONS, suggestionListKey, type Suggestion } from "@/lib/replenishment";
import { NO_AUTO_REFRESH } from "@/lib/alerts";
import { WarningBadge } from "./parts";

const right = { align: "right" } as const;
const manage = (role: string) => role === "OWNER" || role === "MANAGER";

function columns(supplierName: (id: number | null) => string): ColumnDef<Suggestion>[] {
  return [
    {
      id: "order",
      header: "Cần đặt",
      cell: ({ row }) => (row.original.needsOrder ? <Badge tone="danger">Cần đặt</Badge> : <Badge>Chưa cần</Badge>),
    },
    { id: "code", header: "Mã SKU", cell: ({ row }) => <span className="font-medium">{row.original.sku.code}</span> },
    { id: "name", header: "Tên", cell: ({ row }) => row.original.sku.name },
    { id: "supplier", header: "Nhà cung cấp", cell: ({ row }) => supplierName(row.original.sku.supplierId) },
    { id: "usable", header: "Dùng được (U)", meta: right, cell: ({ row }) => formatQuantity(row.original.usableQty) },
    { id: "onOrder", header: "Đang đặt (O)", meta: right, cell: ({ row }) => formatQuantity(row.original.onOrderQty) },
    { id: "daily", header: "Tiêu thụ/ngày (d)", meta: right, cell: ({ row }) => formatQuantity(row.original.dailyUsage) },
    { id: "cover", header: "Ngày còn lại", meta: right, cell: ({ row }) => formatQuantity(row.original.daysOfCover) },
    { id: "rop", header: "Điểm đặt (ROP)", meta: right, cell: ({ row }) => formatQuantity(row.original.reorderPoint) },
    { id: "qty", header: "Đề xuất nhập (Q)", meta: right, cell: ({ row }) => <span className="font-medium">{formatQuantity(row.original.suggestedQty)}</span> },
    { id: "unit", header: "ĐVT", cell: ({ row }) => baseUnitLabel(row.original.sku.baseUnit) },
    {
      id: "warnings",
      header: "Cảnh báo",
      cell: ({ row }) =>
        row.original.warnings.length === 0 ? (
          EMPTY
        ) : (
          <span className="flex gap-1">
            {row.original.warnings.map((code) => (
              <WarningBadge key={code} code={code} />
            ))}
          </span>
        ),
    },
  ];
}

/** Danh sách gợi ý nhập: cần đặt trước, rồi ít ngày còn lại (thứ tự do Backend cố định). Chỉ đọc. */
export function SuggestionList() {
  const router = useRouter();
  const suppliers = useSupplierOptions();
  const { values, page, active, setFilter, setPage, reset } = useListParams(["needsOrder", "supplierId", "category", "q"]);
  const known = isNeedsOrder(values.needsOrder);
  const path = withQuery("/api/replenishment/suggestions", { ...values, page });
  const suggestions = useQuery({
    queryKey: suggestionListKey(path),
    queryFn: ({ signal }) => fetchExact<Page<Suggestion>>(path, signal),
    placeholderData: keepPreviousData,
    enabled: known,
    ...NO_AUTO_REFRESH,
  });
  const supplierName = (id: number | null) => (id === null ? EMPTY : (suppliers.nameOf(id) ?? `#${id}`));
  const supplierOptions = suppliers.items.map((item) => ({ value: String(item.id), label: item.active ? item.name : `${item.name} (ngừng)` }));

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Gợi ý nhập</h1>
        <RefreshButton />
      </div>
      <FilterBar active={active} onReset={reset}>
        <Field>
          <FilterSelect label="Cần đặt" value={values.needsOrder} options={[...NEEDS_ORDER_OPTIONS]} onChange={(value) => setFilter("needsOrder", value)} />
        </Field>
        <Field>
          <FilterSelect label="Nhà cung cấp" value={values.supplierId} options={supplierOptions} onChange={(value) => setFilter("supplierId", value)} />
        </Field>
        <Field wide>
          <SearchInput label="Nhóm hàng (đúng tên)" shortcut={false} value={values.category} onChange={(value) => setFilter("category", value)} />
        </Field>
        <Field wide>
          <SearchInput label="Tìm theo mã hoặc tên SKU" value={values.q} onChange={(value) => setFilter("q", value)} />
        </Field>
      </FilterBar>
      <p role="note" className="text-[13px] text-muted">
        Chỉ gồm SKU đang hoạt động. Gợi ý chỉ đúng khi phiếu xuất được ghi đều; mọi số do máy chủ tính theo công thức ở trang chi tiết. Mở một dòng để xem diễn giải.
      </p>
      {!known ? (
        <EmptyState title="Giá trị lọc không hợp lệ" description="Hãy chọn lại bộ lọc “Cần đặt”." />
      ) : (
        <DataTable
          label="Gợi ý nhập"
          columns={columns(supplierName)}
          page={suggestions.data}
          getRowId={(row) => String(row.sku.id)}
          loading={suggestions.isFetching}
          error={suggestions.error ? asApiError(suggestions.error) : null}
          onRetry={() => void suggestions.refetch()}
          onPageChange={setPage}
          onRowOpen={(row) => router.push(`/replenishment/${row.sku.id}`)}
          emptyTitle={active ? "Không có gợi ý khớp bộ lọc" : "Chưa có SKU hoạt động"}
        />
      )}
    </div>
  );
}

/** Chỉ OWNER và MANAGER (docs/28 mục 6.3). STAFF thấy "Không có quyền truy cập" và không gửi request nào. */
export function SuggestionListPage() {
  return (
    <RequireRole allow={manage} backHref="/" backLabel="Tổng quan">
      <SuggestionList />
    </RequireRole>
  );
}
