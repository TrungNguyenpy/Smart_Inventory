"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DataTable } from "@/components/data/data-table";
import { DateFilter, FilterBar, FilterSelect } from "@/components/data/filter-bar";
import { useListParams } from "@/components/data/use-list-params";
import { DateRangeHint, Field, RefreshButton } from "@/components/inventory/parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiFetch, asApiError } from "@/lib/api";
import { DOC_STATUSES, hasOwnLines, STATUS_TONES, statusLabel, typeLabel, type DocumentListItem } from "@/lib/documents";
import { EMPTY, formatDateTime, formatQuantity } from "@/lib/format";
import { DOC_TYPE_LABELS, INVENTORY_KEY, options, withQuery, type DocType, type Sku } from "@/lib/inventory";
import type { Page } from "@/lib/page";

const link = "text-accent underline-offset-4 hover:underline";

function columns(onCreator: (id: number) => void): ColumnDef<DocumentListItem>[] {
  return [
    {
      id: "id",
      header: "Số phiếu",
      cell: ({ row }) => (
        <Link href={`/documents/${row.original.id}`} className={link} onClick={(event) => event.stopPropagation()}>
          #{row.original.id}
        </Link>
      ),
    },
    { id: "type", header: "Loại", cell: ({ row }) => typeLabel(row.original.type) },
    {
      id: "status",
      header: "Trạng thái",
      cell: ({ row }) => <Badge tone={STATUS_TONES[row.original.status]}>{statusLabel(row.original.status, row.original.type)}</Badge>,
    },
    { id: "occurredAt", header: "Thời điểm", cell: ({ row }) => formatDateTime(row.original.occurredAt) },
    {
      id: "createdBy",
      header: "Người tạo",
      cell: ({ row }) => (
        <button
          type="button"
          title="Lọc theo người tạo này"
          className={link}
          onClick={(event) => {
            event.stopPropagation();
            onCreator(row.original.createdBy.id);
          }}
        >
          {row.original.createdBy.fullName}
        </button>
      ),
    },
    {
      id: "lineCount",
      header: "Số dòng",
      meta: { align: "right" },
      cell: ({ row }) => (hasOwnLines(row.original.type) ? formatQuantity(row.original.lineCount) : EMPTY),
    },
    {
      id: "reason",
      header: "Lý do / ghi chú",
      cell: ({ row }) => (
        <span className="block max-w-64 truncate" title={row.original.reason ?? undefined}>
          {row.original.reason ?? EMPTY}
        </span>
      ),
    },
  ];
}

function Chip({ label, name, onRemove }: { label: string; name: string; onRemove: () => void }) {
  return (
    <Button size="sm" aria-label={`Bỏ lọc ${label}`} onClick={onRemove}>
      {label}: {name} <span aria-hidden="true">✕</span>
    </Button>
  );
}

/** Danh sách phiếu. Thứ tự "mới nhất trước" do Backend cố định. */
export function DocumentList() {
  const router = useRouter();
  const { values, page, active, setFilter, setPage, reset } = useListParams(["type", "status", "from", "to", "skuId", "lotId", "createdBy"]);
  const path = withQuery("/api/documents", { ...values, page });
  const documents = useQuery({
    queryKey: [INVENTORY_KEY, "documents", path],
    queryFn: ({ signal }) => apiFetch<Page<DocumentListItem>>(path, { signal }),
    placeholderData: keepPreviousData,
  });
  const skuId = /^[1-9]\d*$/.test(values.skuId) ? Number(values.skuId) : null;
  const sku = useQuery({
    queryKey: [INVENTORY_KEY, "sku", skuId],
    queryFn: ({ signal }) => apiFetch<Sku>(`/api/skus/${skuId}`, { signal }),
    enabled: skuId !== null,
  });
  // API không có tra cứu người dùng cho mọi vai trò: lấy tên từ chính kết quả đã lọc.
  const creator = documents.data?.items.find((item) => String(item.createdBy.id) === values.createdBy)?.createdBy.fullName;
  const byStock = values.skuId !== "" || values.lotId !== "";

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Chứng từ</h1>
        <RefreshButton />
      </div>
      <FilterBar active={active} onReset={reset}>
        <Field>
          <FilterSelect label="Loại phiếu" value={values.type} options={options(DOC_TYPE_LABELS)} onChange={(value) => setFilter("type", value)} />
        </Field>
        <Field>
          <FilterSelect
            label="Trạng thái"
            value={values.status}
            options={DOC_STATUSES.map((value) => ({ value, label: statusLabel(value, values.type as DocType | "") }))}
            onChange={(value) => setFilter("status", value)}
          />
        </Field>
        <DateFilter label="Từ ngày" value={values.from} onChange={(value) => setFilter("from", value)} />
        <DateFilter label="Đến ngày" value={values.to} onChange={(value) => setFilter("to", value)} />
        {values.skuId && <Chip label="SKU" name={sku.data?.code ?? `#${values.skuId}`} onRemove={() => setFilter("skuId", "")} />}
        {values.lotId && <Chip label="Lô" name={`#${values.lotId}`} onRemove={() => setFilter("lotId", "")} />}
        {values.createdBy && <Chip label="Người tạo" name={creator ?? `#${values.createdBy}`} onRemove={() => setFilter("createdBy", "")} />}
      </FilterBar>
      <DateRangeHint from={values.from} to={values.to} />
      {byStock && (
        <p role="note" className="text-[13px] text-muted">
          Lọc theo SKU hoặc lô không gồm phiếu kiểm kê và phiếu đảo, vì hai loại này không có dòng hàng.
        </p>
      )}
      <DataTable
        label="Danh sách chứng từ"
        columns={columns((id) => setFilter("createdBy", String(id)))}
        page={documents.data}
        getRowId={(row) => String(row.id)}
        loading={documents.isFetching}
        error={documents.error ? asApiError(documents.error) : null}
        onRetry={() => void documents.refetch()}
        onPageChange={setPage}
        onRowOpen={(row) => router.push(`/documents/${row.id}`)}
        emptyTitle={active ? "Không có chứng từ khớp bộ lọc" : "Chưa có chứng từ"}
      />
    </div>
  );
}
