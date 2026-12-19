"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { useState } from "react";
import { DataTable } from "@/components/data/data-table";
import { DateFilter, FilterBar, FilterSelect, SearchInput } from "@/components/data/filter-bar";
import { useListParams } from "@/components/data/use-list-params";
import { RequireRole } from "@/components/form/form-parts";
import { Chip, DateRangeHint, Field, RefreshButton } from "@/components/inventory/parts";
import { useSession } from "@/components/session/session-provider";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { asApiError } from "@/lib/api";
import { NO_AUTO_REFRESH } from "@/lib/alerts";
import {
  ACTION_LABELS,
  actionLabel,
  auditListKey,
  detailText,
  ENTITY_TYPE_LABELS,
  entityHref,
  entityTypeLabel,
  isEntityId,
  options,
  type AuditLog,
} from "@/lib/audit-logs";
import type { Role } from "@/lib/auth";
import { EMPTY, formatDateTime } from "@/lib/format";
import { withQuery } from "@/lib/inventory";
import type { Page } from "@/lib/page";
import { fetchExact } from "@/lib/raw-fetch";

const link = "text-accent underline-offset-4 hover:underline";

function columns(role: Role, onActor: (id: number) => void, onDetail: (log: AuditLog) => void): ColumnDef<AuditLog>[] {
  return [
    { id: "createdAt", header: "Thời điểm", cell: ({ row }) => formatDateTime(row.original.createdAt) },
    {
      id: "actor",
      header: "Người thực hiện",
      cell: ({ row }) => (
        <button type="button" title="Lọc theo người này" className={link} onClick={() => onActor(row.original.actor.id)}>
          {row.original.actor.fullName}
        </button>
      ),
    },
    {
      id: "action",
      header: "Hành động",
      cell: ({ row }) => (
        <span title={row.original.action}>
          {actionLabel(row.original.action)}
          <span className="ml-1 font-mono text-xs text-muted">{row.original.action}</span>
        </span>
      ),
    },
    { id: "type", header: "Đối tượng", cell: ({ row }) => entityTypeLabel(row.original.entityType) },
    {
      id: "entity",
      header: "Mã",
      cell: ({ row }) => {
        const href = entityHref(row.original, role);
        return href ? (
          <Link href={href} className={link}>
            #{row.original.entityId}
          </Link>
        ) : (
          `#${row.original.entityId}`
        );
      },
    },
    {
      id: "detail",
      header: "Chi tiết",
      cell: ({ row }) =>
        detailText(row.original.detail) === null ? (
          EMPTY
        ) : (
          <Button size="sm" aria-label={`Xem chi tiết dòng nhật ký ${row.original.id}`} onClick={() => onDetail(row.original)}>
            Xem
          </Button>
        ),
    },
  ];
}

/** Nhật ký thao tác: chỉ đọc, mới nhất trước (thứ tự do Backend cố định). Không có xuất file, không sửa, không xóa. */
export function AuditList() {
  const { user } = useSession();
  const { values, page, active, setFilter, setPage, reset } = useListParams(["from", "to", "actorId", "action", "entityType", "entityId"]);
  const [detail, setDetail] = useState<AuditLog | null>(null);
  const entityOk = values.entityId === "" || isEntityId(values.entityId);
  const actorOk = values.actorId === "" || isEntityId(values.actorId);
  const rangeOk = values.from === "" || values.to === "" || values.from <= values.to;
  const path = withQuery("/api/audit-logs", { ...values, page });
  const logs = useQuery({
    queryKey: auditListKey(path),
    queryFn: ({ signal }) => fetchExact<Page<AuditLog>>(path, signal),
    placeholderData: keepPreviousData,
    enabled: entityOk && actorOk && rangeOk,
    ...NO_AUTO_REFRESH,
  });
  // API không có tra cứu người dùng cho MANAGER: lấy tên từ chính kết quả đã lọc.
  const actor = logs.data?.items.find((item) => String(item.actor.id) === values.actorId)?.actor.fullName;
  const invalid = !entityOk || !actorOk;

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Nhật ký</h1>
        <RefreshButton />
      </div>
      <FilterBar active={active} onReset={reset}>
        <Field>
          <FilterSelect label="Đối tượng" value={values.entityType} options={options(ENTITY_TYPE_LABELS)} onChange={(value) => setFilter("entityType", value)} />
        </Field>
        <Field>
          <FilterSelect label="Hành động" value={values.action} options={options(ACTION_LABELS)} onChange={(value) => setFilter("action", value)} />
        </Field>
        <Field wide>
          <SearchInput label="Mã đối tượng (số)" shortcut={false} value={values.entityId} onChange={(value) => setFilter("entityId", value)} />
        </Field>
        <DateFilter label="Từ ngày" value={values.from} onChange={(value) => setFilter("from", value)} />
        <DateFilter label="Đến ngày" value={values.to} onChange={(value) => setFilter("to", value)} />
        {values.actorId && actorOk && <Chip label="Người thực hiện" name={actor ?? `#${values.actorId}`} onRemove={() => setFilter("actorId", "")} />}
      </FilterBar>
      <DateRangeHint from={values.from} to={values.to} />
      {invalid && (
        <p role="alert" className="text-[13px] text-danger">
          Mã đối tượng và mã người thực hiện phải là số nguyên dương. Hãy sửa hoặc bỏ lọc.
        </p>
      )}
      <p role="note" className="text-[13px] text-muted">
        Nhật ký chỉ để xem, không sửa hay xóa được. Ngày lọc tính theo giờ Việt Nam. Bấm tên người thực hiện để lọc theo người đó.
      </p>
      {invalid || !rangeOk ? (
        <EmptyState title="Bộ lọc chưa hợp lệ" description="Sửa bộ lọc để xem nhật ký." />
      ) : (
        <DataTable
          label="Nhật ký thao tác"
          columns={columns(user.role, (id) => setFilter("actorId", String(id)), setDetail)}
          page={logs.data}
          getRowId={(row) => String(row.id)}
          loading={logs.isFetching}
          error={logs.error ? asApiError(logs.error) : null}
          onRetry={() => void logs.refetch()}
          onPageChange={setPage}
          emptyTitle={active ? "Không có dòng nhật ký khớp bộ lọc" : "Chưa có nhật ký"}
        />
      )}
      {detail && (
        <Dialog
          open
          onOpenChange={(next) => (next ? undefined : setDetail(null))}
          title={`Nhật ký #${detail.id}`}
          description={`${actionLabel(detail.action)} · ${entityTypeLabel(detail.entityType)} #${detail.entityId} · ${detail.actor.fullName} · ${formatDateTime(detail.createdAt)}`}
        >
          <pre aria-label="Chi tiết nhật ký" className="max-h-96 overflow-auto rounded-panel border border-line bg-subtle p-3 font-mono text-[13px] whitespace-pre-wrap">
            {detailText(detail.detail)}
          </pre>
          <div className="mt-4 flex justify-end">
            <Button onClick={() => setDetail(null)}>Đóng</Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/** Chỉ OWNER và MANAGER (docs/28 mục 7). STAFF thấy "Không có quyền truy cập" và không gửi request nào. */
export function AuditListPage() {
  return (
    <RequireRole allow={(role) => role === "OWNER" || role === "MANAGER"} backHref="/" backLabel="Tổng quan">
      <AuditList />
    </RequireRole>
  );
}
