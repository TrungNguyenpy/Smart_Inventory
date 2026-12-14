"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { ErrorAlert } from "@/components/ui/error-alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch, asApiError } from "@/lib/api";
import { hardNavigate } from "@/lib/navigate";
import type { ApiError } from "@/lib/problem";
import { formatCountdown, useCountdown } from "@/lib/use-countdown";
import { useCurrentUser } from "./use-current-user";

export function ChangePasswordForm() {
  const { user, error: loadError, retry } = useCurrentUser();
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [mismatch, setMismatch] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const { remaining, start } = useCountdown();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || pending || remaining > 0) return;
    const element = event.currentTarget;
    const form = new FormData(element);
    setDone(false);
    setError(null);
    const differs = form.get("newPassword") !== form.get("confirmPassword");
    setMismatch(differs);
    if (differs) return;

    setPending(true);
    try {
      await apiFetch("/api/auth/change-password", {
        method: "POST",
        userId: user.id,
        json: { currentPassword: form.get("currentPassword"), newPassword: form.get("newPassword") },
      });
      element.reset();
      setDone(true);
    } catch (caught) {
      const failure = asApiError(caught);
      if (failure.status === 401) return hardNavigate("/login");
      setError(failure);
      if (failure.code === "LOGIN_THROTTLED" && failure.retryAfterSeconds) start(failure.retryAfterSeconds);
    }
    setPending(false);
  }

  if (loadError) {
    return (
      <div className="grid gap-3">
        <ErrorAlert error={loadError} />
        <Button onClick={retry}>Thử lại</Button>
      </div>
    );
  }
  if (!user) return <Skeleton className="w-40" />;

  const wrongCurrent = error?.code === "INVALID_CURRENT_PASSWORD" ? error.detail : error?.fieldError("currentPassword");

  return (
    <form method="post" onSubmit={submit} className="grid gap-3">
      {/* Giúp trình quản lý mật khẩu biết đang đổi cho tài khoản nào. */}
      <input type="text" name="username" autoComplete="username" value={user.username} readOnly hidden />
      <Field label="Mật khẩu hiện tại" error={wrongCurrent}>
        {(control) => <Input {...control} name="currentPassword" type="password" autoComplete="current-password" required />}
      </Field>
      <Field label="Mật khẩu mới" hint="Ít nhất 12 ký tự, không trùng tên đăng nhập." error={error?.fieldError("newPassword")}>
        {(control) => <Input {...control} name="newPassword" type="password" autoComplete="new-password" required />}
      </Field>
      <Field label="Nhập lại mật khẩu mới" error={mismatch ? "Hai mật khẩu mới không khớp" : undefined}>
        {(control) => <Input {...control} name="confirmPassword" type="password" autoComplete="new-password" required />}
      </Field>
      {error && <ErrorAlert error={error} />}
      {remaining > 0 && (
        <p role="status" className="text-[13px] text-warning">
          Thử lại sau {formatCountdown(remaining)}
        </p>
      )}
      {done && (
        <p role="status" className="rounded-panel bg-success-soft px-3 py-2 text-[13px] text-success">
          Đã đổi mật khẩu.
        </p>
      )}
      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" loading={pending} disabled={remaining > 0}>
          Đổi mật khẩu
        </Button>
        <Link href="/" className="text-accent underline-offset-4 hover:underline">
          Quay lại
        </Link>
      </div>
    </form>
  );
}
