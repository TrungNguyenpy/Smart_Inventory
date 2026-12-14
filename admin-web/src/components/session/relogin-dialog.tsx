"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ErrorAlert } from "@/components/ui/error-alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { apiFetch, asApiError } from "@/lib/api";
import type { CurrentUser } from "@/lib/auth";
import { hardNavigate } from "@/lib/navigate";
import type { ApiError } from "@/lib/problem";
import { formatCountdown, useCountdown } from "@/lib/use-countdown";

/**
 * Hết phiên giữa chừng: đăng nhập lại ngay trên trang, form bên dưới giữ nguyên.
 * Chỉ đăng nhập lại đúng tài khoản; muốn đổi người thì sang màn đăng nhập.
 */
export function ReloginDialog({ user, onSignedIn }: { user: CurrentUser; onSignedIn: (userId: number) => void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const { remaining, start } = useCountdown();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || remaining > 0) return;
    const password = new FormData(event.currentTarget).get("password");
    setPending(true);
    setError(null);
    try {
      const result = await apiFetch<{ user: CurrentUser }>("/bff/session/login", {
        method: "POST",
        json: { username: user.username, password },
      });
      onSignedIn(result.user.id);
    } catch (caught) {
      const failure = asApiError(caught);
      setError(failure);
      if (failure.code === "LOGIN_THROTTLED" && failure.retryAfterSeconds) start(failure.retryAfterSeconds);
      setPending(false);
    }
  }

  return (
    <Dialog
      open
      dismissible={false}
      onOpenChange={() => {}}
      title="Phiên đăng nhập đã hết"
      description={`Nhập lại mật khẩu của ${user.username} để tiếp tục. Nội dung đang làm vẫn được giữ.`}
    >
      <form method="post" onSubmit={submit} className="grid gap-3">
        <input type="text" name="username" autoComplete="username" value={user.username} readOnly hidden />
        <Field label="Mật khẩu">
          {(control) => <Input {...control} name="password" type="password" autoComplete="current-password" required autoFocus />}
        </Field>
        {error && <ErrorAlert error={error} />}
        {remaining > 0 && (
          <p role="status" className="text-[13px] text-warning">
            Thử lại sau {formatCountdown(remaining)}
          </p>
        )}
        <div className="flex flex-wrap justify-between gap-2">
          <Button variant="ghost" onClick={() => hardNavigate("/login")}>
            Dùng tài khoản khác
          </Button>
          <Button type="submit" variant="primary" loading={pending} disabled={remaining > 0}>
            Đăng nhập lại
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
