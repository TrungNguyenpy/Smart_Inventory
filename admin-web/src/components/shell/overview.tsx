"use client";

import { useSession } from "@/components/session/session-provider";
import { ROLE_LABELS } from "@/lib/auth";

export function Overview() {
  const { user } = useSession();
  return (
    <div className="max-w-xl">
      <h1 className="text-xl font-semibold">Tổng quan</h1>
      <p className="mt-2">
        {user.fullName} ({user.username}), vai trò {ROLE_LABELS[user.role] ?? user.role}.
      </p>
      <p className="mt-1 text-muted">Các chức năng kho được mở dần theo từng đợt. Mục mờ trong menu là chưa triển khai.</p>
    </div>
  );
}
