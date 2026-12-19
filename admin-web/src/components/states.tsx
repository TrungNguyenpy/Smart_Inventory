import { Inbox } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ErrorAlert } from "@/components/ui/error-alert";
import { Skeleton } from "@/components/ui/skeleton";
import type { ApiError } from "@/lib/problem";

export function LoadingState({ rows = 3 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Đang tải" aria-busy="true" className="grid gap-2">
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className={index % 2 === 0 ? "w-2/3" : "w-1/2"} />
      ))}
    </div>
  );
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="grid justify-items-center gap-2 px-4 py-12 text-center">
      <span aria-hidden="true" className="grid size-11 place-items-center rounded-full bg-subtle text-muted"><Inbox size={23} strokeWidth={1.7} /></span>
      <p className="font-semibold">{title}</p>
      {description && <p className="text-muted">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: ApiError; onRetry: () => void }) {
  return (
    <div className="grid justify-items-start gap-3">
      <ErrorAlert error={error} />
      <Button onClick={onRetry}>Thử lại</Button>
    </div>
  );
}
