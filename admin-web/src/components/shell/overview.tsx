"use client";

import { useQueries } from "@tanstack/react-query";
import Link from "next/link";
import { useSession } from "@/components/session/session-provider";
import { RefreshButton } from "@/components/inventory/parts";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { focusRing } from "@/components/ui/styles";
import {
  ALERT_DESCRIPTIONS,
  ALERT_LABELS,
  ALERT_UNITS,
  NO_AUTO_REFRESH,
  alertCountKey,
  alertTypesFor,
  fetchAlertCount,
  type AlertType,
} from "@/lib/alerts";
import { ROLE_LABELS } from "@/lib/auth";
import { cn } from "@/lib/cn";
import { formatDateTime, formatQuantity } from "@/lib/format";

const cell = "h-row border-b border-line px-3 text-left pointer-coarse:h-11";

/**
 * Số cảnh báo theo từng loại. Mỗi loại một truy vấn độc lập (song song, TanStack Query chống trùng và cache):
 * loại này lỗi hay chậm không ảnh hưởng loại khác. Không cộng các loại thành một số vì khác đơn vị và có thể trùng đối tượng.
 */
function AlertCounts() {
  const { user } = useSession();
  const types = alertTypesFor(user.role);
  const results = useQueries({
    queries: types.map((type) => ({
      queryKey: alertCountKey(type),
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchAlertCount(type, signal),
      ...NO_AUTO_REFRESH,
    })),
  });
  const loadedAt = results.every((r) => r.isSuccess) ? Math.max(...results.map((r) => r.dataUpdatedAt)) : null;

  return (
    <section aria-labelledby="alert-counts" className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 id="alert-counts" className="text-base font-semibold">
          Cảnh báo
        </h2>
        <span className="flex items-center gap-2">
          {loadedAt !== null && <span className="text-[13px] text-muted">Tải lúc {formatDateTime(new Date(loadedAt).toISOString())}</span>}
          <RefreshButton />
        </span>
      </div>
      <div className="overflow-x-auto rounded-panel border border-line bg-surface">
        <table aria-label="Số cảnh báo theo loại" className="w-full border-collapse">
          <thead>
            <tr>
              <th scope="col" className={cn(cell, "text-[13px] font-medium text-muted")}>Loại</th>
              <th scope="col" className={cn(cell, "text-right text-[13px] font-medium text-muted")}>Số lượng</th>
              <th scope="col" className={cn(cell, "text-[13px] font-medium text-muted")}>Ý nghĩa</th>
            </tr>
          </thead>
          <tbody>
            {types.map((type, index) => (
              <CountRow key={type} type={type} query={results[index]!} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

type CountQuery = { isPending: boolean; isError: boolean; data: number | undefined; refetch: () => unknown };

function CountRow({ type, query }: { type: AlertType; query: CountQuery }) {
  const label = ALERT_LABELS[type];
  const unit = ALERT_UNITS[type];
  const link = `/alerts?type=${type}`;
  return (
    <tr>
      <td className={cell}>
        <Link href={link} className={cn("font-medium text-accent underline-offset-4 hover:underline", focusRing)}>
          {label}
        </Link>
      </td>
      <td className={cn(cell, "text-right")}>
        {query.isPending ? (
          <span role="status" aria-label={`Đang tải ${label}`}>
            <Skeleton className="ml-auto h-4 w-12" />
          </span>
        ) : query.isError ? (
          <span className="inline-flex items-center gap-2">
            <span className="text-danger">Không tải được</span>
            <Button size="sm" aria-label={`Thử lại ${label}`} onClick={() => void query.refetch()}>
              Thử lại
            </Button>
          </span>
        ) : (
          <span>
            {formatQuantity(query.data)} <span className="text-muted">{unit}</span>
          </span>
        )}
      </td>
      <td className={cn(cell, "text-muted")}>{ALERT_DESCRIPTIONS[type]}</td>
    </tr>
  );
}

export function Overview() {
  const { user } = useSession();
  return (
    <div className="grid max-w-4xl gap-4">
      <div>
        <h1 className="text-xl font-semibold">Tổng quan</h1>
        <p className="mt-2">
          {user.fullName} ({user.username}), vai trò {ROLE_LABELS[user.role] ?? user.role}.
        </p>
      </div>
      <AlertCounts />
    </div>
  );
}
