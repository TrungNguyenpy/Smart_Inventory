"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { useRouter } from "next/navigation";
import { DataTable } from "@/components/data/data-table";
import { FilterBar, FilterSelect, SearchInput } from "@/components/data/filter-bar";
import { useListParams } from "@/components/data/use-list-params";
import { Chip, daysLeftText, Field, RefreshButton } from "@/components/inventory/parts";
import { useSession } from "@/components/session/session-provider";
import { EmptyState } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { asApiError } from "@/lib/api";
import {
  ALERT_DESCRIPTIONS,
  ALERT_LABELS,
  ALERT_TONES,
  NO_AUTO_REFRESH,
  alertTypesFor,
  canSeeAlertType,
  isAlertType,
  type Alert,
} from "@/lib/alerts";
import { baseUnitLabel, EMPTY, formatDate, formatQuantity } from "@/lib/format";
import { INVENTORY_KEY, withQuery, type Sku } from "@/lib/inventory";
import type { Page } from "@/lib/page";
import { fetchExact, fetchGuarded } from "@/lib/raw-fetch";

const right = { align: "right" } as const;

const columns: ColumnDef<Alert>[] = [
  { id: "type", header: "Loại", cell: ({ row }) => <Badge tone={ALERT_TONES[row.original.type]}>{ALERT_LABELS[row.original.type]}</Badge> },
  { id: "code", header: "Mã SKU", cell: ({ row }) => <span className="font-medium">{row.original.sku.code}</span> },
  {
    id: "name",
    header: "Tên",
    cell: ({ row }) => (
      <span className="flex items-center gap-1">
        {row.original.sku.name}
        {!row.original.sku.active && <Badge>Ngừng dùng</Badge>}
      </span>
    ),
  },
  { id: "lot", header: "Lô", cell: ({ row }) => row.original.lot?.code ?? EMPTY },
  { id: "expiry", header: "Hạn dùng", cell: ({ row }) => formatDate(row.original.expiryDate) },
  { id: "daysLeft", header: "Còn lại", cell: ({ row }) => daysLeftText(row.original.daysLeft) },
  { id: "lotQty", header: "SL của lô", meta: right, cell: ({ row }) => formatQuantity(row.original.qty) },
  { id: "available", header: "Khả dụng (SKU)", meta: right, cell: ({ row }) => formatQuantity(row.original.availableQty) },
  { id: "min", header: "Tối thiểu", meta: right, cell: ({ row }) => formatQuantity(row.original.minStock) },
  {
    id: "risk",
    header: "SL có nguy cơ hết hạn",
    meta: right,
    cell: ({ row }) => formatQuantity(row.original.type === "EXPIRY_RISK" ? row.original.wasteRiskQty : null),
  },
  { id: "unit", header: "ĐVT", cell: ({ row }) => baseUnitLabel(row.original.sku.baseUnit) },
];

/** Danh sách cảnh báo (chỉ đọc). Thứ tự theo loại rồi theo hạn do Backend cố định. */
export function AlertList() {
  const router = useRouter();
  const { user } = useSession();
  const { values, page, active, setFilter, setPage, reset } = useListParams(["type", "category", "skuId"]);
  const typeKnown = values.type === "" || isAlertType(values.type);
  // STAFF mở thẳng `?type=REORDER`: không gọi API, báo rõ thay vì hiện danh sách rỗng.
  const forbidden = isAlertType(values.type) && !canSeeAlertType(user.role, values.type);
  const enabled = typeKnown && !forbidden;
  const path = withQuery("/api/alerts", { ...values, page });
  const alerts = useQuery({
    queryKey: [INVENTORY_KEY, "alerts", "list", path],
    queryFn: ({ signal }) => fetchExact<Page<Alert>>(path, signal),
    placeholderData: keepPreviousData,
    enabled,
    ...NO_AUTO_REFRESH,
  });
  const skuId = /^[1-9]\d{0,14}$/.test(values.skuId) ? Number(values.skuId) : null;
  const sku = useQuery({
    queryKey: [INVENTORY_KEY, "sku", skuId],
    queryFn: ({ signal }) => fetchGuarded<Sku>(`/api/skus/${skuId}`, signal),
    enabled: skuId !== null,
    ...NO_AUTO_REFRESH,
  });
  const typeOptions = alertTypesFor(user.role).map((value) => ({ value, label: ALERT_LABELS[value] }));

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Cảnh báo</h1>
        <RefreshButton />
      </div>
      <FilterBar active={active} onReset={reset}>
        <Field>
          <FilterSelect label="Loại" value={values.type} options={typeOptions} onChange={(value) => setFilter("type", value)} />
        </Field>
        <Field wide>
          <SearchInput label="Nhóm hàng (đúng tên)" shortcut={false} value={values.category} onChange={(value) => setFilter("category", value)} />
        </Field>
        {values.skuId && <Chip label="SKU" name={sku.data?.code ?? `#${values.skuId}`} onRemove={() => setFilter("skuId", "")} />}
      </FilterBar>
      {isAlertType(values.type) && !forbidden && <p className="text-[13px] text-muted">{ALERT_DESCRIPTIONS[values.type]}</p>}
      {forbidden ? (
        <EmptyState title="Loại cảnh báo này chỉ dành cho Chủ kho và Quản lý" description="Bạn không có quyền xem loại này." />
      ) : !typeKnown ? (
        <EmptyState title="Loại cảnh báo không hợp lệ" description="Hãy chọn lại loại trong bộ lọc." />
      ) : (
        <DataTable
          label="Cảnh báo"
          columns={columns}
          page={alerts.data}
          getRowId={(row) => `${row.type}-${row.sku.id}-${row.lot?.id ?? 0}`}
          loading={alerts.isFetching}
          error={alerts.error ? asApiError(alerts.error) : null}
          onRetry={() => void alerts.refetch()}
          onPageChange={setPage}
          onRowOpen={(row) => router.push(row.type === "REORDER" ? `/replenishment/${row.sku.id}` : `/inventory/${row.sku.id}`)}
          emptyTitle={active ? "Không có cảnh báo khớp bộ lọc" : "Không có cảnh báo nào"}
        />
      )}
    </div>
  );
}
