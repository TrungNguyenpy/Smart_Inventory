"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { useState } from "react";
import { DataTable } from "@/components/data/data-table";
import { FilterBar, FilterCheckbox, FilterSelect } from "@/components/data/filter-bar";
import { useListParams } from "@/components/data/use-list-params";
import { Chip, Field, RefreshButton } from "@/components/inventory/parts";
import { useSession } from "@/components/session/session-provider";
import { EmptyState } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { asApiError } from "@/lib/api";
import { NO_AUTO_REFRESH } from "@/lib/alerts";
import {
  canChangeOrder,
  canManageOrders,
  isOrderStatus,
  ORDER_STATUS_LABELS,
  orderListKey,
  type ExpectedOrder,
} from "@/lib/expected-orders";
import { baseUnitLabel, formatDate, formatDateTime, formatQuantity } from "@/lib/format";
import { options, withQuery, type Sku } from "@/lib/inventory";
import type { Page } from "@/lib/page";
import { fetchExact, fetchGuarded } from "@/lib/raw-fetch";
import { INVENTORY_KEY } from "@/lib/inventory";
import { CloseOrderDialog, CreateOrderDialog, RescheduleOrderDialog } from "./order-dialogs";

const right = { align: "right" } as const;

type Dialog = { kind: "create" } | { kind: "reschedule"; order: ExpectedOrder } | { kind: "close"; order: ExpectedOrder };

function columns(canWrite: boolean, open: (dialog: Dialog) => void): ColumnDef<ExpectedOrder>[] {
  return [
    { id: "id", header: "Đơn", cell: ({ row }) => `#${row.original.id}` },
    {
      id: "sku",
      header: "SKU",
      cell: ({ row }) => (
        <span className="flex items-center gap-1">
          <span className="font-medium">{row.original.sku.code}</span> {row.original.sku.name}
          {!row.original.sku.active && <Badge>Ngừng dùng</Badge>}
        </span>
      ),
    },
    { id: "ordered", header: "Đã đặt", meta: right, cell: ({ row }) => formatQuantity(row.original.orderedQty) },
    { id: "received", header: "Đã nhận", meta: right, cell: ({ row }) => formatQuantity(row.original.receivedQty) },
    { id: "remaining", header: "Còn lại", meta: right, cell: ({ row }) => formatQuantity(row.original.remainingQty) },
    { id: "unit", header: "ĐVT", cell: ({ row }) => baseUnitLabel(row.original.sku.baseUnit) },
    { id: "date", header: "Ngày dự kiến", cell: ({ row }) => formatDate(row.original.expectedDate) },
    {
      id: "status",
      header: "Trạng thái",
      cell: ({ row }) => (
        <span className="flex items-center gap-1">
          <Badge tone={row.original.status === "OPEN" ? "info" : "neutral"}>{ORDER_STATUS_LABELS[row.original.status]}</Badge>
          {row.original.status === "OPEN" && row.original.overdue && <Badge tone="warning">Quá hạn</Badge>}
        </span>
      ),
    },
    { id: "createdBy", header: "Người tạo", cell: ({ row }) => row.original.createdBy.fullName },
    { id: "createdAt", header: "Tạo lúc", cell: ({ row }) => formatDateTime(row.original.createdAt) },
    ...(canWrite
      ? [
          {
            id: "actions",
            header: "Thao tác",
            cell: ({ row }) =>
              row.original.status === "OPEN" ? (
                <span className="flex gap-1">
                  <Button size="sm" aria-label={`Dời ngày đơn #${row.original.id}`} onClick={() => open({ kind: "reschedule", order: row.original })}>
                    Dời ngày
                  </Button>
                  <Button size="sm" aria-label={`Đóng đơn #${row.original.id}`} onClick={() => open({ kind: "close", order: row.original })}>
                    Đóng đơn
                  </Button>
                </span>
              ) : null,
          } satisfies ColumnDef<ExpectedOrder>,
        ]
      : []),
  ];
}

/**
 * Đơn đã đặt. Mọi vai trò xem được; chỉ OWNER và MANAGER tạo, dời ngày, đóng (docs/28 mục 6.4). Đơn OPEN xếp trước,
 * theo ngày dự kiến: thứ tự do Backend cố định.
 */
export function OrderList() {
  const { user } = useSession();
  const { values, page, active, setFilter, setPage, reset } = useListParams(["status", "overdue", "skuId"]);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const statusKnown = values.status === "" || isOrderStatus(values.status);
  const overdue = values.overdue === "true" ? "true" : "";
  const skuId = /^[1-9]\d{0,14}$/.test(values.skuId) ? Number(values.skuId) : null;
  const path = withQuery("/api/expected-orders", { status: values.status, overdue, skuId: skuId ?? undefined, page });
  const orders = useQuery({
    queryKey: orderListKey(path),
    queryFn: ({ signal }) => fetchExact<Page<ExpectedOrder>>(path, signal),
    placeholderData: keepPreviousData,
    enabled: statusKnown && (values.skuId === "" || skuId !== null),
    ...NO_AUTO_REFRESH,
  });
  const sku = useQuery({
    queryKey: [INVENTORY_KEY, "sku", skuId],
    queryFn: ({ signal }) => fetchGuarded<Sku>(`/api/skus/${skuId}`, signal),
    enabled: skuId !== null,
    ...NO_AUTO_REFRESH,
  });
  const canWrite = canManageOrders(user.role);
  const badSku = values.skuId !== "" && skuId === null;

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Đơn đã đặt</h1>
        <span className="flex items-center gap-2">
          {canWrite && (
            <Button variant="primary" onClick={() => setDialog({ kind: "create" })}>
              Ghi nhận đặt hàng
            </Button>
          )}
          <RefreshButton />
        </span>
      </div>
      <FilterBar active={active} onReset={reset}>
        <Field>
          <FilterSelect label="Trạng thái" value={values.status} options={options(ORDER_STATUS_LABELS)} onChange={(value) => setFilter("status", value)} />
        </Field>
        <FilterCheckbox label="Chỉ đơn quá hạn" checked={overdue === "true"} onChange={(checked) => setFilter("overdue", checked ? "true" : "")} />
        {values.skuId && skuId !== null && <Chip label="SKU" name={sku.data?.code ?? `#${values.skuId}`} onRemove={() => setFilter("skuId", "")} />}
      </FilterBar>
      <p role="note" className="text-[13px] text-muted">
        Đơn đang mở được tính vào lượng đang đặt của gợi ý nhập, kể cả khi quá ngày dự kiến. Nhận hàng theo đơn bằng cách chọn đơn ở dòng của phiếu Nhập kho; nhận đủ hay dư không tự đóng đơn.
      </p>
      {!statusKnown ? (
        <EmptyState title="Trạng thái không hợp lệ" description="Hãy chọn lại trạng thái trong bộ lọc." />
      ) : badSku ? (
        <EmptyState title="Mã SKU không hợp lệ" description="Bỏ lọc SKU hoặc mở lại từ trang gợi ý." />
      ) : (
        <DataTable
          label="Danh sách đơn đã đặt"
          columns={columns(canWrite, setDialog)}
          page={orders.data}
          getRowId={(row) => String(row.id)}
          loading={orders.isFetching}
          error={orders.error ? asApiError(orders.error) : null}
          onRetry={() => void orders.refetch()}
          onPageChange={setPage}
          emptyTitle={active ? "Không có đơn khớp bộ lọc" : "Chưa có đơn đã đặt"}
        />
      )}
      {dialog?.kind === "create" && <CreateOrderDialog onClose={() => setDialog(null)} onDone={() => setDialog(null)} />}
      {dialog?.kind === "reschedule" && canChangeOrder(dialog.order, user.role) && (
        <RescheduleOrderDialog order={dialog.order} onClose={() => setDialog(null)} onDone={() => setDialog(null)} />
      )}
      {dialog?.kind === "close" && canChangeOrder(dialog.order, user.role) && (
        <CloseOrderDialog order={dialog.order} onClose={() => setDialog(null)} onDone={() => setDialog(null)} />
      )}
    </div>
  );
}
