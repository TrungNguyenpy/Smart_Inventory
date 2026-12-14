"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch, asApiError } from "@/lib/api";
import type { CurrentUser } from "@/lib/auth";
import { hardNavigate } from "@/lib/navigate";
import type { ApiError } from "@/lib/problem";

/** Người dùng và vai trò luôn lấy từ Backend. Đợt 4.1c sẽ chuyển sang cache chung và hộp đăng nhập lại. */
export function useCurrentUser() {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stale = false;
    apiFetch<CurrentUser>("/api/auth/me").then(
      (value) => {
        if (!stale) setUser(value);
      },
      (caught: unknown) => {
        if (stale) return;
        const failure = asApiError(caught);
        if (failure.status === 401) hardNavigate("/login");
        else setError(failure);
      },
    );
    return () => {
      stale = true;
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setError(null);
    setAttempt((value) => value + 1);
  }, []);

  return { user, error, retry };
}
