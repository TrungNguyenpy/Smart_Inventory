"use client";

import { useQueries } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { DataTable } from "@/components/data/data-table";
import { useListParams } from "@/components/data/use-list-params";
import { useSession } from "@/components/session/session-provider";
import type { Role } from "@/lib/auth";
import { quantitySign } from "@/lib/exact-decode";
import { lineFactorText, type DocumentLine, type DocumentMovement } from "@/lib/documents";
import { baseUnitLabel, EMPTY, formatDate, formatDateTime, formatQuantity, formatWithUnit, type BaseUnit } from "@/lib/format";
import { INVENTORY_KEY, type Sku } from "@/lib/inventory";
import { fetchGuarded } from "@/lib/raw-fetch";

const link = "text-accent underline-offset-4 hover:underline";
export const MOVEMENTS_PER_PAGE = 20;
const noop = () => {};

function lineColumns(role: Role, lines: DocumentLine[]): ColumnDef<DocumentLine>[] {
  const optional: ColumnDef<DocumentLine>[] = [];
  // STAFF không xem giá nhập: Backend đã trả null, ở đây bỏ luôn cột.
  if (role !== "STAFF") {
    optional.push({ id: "unitCost", header: "Giá nhập / ĐVT gốc", meta: { align: "right" }, cell: ({ row }) => formatQuantity(row.original.unitCost) });
  }
  if (lines.some((line) => line.fefoOverrideReason)) {
    optional.push({ id: "fefo", header: "Lý do chọn khác FEFO", cell: ({ row }) => row.original.fefoOverrideReason ?? EMPTY });
  }
  if (lines.some((line) => line.expectedOrderId !== null)) {
    optional.push({
      id: "order",
      header: "Đơn đã đặt",
      cell: ({ row }) => (row.original.expectedOrderId === null ? EMPTY : `#${row.original.expectedOrderId}`),
    });
  }
  return [
    {
      id: "sku",
      header: "Mã SKU",
      cell: ({ row }) => (
        <Link href={`/inventory/${row.original.skuId}`} className={link}>
          {row.original.skuCode}
        </Link>
      ),
    },
    { accessorKey: "skuName", header: "Tên" },
    {
      id: "lot",
      header: "Mã lô",
      cell: ({ row }) => (
        <Link href={`/documents?skuId=${row.original.skuId}&lotId=${row.original.lotId}`} title="Chứng từ của lô này" className={link}>
          {row.original.lotCode}
        </Link>
      ),
    },
    { id: "expiry", header: "Hạn dùng", cell: ({ row }) => formatDate(row.original.expiryDate) },
    { id: "entered", header: "Số lượng", meta: { align: "right" }, cell: ({ row }) => formatWithUnit(row.original.enteredQty, row.original.unitCode) },
    { id: "factor", header: "Hệ số", meta: { align: "right" }, cell: ({ row }) => formatQuantity(lineFactorText(row.original)) },
    { id: "base", header: "Quy đổi", meta: { align: "right" }, cell: ({ row }) => formatWithUnit(row.original.baseQty, row.original.baseUnit) },
    ...optional,
  ];
}

/** Toàn bộ dòng hàng của một phiếu (API trả cùng phiếu, không phân trang). */
export function LineTable({ label, lines }: { label: string; lines: DocumentLine[] }) {
  const { user } = useSession();
  return (
    <DataTable
      label={label}
      columns={lineColumns(user.role, lines)}
      page={{ items: lines, page: 0, size: lines.length, totalItems: lines.length, totalPages: 0 }}
      getRowId={(row) => String(row.id)}
      loading={false}
      error={null}
      onRetry={noop}
      onPageChange={noop}
      emptyTitle="Không có dòng hàng"
    />
  );
}

type SkuName = { code: string; baseUnit: BaseUnit };

/**
 * Biến động thực tế đã ghi vào sổ cái. API trả đủ danh sách nên phân trang tại trình duyệt;
 * mã SKU chỉ tải cho các dòng đang xem và chưa có sẵn trong dòng hàng.
 */
export function MovementTable({ movements, lines, emptyTitle }: { movements: DocumentMovement[]; lines: DocumentLine[]; emptyTitle: string }) {
  const { page, setPage } = useListParams([]);
  const shown = movements.slice(page * MOVEMENTS_PER_PAGE, (page + 1) * MOVEMENTS_PER_PAGE);
  const known = new Map<number, SkuName>(lines.map((line) => [line.skuId, { code: line.skuCode, baseUnit: line.baseUnit }]));
  const missing = [...new Set(shown.map((item) => item.skuId))].filter((id) => !known.has(id));
  const fetched = useQueries({
    queries: missing.map((id) => ({
      queryKey: [INVENTORY_KEY, "sku", id],
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchGuarded<Sku>(`/api/skus/${id}`, signal),
    })),
  });
  for (const result of fetched) if (result.data) known.set(result.data.id, result.data);

  const columns: ColumnDef<DocumentMovement>[] = [
    {
      id: "sku",
      header: "Mã SKU",
      cell: ({ row }) => (
        <Link href={`/inventory/${row.original.skuId}?view=ledger`} title="Sổ cái của SKU này" className={link}>
          {known.get(row.original.skuId)?.code ?? `SKU #${row.original.skuId}`}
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
    {
      id: "unit",
      header: "ĐVT",
      cell: ({ row }) => {
        const unit = known.get(row.original.skuId)?.baseUnit;
        return unit ? baseUnitLabel(unit) : EMPTY;
      },
    },
    { id: "occurredAt", header: "Thời điểm", cell: ({ row }) => formatDateTime(row.original.occurredAt) },
    { id: "createdAt", header: "Ghi sổ lúc", cell: ({ row }) => formatDateTime(row.original.createdAt) },
  ];

  return (
    <DataTable
      label="Biến động tồn kho"
      columns={columns}
      page={{
        items: shown,
        page,
        size: MOVEMENTS_PER_PAGE,
        totalItems: movements.length,
        totalPages: Math.ceil(movements.length / MOVEMENTS_PER_PAGE),
      }}
      getRowId={(row) => String(row.id)}
      loading={false}
      error={null}
      onRetry={noop}
      onPageChange={setPage}
      emptyTitle={emptyTitle}
    />
  );
}
