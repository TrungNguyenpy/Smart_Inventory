"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorAlert } from "@/components/ui/error-alert";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch, asApiError } from "@/lib/api";
import { ROLE_LABELS } from "@/lib/auth";
import { hardNavigate } from "@/lib/navigate";
import type { ApiError } from "@/lib/problem";
import { useCurrentUser } from "./use-current-user";

export function AccountHome() {
  const { user, error, retry } = useCurrentUser();
  const [leaving, setLeaving] = useState(false);
  const [logoutError, setLogoutError] = useState<ApiError | null>(null);

  async function logout() {
    setLeaving(true);
    setLogoutError(null);
    try {
      await apiFetch("/bff/session/logout", { method: "POST" });
      hardNavigate("/login");
    } catch (caught) {
      setLogoutError(asApiError(caught));
      setLeaving(false);
    }
  }

  if (error) {
    return (
      <div className="grid gap-3">
        <ErrorAlert error={error} />
        <Button onClick={retry}>Thử lại</Button>
      </div>
    );
  }
  if (!user) {
    return (
      <div aria-busy="true" className="grid gap-2">
        <Skeleton className="w-40" />
        <Skeleton className="w-24" />
      </div>
    );
  }
  return (
    <div className="grid gap-4">
      <div>
        <p className="font-medium">{user.fullName}</p>
        <p className="mt-1 flex items-center gap-2 text-muted">
          {user.username} <Badge tone="info">{ROLE_LABELS[user.role] ?? user.role}</Badge>
        </p>
      </div>
      {logoutError && <ErrorAlert error={logoutError} />}
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/account/password" className="text-accent underline-offset-4 hover:underline">
          Đổi mật khẩu
        </Link>
        <Button loading={leaving} onClick={logout}>
          Đăng xuất
        </Button>
      </div>
    </div>
  );
}
