"use client";

import Link from "next/link";
import { useState } from "react";
import { useSession } from "@/components/session/session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { asApiError } from "@/lib/api";
import { ROLE_LABELS } from "@/lib/auth";
import { listDraftForms } from "@/lib/draft-store";

export function UserActions() {
  const { user, logout } = useSession();
  const [leaving, setLeaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function leave() {
    setLeaving(true);
    setError(null);
    try {
      await logout();
    } catch (caught) {
      setError(asApiError(caught).detail);
      setLeaving(false);
      setConfirming(false);
    }
  }

  return (
    <div className="flex items-center gap-3">
      {error && (
        <span role="alert" className="text-[13px] text-danger">
          {error}
        </span>
      )}
      <span className="hidden max-w-48 truncate font-medium md:inline">{user.fullName}</span>
      <Badge tone="info">{ROLE_LABELS[user.role] ?? user.role}</Badge>
      <Link href="/account/password" className="whitespace-nowrap text-accent underline-offset-4 hover:underline">
        Đổi mật khẩu
      </Link>
      <Button loading={leaving} onClick={() => (listDraftForms(user.id).length > 0 ? setConfirming(true) : void leave())}>
        Đăng xuất
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Còn bản nháp chưa gửi"
        description="Đăng xuất sẽ xóa các bản nháp của bạn trên tab này."
        confirmLabel="Xóa nháp và đăng xuất"
        destructive
        pending={leaving}
        onConfirm={() => void leave()}
      />
    </div>
  );
}
