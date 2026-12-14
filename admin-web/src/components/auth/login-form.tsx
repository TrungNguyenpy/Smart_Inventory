"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { ErrorAlert } from "@/components/ui/error-alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { apiFetch, asApiError } from "@/lib/api";
import { hardNavigate } from "@/lib/navigate";
import type { ApiError } from "@/lib/problem";
import { announceSession } from "@/lib/session-channel";
import { formatCountdown, useCountdown } from "@/lib/use-countdown";

export function LoginForm() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const { remaining, start } = useCountdown();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || remaining > 0) return;
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      const result = await apiFetch<{ user: { id: number } }>("/bff/session/login", {
        method: "POST",
        json: { username: form.get("username"), password: form.get("password") },
      });
      announceSession({ type: "login", userId: result.user.id });
      hardNavigate("/");
    } catch (caught) {
      const failure = asApiError(caught);
      setError(failure);
      if (failure.code === "LOGIN_THROTTLED" && failure.retryAfterSeconds) start(failure.retryAfterSeconds);
      setPending(false);
    }
  }

  return (
    // method="post": nếu form được gửi trước khi JavaScript sẵn sàng, mật khẩu không lọt lên URL.
    <form method="post" onSubmit={submit} className="grid gap-3">
      <Field label="Tên đăng nhập" error={error?.fieldError("username")}>
        {(control) => <Input {...control} name="username" autoComplete="username" required autoFocus maxLength={100} />}
      </Field>
      <Field label="Mật khẩu" error={error?.fieldError("password")}>
        {(control) => <Input {...control} name="password" type="password" autoComplete="current-password" required maxLength={200} />}
      </Field>
      {error && <ErrorAlert error={error} />}
      {remaining > 0 && (
        <p role="status" className="text-[13px] text-warning">
          Thử lại sau {formatCountdown(remaining)}
        </p>
      )}
      <Button type="submit" variant="primary" loading={pending} disabled={remaining > 0}>
        Đăng nhập
      </Button>
    </form>
  );
}
