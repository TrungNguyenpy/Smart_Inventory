import { cn } from "@/lib/cn";

/** Khối giữ chỗ khi đang tải. Vùng chứa nên đặt `aria-busy`. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("h-4 animate-pulse rounded-control bg-subtle", className)} />;
}
