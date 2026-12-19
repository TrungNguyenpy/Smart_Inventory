"use client";

import { useQueries } from "@tanstack/react-query";
import Link from "next/link";
import { ArrowUpRight, BellRing, CalendarX, ClipboardCheck, Clock, PackageMinus, PackageOpen, PackagePlus, ShoppingCart, Warehouse, type LucideIcon } from "lucide-react";
import { useSession } from "@/components/session/session-provider";
import { RefreshButton } from "@/components/inventory/parts";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { focusRing } from "@/components/ui/styles";
import {
  ALERT_DESCRIPTIONS,
  ALERT_LABELS,
  ALERT_TONES,
  ALERT_UNITS,
  NO_AUTO_REFRESH,
  alertCountKey,
  alertTypesFor,
  fetchAlertCount,
  type AlertType,
} from "@/lib/alerts";
import { ROLE_LABELS, type Role } from "@/lib/auth";
import { navFor } from "./nav";
import { cn } from "@/lib/cn";
import { formatDateTime, formatQuantity } from "@/lib/format";

const cell = "border-b border-line px-4 py-3 text-left align-middle pointer-coarse:min-h-11";
const alertIcons: Record<AlertType, LucideIcon> = {
  OUT_OF_STOCK: PackageOpen, EXPIRED: CalendarX, LOW_STOCK: PackageMinus,
  NEAR_EXPIRY: Clock, EXPIRY_RISK: BellRing, REORDER: ShoppingCart,
};
const toneColors = {
  danger: "bg-danger-soft text-danger",
  warning: "bg-warning-soft text-warning",
  info: "bg-accent-soft text-accent",
} as const;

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
    <section aria-labelledby="alert-counts" className="min-w-0 overflow-hidden rounded-panel border border-line bg-surface shadow-panel">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5">
        <h2 id="alert-counts" className="text-lg font-semibold tracking-tight">
          Cảnh báo
        </h2>
        <span className="flex flex-wrap items-center gap-2">
          {loadedAt !== null && <span className="text-[13px] text-muted">Tải lúc {formatDateTime(new Date(loadedAt).toISOString())}</span>}
          <RefreshButton />
        </span>
      </div>
      <div className="overflow-x-auto border-t border-line">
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
  const Icon = alertIcons[type];
  const tone = toneColors[ALERT_TONES[type]];
  return (
    <tr className="hover:bg-canvas">
      <td className={cell}>
        <Link href={link} className={cn("inline-flex items-center gap-3 whitespace-nowrap font-semibold text-ink underline-offset-4 hover:text-accent hover:underline", focusRing)}>
          <span aria-hidden="true" className={cn("grid size-9 shrink-0 place-items-center rounded-control", tone)}>
            <Icon size={19} strokeWidth={1.8} />
          </span>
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
          <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
            <span className={cn("text-xl font-semibold tabular-nums", query.data === 0 ? "text-muted" : ALERT_TONES[type] === "info" ? "text-accent" : ALERT_TONES[type] === "danger" ? "text-danger" : "text-warning")}>{formatQuantity(query.data)}</span>{" "}<span className="text-muted">{unit}</span>
          </span>
        )}
      </td>
      <td className={cn(cell, "min-w-48 text-[13px] text-muted")}>{ALERT_DESCRIPTIONS[type]}</td>
    </tr>
  );
}

const quickActions = [
  { href: "/receipts/new", label: "Tạo phiếu nhập", icon: PackagePlus },
  { href: "/issues/new", label: "Tạo phiếu xuất", icon: PackageMinus },
  { href: "/inventory", label: "Tra cứu số tồn", icon: Warehouse },
  { href: "/stocktakes", label: "Mở đợt kiểm kê", icon: ClipboardCheck },
  { href: "/replenishment", label: "Xem đề xuất nhập", icon: ShoppingCart },
] as const;

function QuickActions({ role }: { role: Role }) {
  const allowed = new Set(navFor(role).flatMap((group) => group.items.filter((entry) => !entry.batch).map((entry) => entry.href)));
  return (
    <section aria-labelledby="quick-actions">
      <h2 id="quick-actions" className="mb-3 text-base font-semibold">Thao tác nhanh</h2>
      <div className={cn("grid grid-cols-1 gap-3 sm:grid-cols-2", role === "STAFF" ? "xl:grid-cols-4" : "xl:grid-cols-5")}>
        {quickActions.filter((action) => allowed.has(action.href)).map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} className={cn("group flex min-w-0 items-center gap-3 rounded-panel border border-line bg-surface p-4 shadow-panel transition-colors hover:border-accent hover:bg-accent-soft", href === "/replenishment" && "sm:col-span-2 xl:col-span-1", focusRing)}>
            <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-control bg-accent-soft text-accent">
              <Icon size={21} strokeWidth={1.8} />
            </span>
            <span className="min-w-0 flex-1 font-semibold">{label}</span>
            <ArrowUpRight aria-hidden="true" size={15} className="shrink-0 text-muted group-hover:text-accent" />
          </Link>
        ))}
      </div>
    </section>
  );
}

export function Overview() {
  const { user } = useSession();
  return (
    <div className="grid min-w-0 gap-6">
      <div className="min-w-0 rounded-panel border border-line bg-surface px-5 py-5 shadow-panel sm:px-6">
        <div className="flex items-center gap-4">
          <span aria-hidden="true" className="hidden size-13 shrink-0 place-items-center rounded-panel bg-accent-soft text-accent sm:grid">
            <Warehouse size={28} strokeWidth={1.7} />
          </span>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold">Tổng quan</h1>
            <p className="mt-1 text-muted">
              {user.fullName} ({user.username}), vai trò {ROLE_LABELS[user.role] ?? user.role}.
            </p>
          </div>
        </div>
      </div>
      <QuickActions role={user.role} />
      <AlertCounts />
    </div>
  );
}
