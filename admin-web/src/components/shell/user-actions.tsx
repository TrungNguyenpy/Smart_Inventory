"use client";

import { LogOut } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useSession } from "@/components/session/session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { asApiError } from "@/lib/api";
import { ROLE_LABELS } from "@/lib/auth";
import { listDraftForms, loadDraft } from "@/lib/draft-store";
import { countUnresolvedApprovals, isReplayForm } from "@/lib/stocktake-approve";
import { parseCountForm } from "@/lib/stocktake-count";

export function UserActions() {
  const { user, logout } = useSession();
  const [leaving, setLeaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unresolved, setUnresolved] = useState(false);
  const [pendingCounts, setPendingCounts] = useState(0);
  const [pendingApprovals, setPendingApprovals] = useState(0);

  function askOrLeave() {
    // Thông tin replay của lần duyệt đã thành công không phải bản nháp: không cảnh báo (vẫn bị xóa khi đăng xuất).
    const forms = listDraftForms(user.id).filter((form) => !isReplayForm(form));
    if (forms.length === 0) return void leave();
    setUnresolved(forms.some((form) => loadDraft(user.id, form)?.intent.unresolved));
    // Lần đếm kiểm kê chưa rõ kết quả: nêu riêng, vì đăng xuất xóa mã yêu cầu và thân đã gửi (không đối soát được nữa).
    setPendingCounts(forms.filter((form) => parseCountForm(form) !== null && loadDraft(user.id, form)?.intent.unresolved).length);
    setPendingApprovals(countUnresolvedApprovals(user.id));
    setConfirming(true);
  }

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
    <div className="flex flex-wrap items-center gap-2 sm:gap-3">
      {error && (
        <span role="alert" className="text-[13px] text-danger">
          {error}
        </span>
      )}
      <span aria-hidden="true" className="hidden size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-bold text-accent md:grid">{user.fullName.trim().slice(0, 1).toLocaleUpperCase("vi-VN") || "?"}</span>
      <span className="hidden max-w-40 truncate font-medium md:inline">{user.fullName}</span>
      <Badge tone="info">{ROLE_LABELS[user.role] ?? user.role}</Badge>
      <Link href="/account/password" className="whitespace-nowrap text-accent underline-offset-4 hover:underline">
        Đổi mật khẩu
      </Link>
      <Button loading={leaving} onClick={askOrLeave}>
        <LogOut aria-hidden="true" size={15} />
        Đăng xuất
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={unresolved ? "Còn lần ghi chưa rõ kết quả" : "Còn bản nháp chưa gửi"}
        description={
          unresolved
            ? `${pendingCounts > 0 ? `Còn ${pendingCounts} lần đếm kiểm kê chưa rõ kết quả. Hãy chọn Ở lại, mở đợt kiểm kê để kiểm tra và gửi lại trước khi đăng xuất. ` : ""}${pendingApprovals > 0 ? `Còn ${pendingApprovals} lần duyệt kiểm kê chưa rõ kết quả. Hãy chọn Ở lại, mở màn duyệt của đợt đó để kiểm tra và gửi lại trước khi đăng xuất. ` : ""}Đăng xuất sẽ xóa mã yêu cầu và nội dung đã gửi, không gửi lại an toàn được nữa. Nhập lại phiếu có thể bị trùng: hãy kiểm tra Chứng từ trước.`
            : "Đăng xuất sẽ xóa các bản nháp của bạn trên tab này."
        }
        cancelLabel={pendingCounts + pendingApprovals > 0 ? "Ở lại" : undefined}
        confirmLabel="Xóa nháp và đăng xuất"
        destructive
        pending={leaving}
        onConfirm={() => void leave()}
      />
    </div>
  );
}
