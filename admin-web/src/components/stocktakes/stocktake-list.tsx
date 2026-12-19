"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DataTable } from "@/components/data/data-table";
import { DateFilter, FilterBar } from "@/components/data/filter-bar";
import { useListParams } from "@/components/data/use-list-params";
import { LinkButton } from "@/components/form/form-parts";
import { DateRangeHint, Field, RefreshButton } from "@/components/inventory/parts";
import { useSession } from "@/components/session/session-provider";
import { Badge } from "@/components/ui/badge";
import { Select } from "@/components/ui/select";
import { apiFetch, asApiError } from "@/lib/api";
import { STATUS_TONES, statusLabel, type DocStatus, type DocumentListItem } from "@/lib/documents";
import { EMPTY, formatDateTime } from "@/lib/format";
import { INVENTORY_KEY, withQuery } from "@/lib/inventory";
import type { Page } from "@/lib/page";
import { canCreateStocktake } from "@/lib/stocktake";
import { canApproveStocktake } from "@/lib/stocktake-review";

const link = "text-accent underline-offset-4 hover:underline";

/** Đếm (đợt đang kiểm), Duyệt (đang kiểm, OWNER/MANAGER), Kết quả (đã ghi sổ). Máy chủ vẫn quyết định quyền thật. */
function RowActions({ id, status }: { id: number; status: string }) {
  const { user } = useSession();
  const stop = (event: { stopPropagation: () => void }) => event.stopPropagation();
  if (status === "POSTED") {
    return (
      <Link href={`/stocktakes/${id}`} className={link} aria-label={`Kết quả đợt kiểm kê #${id}`} onClick={stop}>
        Kết quả
      </Link>
    );
  }
  if (status !== "DRAFT") return null;
  return (
    <span className="flex gap-3">
      <Link href={`/stocktakes/${id}`} className={link} aria-label={`Đếm đợt kiểm kê #${id}`} onClick={stop}>
        Đếm
      </Link>
      {canApproveStocktake(user.role) && (
        <Link href={`/stocktakes/${id}/review`} className={link} aria-label={`Duyệt đợt kiểm kê #${id}`} onClick={stop}>
          Duyệt
        </Link>
      )}
    </span>
  );
}

/** Đợt kiểm kê không có `REVERSED`. Mặc định "Đang kiểm" (docs/70 C3); `ALL` là "tất cả" tường minh. */
const STATUSES: DocStatus[] = ["DRAFT", "POSTED", "CANCELLED"];
const DEFAULT_STATUS = "DRAFT";

/**
 * Danh sách chỉ đọc. `GET /api/documents` không có số dòng hay tiến độ của đợt kiểm kê (`lineCount` đếm `document_lines`, luôn 0),
 * và đọc từng đợt là N+1 (docs/70 F2), nên danh sách không hiện hai thông tin đó. Mỗi hàng liên kết tới chi tiết phiếu.
 */
const columns: ColumnDef<DocumentListItem>[] = [
  {
    id: "id",
    header: "Đợt kiểm kê",
    cell: ({ row }) => (
      <Link href={`/documents/${row.original.id}`} className={link} onClick={(event) => event.stopPropagation()}>
        #{row.original.id}
      </Link>
    ),
  },
  {
    id: "status",
    header: "Trạng thái",
    cell: ({ row }) => <Badge tone={STATUS_TONES[row.original.status]}>{statusLabel(row.original.status, "STOCKTAKE")}</Badge>,
  },
  {
    id: "reason",
    header: "Lý do",
    cell: ({ row }) => (
      <span className="block max-w-80 truncate" title={row.original.reason ?? undefined}>
        {row.original.reason ?? EMPTY}
      </span>
    ),
  },
  { id: "createdBy", header: "Người tạo", cell: ({ row }) => row.original.createdBy.fullName },
  { id: "createdAt", header: "Tạo lúc", cell: ({ row }) => formatDateTime(row.original.createdAt) },
  { id: "postedAt", header: "Ghi sổ lúc", cell: ({ row }) => formatDateTime(row.original.postedAt) },
  {
    id: "actions",
    header: "Thao tác",
    cell: ({ row }) => <RowActions id={row.original.id} status={row.original.status} />,
  },
];

/** Mọi vai trò xem được; chỉ OWNER/MANAGER thấy nút tạo đợt. */
export function StocktakeList() {
  const router = useRouter();
  const { user } = useSession();
  const { values, page, setFilter, setPage, reset } = useListParams(["status", "from", "to"]);
  const status = values.status || DEFAULT_STATUS;
  const path = withQuery("/api/documents", { type: "STOCKTAKE", status: status === "ALL" ? "" : status, from: values.from, to: values.to, page });
  const stocktakes = useQuery({
    queryKey: [INVENTORY_KEY, "documents", path],
    queryFn: ({ signal }) => apiFetch<Page<DocumentListItem>>(path, { signal }),
    placeholderData: keepPreviousData,
  });
  const active = status !== DEFAULT_STATUS || values.from !== "" || values.to !== "";
  const manage = canCreateStocktake(user.role);

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Kiểm kê</h1>
        <div className="flex items-center gap-2">
          <RefreshButton />
          {manage && <LinkButton href="/stocktakes/new">Tạo đợt kiểm kê</LinkButton>}
        </div>
      </div>
      <FilterBar active={active} onReset={reset}>
        <Field>
          <Select
            aria-label="Trạng thái"
            className="w-auto"
            value={status}
            onChange={(event) => setFilter("status", event.target.value === DEFAULT_STATUS ? "" : event.target.value)}
          >
            {STATUSES.map((value) => (
              <option key={value} value={value}>
                {statusLabel(value, "STOCKTAKE")}
              </option>
            ))}
            <option value="ALL">Tất cả trạng thái</option>
          </Select>
        </Field>
        <DateFilter label="Từ ngày" value={values.from} onChange={(value) => setFilter("from", value)} />
        <DateFilter label="Đến ngày" value={values.to} onChange={(value) => setFilter("to", value)} />
      </FilterBar>
      <DateRangeHint from={values.from} to={values.to} />
      <DataTable
        label="Danh sách đợt kiểm kê"
        columns={columns}
        page={stocktakes.data}
        getRowId={(row) => String(row.id)}
        loading={stocktakes.isFetching}
        error={stocktakes.error ? asApiError(stocktakes.error) : null}
        onRetry={() => void stocktakes.refetch()}
        onPageChange={setPage}
        onRowOpen={(row) => router.push(`/documents/${row.id}`)}
        emptyTitle={active ? "Không có đợt kiểm kê khớp bộ lọc" : "Chưa có đợt kiểm kê nào đang kiểm"}
      />
      {manage && !active && stocktakes.data?.totalItems === 0 && (
        <p className="text-[13px] text-muted">
          <Link href="/stocktakes/new" className={link}>
            Tạo đợt kiểm kê đầu tiên
          </Link>
        </p>
      )}
    </div>
  );
}
