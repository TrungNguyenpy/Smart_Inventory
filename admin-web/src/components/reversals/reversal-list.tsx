"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DataTable } from "@/components/data/data-table";
import { DateFilter, FilterBar } from "@/components/data/filter-bar";
import { useListParams } from "@/components/data/use-list-params";
import { RequireRole } from "@/components/form/form-parts";
import { Field, DateRangeHint, RefreshButton } from "@/components/inventory/parts";
import { Badge } from "@/components/ui/badge";
import { Select } from "@/components/ui/select";
import { apiFetch, asApiError } from "@/lib/api";
import { STATUS_TONES, statusLabel, type DocStatus, type DocumentListItem } from "@/lib/documents";
import { EMPTY, formatDateTime } from "@/lib/format";
import { INVENTORY_KEY, withQuery } from "@/lib/inventory";
import type { Page } from "@/lib/page";

const link = "text-accent underline-offset-4 hover:underline";

/** Trạng thái của phiếu đảo. Mặc định "Chờ duyệt" (Q2); `ALL` là "tất cả" tường minh, vì URL không có `status` nghĩa là mặc định. */
const STATUSES: DocStatus[] = ["DRAFT", "POSTED", "CANCELLED"];
const DEFAULT_STATUS = "DRAFT";

/**
 * Danh sách chỉ đọc. `GET /api/documents` không trả `reversesDocumentId` (docs/68 F2, R6) nên mỗi dòng liên kết sang phiếu
 * đảo; phiếu gốc mở từ chi tiết phiếu đảo. Danh sách không có `decision`, nên không phân biệt "Từ chối" với "Rút yêu cầu".
 */
const columns: ColumnDef<DocumentListItem>[] = [
  {
    id: "id",
    header: "Phiếu đảo",
    cell: ({ row }) => (
      <Link href={`/documents/${row.original.id}`} className={link} onClick={(event) => event.stopPropagation()}>
        #{row.original.id}
      </Link>
    ),
  },
  {
    id: "status",
    header: "Trạng thái",
    cell: ({ row }) => <Badge tone={STATUS_TONES[row.original.status]}>{statusLabel(row.original.status, "REVERSAL")}</Badge>,
  },
  { id: "createdBy", header: "Người yêu cầu", cell: ({ row }) => row.original.createdBy.fullName },
  {
    id: "reason",
    header: "Lý do yêu cầu",
    cell: ({ row }) => (
      <span className="block max-w-80 truncate" title={row.original.reason ?? undefined}>
        {row.original.reason ?? EMPTY}
      </span>
    ),
  },
  { id: "createdAt", header: "Yêu cầu lúc", cell: ({ row }) => formatDateTime(row.original.createdAt) },
  { id: "postedAt", header: "Ghi sổ lúc", cell: ({ row }) => formatDateTime(row.original.postedAt) },
];

export function ReversalList() {
  const router = useRouter();
  const { values, page, setFilter, setPage, reset } = useListParams(["status", "from", "to"]);
  const status = values.status || DEFAULT_STATUS;
  const path = withQuery("/api/documents", { type: "REVERSAL", status: status === "ALL" ? "" : status, from: values.from, to: values.to, page });
  const reversals = useQuery({
    queryKey: [INVENTORY_KEY, "documents", path],
    queryFn: ({ signal }) => apiFetch<Page<DocumentListItem>>(path, { signal }),
    placeholderData: keepPreviousData,
  });
  const active = status !== DEFAULT_STATUS || values.from !== "" || values.to !== "";

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Đảo phiếu</h1>
        <RefreshButton />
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
                {statusLabel(value, "REVERSAL")}
              </option>
            ))}
            <option value="ALL">Tất cả trạng thái</option>
          </Select>
        </Field>
        <DateFilter label="Từ ngày" value={values.from} onChange={(value) => setFilter("from", value)} />
        <DateFilter label="Đến ngày" value={values.to} onChange={(value) => setFilter("to", value)} />
      </FilterBar>
      <DateRangeHint from={values.from} to={values.to} />
      <p role="note" className="text-[13px] text-muted">
        Yêu cầu đảo được tạo từ trang chi tiết của phiếu gốc. Mở phiếu đảo để xem phiếu gốc, duyệt, từ chối hoặc rút yêu cầu.
      </p>
      <DataTable
        label="Danh sách phiếu đảo"
        columns={columns}
        page={reversals.data}
        getRowId={(row) => String(row.id)}
        loading={reversals.isFetching}
        error={reversals.error ? asApiError(reversals.error) : null}
        onRetry={() => void reversals.refetch()}
        onPageChange={setPage}
        onRowOpen={(row) => router.push(`/documents/${row.id}`)}
        emptyTitle={active ? "Không có phiếu đảo khớp bộ lọc" : "Không có yêu cầu đảo nào đang chờ duyệt"}
      />
    </div>
  );
}

/** Chỉ OWNER và MANAGER. STAFF thấy "Không có quyền truy cập" và không gửi request nào; Backend vẫn trả 403 nếu gọi thẳng. */
export function ReversalListPage() {
  return (
    <RequireRole allow={(role) => role === "OWNER" || role === "MANAGER"} backHref="/" backLabel="Tổng quan">
      <ReversalList />
    </RequireRole>
  );
}
