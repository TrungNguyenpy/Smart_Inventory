"use client";

import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { focusRing } from "@/components/ui/styles";
import { cn } from "@/lib/cn";
import { EMPTY } from "@/lib/format";
import { EXPIRY_STATUS_LABELS, INVENTORY_KEY, type ExpiryStatus } from "@/lib/inventory";

const TONES = { OK: "success", NEAR: "warning", EXPIRED: "danger", NO_EXPIRY: "neutral" } as const;

export function ExpiryBadge({ status }: { status: ExpiryStatus }) {
  return <Badge tone={TONES[status]}>{EXPIRY_STATUS_LABELS[status]}</Badge>;
}

/** `daysLeft` do Backend tính theo ngày Việt Nam; 0 là đúng ngày hạn và vẫn chưa hết hạn. */
export function daysLeftText(days: number | null): string {
  if (days === null) return EMPTY;
  if (days < 0) return `Quá ${-days} ngày`;
  return days === 0 ? "Hết hạn hôm nay" : `Còn ${days} ngày`;
}

/** Không có realtime: người dùng tự tải lại. */
export function RefreshButton() {
  const client = useQueryClient();
  const busy = useIsFetching({ queryKey: [INVENTORY_KEY] }) > 0;
  return (
    <Button disabled={busy} aria-busy={busy || undefined} onClick={() => void client.invalidateQueries({ queryKey: [INVENTORY_KEY] })}>
      <RefreshCw aria-hidden="true" size={14} />
      Làm mới
    </Button>
  );
}

export function SubNav({ label, items }: { label: string; items: { href: string; label: string; current: boolean }[] }) {
  return (
    <nav aria-label={label} className="flex gap-1 border-b border-line">
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          scroll={false}
          aria-current={item.current ? "page" : undefined}
          className={cn(
            "-mb-px inline-flex min-h-control items-center border-b-2 px-3 pointer-coarse:min-h-11",
            focusRing,
            item.current ? "border-accent font-medium text-accent" : "border-transparent text-muted hover:text-ink",
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

/** Nút bỏ một bộ lọc đang áp dụng (ví dụ SKU). */
export function Chip({ label, name, onRemove }: { label: string; name: string; onRemove: () => void }) {
  return (
    <Button size="sm" aria-label={`Bỏ lọc ${label}`} onClick={onRemove}>
      {label}: {name} <span aria-hidden="true">✕</span>
    </Button>
  );
}

export function DateRangeHint({ from, to }: { from: string; to: string }) {
  if (!from || !to || from <= to) return null;
  return (
    <p role="alert" className="text-[13px] text-danger">
      &quot;Từ ngày&quot; đang sau &quot;Đến ngày&quot;. Hãy sửa lại khoảng ngày.
    </p>
  );
}

/** Control dùng chung luôn `w-full`; bọc lại để thanh lọc gọn trên một hàng. */
export function Field({ wide, children }: { wide?: boolean; children: ReactNode }) {
  return <div className={wide ? "w-64 max-w-full" : "max-w-full"}>{children}</div>;
}

export function Facts({ label, items }: { label: string; items: [string, ReactNode][] }) {
  return (
    <dl aria-label={label} className="flex flex-wrap gap-x-8 gap-y-2 rounded-panel border border-line bg-surface px-3 py-2">
      {items.map(([term, value]) => (
        <div key={term}>
          <dt className="text-xs text-muted">{term}</dt>
          <dd className="font-medium tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
