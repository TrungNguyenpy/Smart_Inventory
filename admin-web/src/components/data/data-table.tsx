"use client";

import { flexRender, getCoreRowModel, useReactTable, type ColumnDef, type RowData } from "@tanstack/react-table";
import type { KeyboardEvent } from "react";
import { EmptyState, ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { focusRing } from "@/components/ui/styles";
import { cn } from "@/lib/cn";
import { formatQuantity } from "@/lib/format";
import type { Page } from "@/lib/page";
import type { ApiError } from "@/lib/problem";

declare module "@tanstack/react-table" {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- tham số kiểu bắt buộc để mở rộng interface
  interface ColumnMeta<TData extends RowData, TValue> {
    align?: "right";
  }
}

type DataTableProps<T> = {
  /** Tên bảng cho trình đọc màn hình. */
  label: string;
  columns: ColumnDef<T>[];
  page: Page<T> | undefined;
  getRowId: (row: T) => string;
  loading: boolean;
  error: ApiError | null;
  onRetry: () => void;
  onPageChange: (page: number) => void;
  /** Có giá trị thì dòng nhận focus: ↑ ↓ để di chuyển, Enter để mở. */
  onRowOpen?: (row: T) => void;
  emptyTitle?: string;
};

const cell = "h-row whitespace-nowrap border-b border-line px-3 text-left pointer-coarse:h-11";

/** Phân trang và lọc ở server. Không sắp xếp ở client vì API không có tham số sắp xếp. */
export function DataTable<T>({ label, columns, page, getRowId, loading, error, onRetry, onPageChange, onRowOpen, emptyTitle = "Không có dữ liệu" }: DataTableProps<T>) {
  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Table 8 chưa tương thích React Compiler; dự án không bật Compiler.
  const table = useReactTable({ data: page?.items ?? [], columns, getRowId, getCoreRowModel: getCoreRowModel(), manualPagination: true });

  function onKeyDown(event: KeyboardEvent<HTMLTableRowElement>, row: T) {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter") return onRowOpen?.(row);
    const step = event.key === "ArrowDown" ? "nextElementSibling" : event.key === "ArrowUp" ? "previousElementSibling" : null;
    if (!step) return;
    event.preventDefault();
    (event.currentTarget[step] as HTMLElement | null)?.focus();
  }

  if (error && !page) return <ErrorState error={error} onRetry={onRetry} />;

  return (
    <div className="grid min-w-0 gap-3">
      {error && <ErrorState error={error} onRetry={onRetry} />}
      <div className="min-w-0 overflow-x-auto rounded-panel border border-line bg-surface shadow-panel">
        <table aria-label={label} aria-busy={loading || undefined} className={cn("w-full border-collapse", loading && page && "opacity-60")}>
          <thead>
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                {group.headers.map((header) => (
                  <th key={header.id} scope="col" className={cn(cell, "bg-subtle text-[13px] font-semibold text-muted", header.column.columnDef.meta?.align === "right" && "text-right")}>
                    {flexRender(header.column.columnDef.header, header.getContext())}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {!page &&
              Array.from({ length: 5 }, (_, index) => (
                <tr key={index}>
                  <td colSpan={columns.length} className={cell}>
                    <Skeleton />
                  </td>
                </tr>
              ))}
            {table.getRowModel().rows.map((row) => (
              <tr
                key={row.id}
                tabIndex={onRowOpen ? 0 : undefined}
                onClick={onRowOpen ? () => onRowOpen(row.original) : undefined}
                onKeyDown={onRowOpen ? (event) => onKeyDown(event, row.original) : undefined}
                className={cn("hover:bg-accent-soft", onRowOpen && cn("cursor-pointer -outline-offset-2", focusRing))}
              >
                {row.getVisibleCells().map((item) => (
                  <td key={item.id} className={cn(cell, item.column.columnDef.meta?.align === "right" && "text-right tabular-nums")}>
                    {flexRender(item.column.columnDef.cell, item.getContext())}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {page && page.items.length === 0 && <EmptyState title={emptyTitle} />}
      </div>
      {page && page.totalPages > 0 && (
        <div className="flex flex-wrap items-center justify-end gap-2 text-[13px] text-muted">
          <span>
            Trang {page.page + 1}/{page.totalPages} · {formatQuantity(page.totalItems)} dòng
          </span>
          <Button size="sm" disabled={loading || page.page <= 0} onClick={() => onPageChange(page.page - 1)}>
            Trước
          </Button>
          <Button size="sm" disabled={loading || page.page + 1 >= page.totalPages} onClick={() => onPageChange(page.page + 1)}>
            Sau
          </Button>
        </div>
      )}
    </div>
  );
}
