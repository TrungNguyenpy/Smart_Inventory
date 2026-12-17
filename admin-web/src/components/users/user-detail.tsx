"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { LinkButton, Notice, useNotice } from "@/components/form/form-parts";
import { UnknownOutcome, type Verification } from "@/components/form/unknown-outcome";
import { Facts } from "@/components/inventory/parts";
import { useSession } from "@/components/session/session-provider";
import { ErrorState, LoadingState } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ErrorAlert } from "@/components/ui/error-alert";
import { apiFetch, asApiError } from "@/lib/api";
import { ROLE_LABELS } from "@/lib/auth";
import { classifyFailure, refreshRoleOnForbidden } from "@/lib/form/failure";
import { formatDateTime } from "@/lib/format";
import type { ApiError } from "@/lib/problem";
import { applyUser, userKey, type UserRecord } from "@/lib/users";
import { ChangeRoleDialog, EditNameDialog, ResetPasswordDialog } from "./user-dialogs";

type Dialog = "name" | "role" | "toggle" | "reset" | null;

const DONE_TEXT = (target: boolean) => (target ? "Đã mở lại tài khoản." : "Đã khóa tài khoản.");

/** Mô tả đúng giới hạn của Backend (docs/42 F4, F6): khóa chặn request kế tiếp nhưng không thu hồi token. */
const LOCK_TEXT =
  "Mọi request tiếp theo của người này bị chặn ngay và họ không đăng nhập lại được. Khóa không thu hồi token đã cấp: phiên đang mở chỉ bị chặn ở request kế tiếp chứ không bị đóng chủ động, và dữ liệu đã tải trong tab của họ có thể còn hiện đến khi tải lại.";
const UNLOCK_TEXT =
  "Người này đăng nhập lại được. Lưu ý: token cũ chưa hết hạn sẽ dùng được trở lại (token sống tối đa 8 giờ theo cấu hình mặc định), kể cả token cấp trước khi khóa.";

export function UserDetail({ userId }: { userId: number }) {
  const { user: actor } = useSession();
  const client = useQueryClient();
  const router = useRouter();
  const { notice, setNotice } = useNotice();
  const busy = useRef(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [unknown, setUnknown] = useState<boolean | null>(null);
  const query = useQuery({ queryKey: userKey(userId), queryFn: ({ signal }) => apiFetch<UserRecord>(`/api/users/${userId}`, { signal }) });

  const back = (
    <Link href="/users" className="justify-self-start text-accent underline-offset-4 hover:underline">
      ← Người dùng
    </Link>
  );

  if (!query.data) {
    return (
      <div className="grid gap-3">
        {back}
        {query.error ? <ErrorState error={asApiError(query.error)} onRetry={() => void query.refetch()} /> : <LoadingState />}
      </div>
    );
  }

  const item = query.data;
  const self = item.id === actor.id;
  const close = () => setDialog(null);

  /** Khóa hoặc mở lại: thao tác cùng giá trị là no-op ở Backend nên đọc lại để kiểm tra rồi mới gửi lại. */
  async function toggle(target: boolean) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    setUnknown(null);
    setNotice(null);
    try {
      const updated = await apiFetch<UserRecord>(`/api/users/${userId}/${target ? "activate" : "deactivate"}`, { method: "POST", userId: actor.id });
      applyUser(client, updated, actor.id);
      setNotice(DONE_TEXT(target));
      close();
    } catch (caught) {
      const outcome = classifyFailure(caught);
      if (outcome === "rejected") {
        refreshRoleOnForbidden(client, caught);
        setError(asApiError(caught));
      } else if (outcome === "unknown") setUnknown(target);
      close();
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  async function verifyToggle(): Promise<Verification> {
    const target = unknown!;
    try {
      const current = await apiFetch<UserRecord>(`/api/users/${userId}`);
      client.setQueryData(userKey(userId), current);
      if (current.active === target) {
        setUnknown(null);
        setNotice(`${DONE_TEXT(target)} Xác nhận bằng cách đọc lại dữ liệu.`);
        return { message: "Đã thực hiện.", canResend: false };
      }
      return { message: `Tài khoản vẫn đang ${current.active ? "hoạt động" : "bị khóa"}: thay đổi chưa được ghi. Có thể gửi lại.`, canResend: true };
    } catch (caught) {
      refreshRoleOnForbidden(client, caught);
      throw caught;
    }
  }

  function done(message: string) {
    setNotice(message);
    close();
  }

  const act = pending || unknown !== null;

  return (
    <div className="grid gap-3">
      {back}
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">
          {item.username}
          {self && <span className="ml-1 font-normal text-muted">(bạn)</span>}
        </h1>
        {item.active ? <Badge tone="success">Đang hoạt động</Badge> : <Badge>Đã khóa</Badge>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={act} onClick={() => setDialog("name")}>
          Sửa họ tên
        </Button>
        <Button disabled={act} onClick={() => setDialog("role")}>
          Đổi vai trò
        </Button>
        {!self && (
          <Button disabled={act} onClick={() => setDialog("toggle")}>
            {item.active ? "Khóa tài khoản" : "Mở lại tài khoản"}
          </Button>
        )}
        {!self && (
          <Button disabled={act} onClick={() => setDialog("reset")}>
            Đặt lại mật khẩu
          </Button>
        )}
        {self && <LinkButton href="/account/password" variant="secondary">Đổi mật khẩu của bạn</LinkButton>}
      </div>
      {self && <p className="text-[13px] text-muted">Bạn không thể tự khóa tài khoản của mình ở đây, và mật khẩu của chính bạn đổi ở trang Đổi mật khẩu.</p>}
      {notice && <Notice>{notice}</Notice>}
      {query.error && <ErrorState error={asApiError(query.error)} onRetry={() => void query.refetch()} />}
      {error && <ErrorAlert error={error} />}
      {unknown !== null && <UnknownOutcome verify={verifyToggle} onResend={() => void toggle(unknown)} />}
      <Facts
        label="Thông tin người dùng"
        items={[
          ["Tên đăng nhập", item.username],
          ["Họ tên", item.fullName],
          ["Vai trò", ROLE_LABELS[item.role]],
          ["Trạng thái", item.active ? "Đang hoạt động" : "Đã khóa"],
          ["Ngày tạo", formatDateTime(item.createdAt)],
        ]}
      />

      {dialog === "name" && <EditNameDialog user={item} actorId={actor.id} onClose={close} onDone={done} />}
      {dialog === "role" && (
        <ChangeRoleDialog
          user={item}
          actorId={actor.id}
          onClose={close}
          onDone={(message, leave) => {
            if (leave) router.replace("/");
            else done(message);
          }}
        />
      )}
      {dialog === "reset" && <ResetPasswordDialog user={item} actorId={actor.id} onClose={close} onDone={done} />}
      <ConfirmDialog
        open={dialog === "toggle"}
        onOpenChange={(open) => (open ? undefined : close())}
        title={item.active ? `Khóa tài khoản ${item.username}?` : `Mở lại tài khoản ${item.username}?`}
        description={item.active ? LOCK_TEXT : UNLOCK_TEXT}
        confirmLabel={item.active ? "Khóa tài khoản" : "Mở lại tài khoản"}
        destructive={item.active}
        pending={pending}
        onConfirm={() => void toggle(!item.active)}
      />
    </div>
  );
}
