"use client";

import { keepPreviousData, useIsFetching, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { DataTable } from "@/components/data/data-table";
import { FilterBar, FilterSelect, SearchInput } from "@/components/data/filter-bar";
import { useListParams } from "@/components/data/use-list-params";
import { LinkButton } from "@/components/form/form-parts";
import { Field } from "@/components/inventory/parts";
import { useSession } from "@/components/session/session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiFetch, asApiError } from "@/lib/api";
import { ROLE_LABELS, type Role } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { withQuery } from "@/lib/inventory";
import type { Page } from "@/lib/page";
import { USER_LISTS_KEY, USERS_KEY, type UserRecord } from "@/lib/users";

const ROLE_OPTIONS = (Object.keys(ROLE_LABELS) as Role[]).map((role) => ({ value: role, label: ROLE_LABELS[role] }));
const ACTIVE_OPTIONS = [
  { value: "true", label: "Đang hoạt động" },
  { value: "false", label: "Đã khóa" },
];

function RefreshUsers() {
  const client = useQueryClient();
  const busy = useIsFetching({ queryKey: USERS_KEY }) > 0;
  return (
    <Button disabled={busy} aria-busy={busy || undefined} onClick={() => void client.invalidateQueries({ queryKey: USERS_KEY })}>
      <RefreshCw aria-hidden="true" size={14} />
      Làm mới
    </Button>
  );
}

/** Danh sách người dùng. Chỉ dựng sau `RequireRole` (OWNER) nên MANAGER, STAFF không gửi request nào. */
export function UserList() {
  const router = useRouter();
  const { user } = useSession();
  const { values, page, active, setFilter, setPage, reset } = useListParams(["q", "role", "active"]);
  const path = withQuery("/api/users", { ...values, page });
  const users = useQuery({
    queryKey: [...USER_LISTS_KEY, path],
    queryFn: ({ signal }) => apiFetch<Page<UserRecord>>(path, { signal }),
    placeholderData: keepPreviousData,
  });

  const columns = useMemo<ColumnDef<UserRecord>[]>(
    () => [
      {
        accessorKey: "username",
        header: "Tên đăng nhập",
        cell: ({ row }) => (
          <span className="font-medium">
            {row.original.username}
            {row.original.id === user.id && <span className="ml-1 text-muted">(bạn)</span>}
          </span>
        ),
      },
      { accessorKey: "fullName", header: "Họ tên" },
      { id: "role", header: "Vai trò", cell: ({ row }) => ROLE_LABELS[row.original.role] },
      { id: "active", header: "Trạng thái", cell: ({ row }) => (row.original.active ? <Badge tone="success">Đang hoạt động</Badge> : <Badge>Đã khóa</Badge>) },
      { id: "createdAt", header: "Ngày tạo", cell: ({ row }) => formatDateTime(row.original.createdAt) },
    ],
    [user.id],
  );

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Người dùng</h1>
        <div className="flex items-center gap-2">
          <RefreshUsers />
          <LinkButton href="/users/new">Thêm người dùng</LinkButton>
        </div>
      </div>
      <FilterBar active={active} onReset={reset}>
        <Field wide>
          <SearchInput label="Tìm theo tên đăng nhập hoặc họ tên" value={values.q} onChange={(value) => setFilter("q", value)} />
        </Field>
        <Field>
          <FilterSelect label="Vai trò" value={values.role} options={ROLE_OPTIONS} onChange={(value) => setFilter("role", value)} />
        </Field>
        <Field>
          <FilterSelect label="Trạng thái" value={values.active} options={ACTIVE_OPTIONS} onChange={(value) => setFilter("active", value)} />
        </Field>
      </FilterBar>
      <DataTable
        label="Người dùng"
        columns={columns}
        page={users.data}
        getRowId={(row) => String(row.id)}
        loading={users.isFetching}
        error={users.error ? asApiError(users.error) : null}
        onRetry={() => void users.refetch()}
        onPageChange={setPage}
        onRowOpen={(row) => router.push(`/users/${row.id}`)}
        emptyTitle={active ? "Không có người dùng khớp bộ lọc" : "Chưa có người dùng nào"}
      />
    </div>
  );
}
