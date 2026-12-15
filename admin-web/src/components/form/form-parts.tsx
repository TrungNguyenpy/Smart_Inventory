"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useSession } from "@/components/session/session-provider";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { focusRing } from "@/components/ui/styles";
import type { Role } from "@/lib/auth";
import { cn } from "@/lib/cn";

/** Banner thành công trong trang (không dùng Toast: Q9). */
export function Notice({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="rounded-panel bg-success-soft px-3 py-2 text-[13px] text-success">
      {children}
    </p>
  );
}

const LINK_VARIANTS = {
  primary: "border-accent bg-accent text-white hover:border-accent-hover hover:bg-accent-hover",
  secondary: "border-line-strong bg-surface text-ink hover:bg-subtle",
} as const;

/** Liên kết trông như nút, để chuột giữa và "mở tab mới" vẫn dùng được. */
export function LinkButton({ href, variant = "primary", children }: { href: string; variant?: keyof typeof LINK_VARIANTS; children: ReactNode }) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex h-control items-center justify-center whitespace-nowrap rounded-control border px-3 font-medium",
        LINK_VARIANTS[variant],
        focusRing,
      )}
    >
      {children}
    </Link>
  );
}

export function AccessDenied({ backHref, backLabel }: { backHref: string; backLabel: string }) {
  return (
    <div className="grid justify-items-start gap-2">
      <h1 className="text-xl font-semibold">Không có quyền truy cập</h1>
      <p className="text-muted">Tài khoản của bạn không được thực hiện thao tác này. Liên hệ chủ sở hữu nếu cần quyền.</p>
      <Link href={backHref} className="text-accent underline-offset-4 hover:underline">
        ← {backLabel}
      </Link>
    </div>
  );
}

/**
 * Không dựng nội dung (và vì vậy không gửi request nào) khi vai trò không đủ quyền. Chỉ là tiện ích giao diện:
 * quyền thật do Backend quyết định ở mỗi request.
 */
export function RequireRole({ allow, backHref, backLabel, children }: { allow: (role: Role) => boolean; backHref: string; backLabel: string; children: ReactNode }) {
  const { user } = useSession();
  return allow(user.role) ? children : <AccessDenied backHref={backHref} backLabel={backLabel} />;
}

export function LeaveDialog({ pending, onStay, onLeave }: { pending: string | null; onStay: () => void; onLeave: () => void }) {
  return (
    <ConfirmDialog
      open={pending !== null}
      onOpenChange={(open) => (open ? undefined : onStay())}
      title="Rời trang?"
      description="Nội dung đã nhập nhưng chưa lưu sẽ mất."
      confirmLabel="Rời đi"
      cancelLabel="Ở lại"
      destructive
      onConfirm={onLeave}
    />
  );
}

export type NoticeKind = "created" | "updated";
const NOTICE_TEXT: Record<NoticeKind, string> = { created: "Đã tạo.", updated: "Đã lưu thay đổi." };

/** Thông báo đi kèm `?notice=` sau khi chuyển trang; hiện một lần rồi gỡ tham số khỏi URL. */
export function useNotice() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const param = search.get("notice");
  const [notice, setNotice] = useState<string | null>(() => (param && param in NOTICE_TEXT ? NOTICE_TEXT[param as NoticeKind] : null));

  useEffect(() => {
    if (!param) return;
    const next = new URLSearchParams(search.toString());
    next.delete("notice");
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [param, pathname, router, search]);

  return { notice, setNotice };
}
