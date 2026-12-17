"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { UnknownOutcome, type Verification } from "@/components/form/unknown-outcome";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ErrorAlert } from "@/components/ui/error-alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { apiFetch } from "@/lib/api";
import { ROLE_LABELS, type CurrentUser, type Role } from "@/lib/auth";
import { classifyFailure, refreshRoleOnForbidden, splitErrors } from "@/lib/form/failure";
import type { ApiError } from "@/lib/problem";
import { applyUser, fullNameProblem, passwordProblem, USER_LISTS_KEY, userKey, USERS_KEY, type UserRecord } from "@/lib/users";

type Base = {
  user: UserRecord;
  /** ID của OWNER đang thao tác. */
  actorId: number;
  onClose: () => void;
};

const WARNING = "rounded-panel border border-warning bg-warning-soft px-3 py-2 text-[13px]";

/** Đọc lại chi tiết để kiểm tra lần gửi chưa rõ kết quả. 403 (đã mất quyền) thì làm mới `me` rồi báo lỗi như thường. */
async function readUser(client: ReturnType<typeof useQueryClient>, id: number): Promise<UserRecord> {
  try {
    return await apiFetch<UserRecord>(`/api/users/${id}`);
  } catch (caught) {
    refreshRoleOnForbidden(client, caught);
    throw caught;
  }
}

// ---------------------------------------------------------------- sửa họ tên

export function EditNameDialog({ user, actorId, onClose, onDone }: Base & { onDone: (message: string) => void }) {
  const client = useQueryClient();
  const busy = useRef(false);
  const [text, setText] = useState(user.fullName);
  const [error, setError] = useState<string | undefined>();
  const [general, setGeneral] = useState<ApiError | null>(null);
  const [pending, setPending] = useState(false);
  const [unknown, setUnknown] = useState<string | null>(null);
  const locked = pending || unknown !== null;

  async function send(fullName: string) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setGeneral(null);
    setUnknown(null);
    try {
      const saved = await apiFetch<UserRecord>(`/api/users/${user.id}`, { method: "PATCH", json: { fullName }, userId: actorId });
      applyUser(client, saved, actorId);
      onDone("Đã lưu họ tên.");
    } catch (caught) {
      const outcome = classifyFailure(caught);
      if (outcome === "unknown") setUnknown(fullName);
      else if (outcome === "rejected") {
        refreshRoleOnForbidden(client, caught);
        const { byField, general: rest } = splitErrors(caught, ["fullName"]);
        setError(byField.fullName);
        setGeneral(rest);
      }
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  function submit() {
    if (locked) return;
    const problem = fullNameProblem(text);
    setError(problem ?? undefined);
    if (problem) return;
    if (text.trim() === user.fullName) return onClose();
    void send(text.trim());
  }

  async function verify(): Promise<Verification> {
    const sent = unknown!;
    const current = await readUser(client, user.id);
    if (current.fullName === sent) {
      applyUser(client, current, actorId);
      onDone("Đã lưu họ tên (xác nhận bằng cách đọc lại dữ liệu).");
      return { message: "Đã lưu.", canResend: false };
    }
    client.setQueryData(userKey(user.id), current);
    return { message: "Họ tên hiện tại khác nội dung đã gửi, nên lần gửi trước chưa được ghi (hoặc đã bị thay đổi sau đó). Có thể gửi lại.", canResend: true };
  }

  return (
    <Dialog open onOpenChange={(next) => (!next && !pending ? onClose() : undefined)} title="Sửa họ tên" description={`Tài khoản ${user.username}. Tên đăng nhập không đổi được.`} dismissible={!locked}>
      <form
        noValidate
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Field label="Họ tên" hint="Bắt buộc, tối đa 100 ký tự." error={error}>
          {(control) => (
            <Input
              {...control}
              value={text}
              disabled={locked}
              autoComplete="off"
              onChange={(event) => {
                setText(event.target.value);
                setError(undefined);
              }}
            />
          )}
        </Field>
        {general && <ErrorAlert error={general} />}
        {unknown !== null && <UnknownOutcome verify={verify} onResend={() => void send(unknown)} />}
        <div className="flex justify-end gap-2">
          <Button disabled={pending} onClick={onClose}>
            Hủy
          </Button>
          <Button type="submit" variant="primary" loading={pending} disabled={locked}>
            Lưu
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------- đổi vai trò

type RoleProps = Base & {
  /** `leave` bật khi OWNER vừa tự hạ quyền: không còn quyền ở trang này, phải rời đi. */
  onDone: (message: string, leave: boolean) => void;
};

export function ChangeRoleDialog({ user, actorId, onClose, onDone }: RoleProps) {
  const client = useQueryClient();
  const busy = useRef(false);
  const self = user.id === actorId;
  const [role, setRole] = useState<Role | "">("");
  const [typed, setTyped] = useState("");
  const [step, setStep] = useState<"form" | "confirm">("form");
  const [error, setError] = useState<string | undefined>();
  const [general, setGeneral] = useState<ApiError | null>(null);
  const [pending, setPending] = useState(false);
  const [unknown, setUnknown] = useState<Role | null>(null);
  const locked = pending || unknown !== null;
  const options = (Object.keys(ROLE_LABELS) as Role[]).filter((item) => item !== user.role);
  const typedOk = !self || typed.trim().toLowerCase() === user.username;

  function toConfirm() {
    if (role === "") return setError("Chọn vai trò mới");
    setError(undefined);
    setGeneral(null);
    setStep("confirm");
  }

  /** Kết quả đã chắc chắn (ghi thành công hoặc đọc lại thấy đã ghi). */
  function finished(target: Role, record: UserRecord | null) {
    if (self) {
      // Không còn quyền đọc `/api/users`: bỏ request đang bay, không tải lại, chỉ làm mới `me` (vai trò mới → bỏ dữ liệu theo quyền cũ).
      void client.cancelQueries({ queryKey: USERS_KEY });
      if (record) client.setQueryData(userKey(record.id), record);
      void client.invalidateQueries({ queryKey: USER_LISTS_KEY, refetchType: "none" });
      void client.invalidateQueries({ queryKey: ["me"] });
      onDone(`Đã đổi vai trò của bạn thành ${ROLE_LABELS[target]}.`, true);
      return;
    }
    if (record) applyUser(client, record, actorId);
    onDone(`Đã đổi vai trò của ${user.username} thành ${ROLE_LABELS[target]}.`, false);
  }

  async function send(target: Role) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setGeneral(null);
    setUnknown(null);
    try {
      const saved = await apiFetch<UserRecord>(`/api/users/${user.id}/role`, { method: "PUT", json: { role: target }, userId: actorId });
      finished(target, saved);
    } catch (caught) {
      const outcome = classifyFailure(caught);
      if (outcome === "unknown") {
        setUnknown(target);
        setStep("form");
      } else if (outcome === "rejected") {
        refreshRoleOnForbidden(client, caught);
        const { byField, general: rest } = splitErrors(caught, ["role"]);
        setError(byField.role);
        setGeneral(rest);
        setStep("form");
      }
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  /**
   * Tự hạ quyền mà mất phản hồi: sau khi ghi, OWNER cũ không còn đọc được `/api/users/{id}` (403), nên kiểm tra bằng `me`
   * (vai trò hiện tại của chính mình) và cập nhật cache `me` để dữ liệu theo quyền cũ bị loại.
   */
  async function verifySelf(target: Role): Promise<Verification> {
    const me = await apiFetch<CurrentUser>("/api/auth/me");
    client.setQueryData(["me"], me);
    if (me.role === target) {
      finished(target, null);
      return { message: "Vai trò của bạn đã đổi (xác nhận bằng cách đọc lại tài khoản). Đang rời trang.", canResend: false };
    }
    if (me.role === user.role) return { message: `Vai trò của bạn vẫn là ${ROLE_LABELS[me.role]}: lần gửi trước chưa được ghi. Có thể gửi lại.`, canResend: true };
    return { message: `Vai trò hiện tại của bạn là ${ROLE_LABELS[me.role]}, khác cả vai trò cũ và vai trò bạn định đặt. Có thể người khác vừa đổi; không gửi lại.`, canResend: false };
  }

  async function verifyOther(target: Role): Promise<Verification> {
    const current = await readUser(client, user.id);
    if (current.role === target) {
      finished(target, current);
      return { message: "Đã đổi vai trò (xác nhận bằng cách đọc lại dữ liệu).", canResend: false };
    }
    client.setQueryData(userKey(user.id), current);
    return { message: `Vai trò hiện tại là ${ROLE_LABELS[current.role]}: thay đổi chưa được ghi. Có thể gửi lại.`, canResend: true };
  }

  const verify = () => (self ? verifySelf(unknown!) : verifyOther(unknown!));
  const target = role === "" ? null : role;

  return (
    <Dialog
      open
      onOpenChange={(next) => (!next && !pending ? onClose() : undefined)}
      title={step === "form" ? "Đổi vai trò" : "Xác nhận đổi vai trò"}
      description={step === "form" ? `Tài khoản ${user.username}, hiện là ${ROLE_LABELS[user.role]}.` : "Kiểm tra kỹ trước khi đổi."}
      dismissible={!locked}
    >
      {step === "form" || target === null ? (
        <form
          noValidate
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!locked) toConfirm();
          }}
        >
          <Field label="Vai trò mới" error={error}>
            {(control) => (
              <Select
                {...control}
                value={role}
                disabled={locked}
                onChange={(event) => {
                  setRole(event.target.value as Role | "");
                  setError(undefined);
                }}
              >
                <option value="">— Chọn vai trò mới —</option>
                {options.map((item) => (
                  <option key={item} value={item}>
                    {ROLE_LABELS[item]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {general && <ErrorAlert error={general} />}
          {unknown && <UnknownOutcome verify={verify} onResend={() => {
                setUnknown(null);
                setStep("confirm");
              }} resendLabel="Gửi lại (xác nhận lại)" />}
          <div className="flex justify-end gap-2">
            <Button disabled={pending} onClick={onClose}>
              Hủy
            </Button>
            <Button type="submit" variant="primary" disabled={locked}>
              Tiếp tục
            </Button>
          </div>
        </form>
      ) : (
        <div className="grid gap-3">
          <p className="font-medium">
            {user.username}: {ROLE_LABELS[user.role]} → {ROLE_LABELS[target]}
          </p>
          <p className={WARNING}>
            Vai trò đọc lại ở mỗi request nên có hiệu lực ngay ở request kế tiếp của người này. Dữ liệu họ đã tải trong tab đang mở có thể còn hiện đến khi họ tải lại trang.
          </p>
          {self && (
            <div className="grid gap-2 rounded-panel border border-danger px-3 py-2">
              <p role="alert" className="text-[13px]">
                Bạn đang hạ quyền của chính mình. Sau khi đổi bạn mất quyền quản lý người dùng ngay và bị chuyển về Tổng quan. Chỉ OWNER khác (nếu có) mới đổi lại được.
              </p>
              <Field label={`Gõ lại tên đăng nhập của bạn (${user.username}) để xác nhận`}>
                {(control) => <Input {...control} value={typed} autoComplete="off" onChange={(event) => setTyped(event.target.value)} />}
              </Field>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button disabled={pending} onClick={() => setStep("form")}>
              Quay lại
            </Button>
            <Button variant={self ? "danger" : "primary"} loading={pending} disabled={!typedOk} onClick={() => void send(target)}>
              Đổi vai trò
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

// ---------------------------------------------------------------- đặt lại mật khẩu

export function ResetPasswordDialog({ user, actorId, onClose, onDone }: Base & { onDone: (message: string) => void }) {
  const client = useQueryClient();
  const busy = useRef(false);
  // Mật khẩu chỉ nằm trong state của hộp thoại này; hộp thoại đóng là bỏ. Không vào nháp, storage, URL hay cache.
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const [step, setStep] = useState<"form" | "confirm">("form");
  const [general, setGeneral] = useState<ApiError | null>(null);
  const [pending, setPending] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const [retrying, setRetrying] = useState(false);

  function toConfirm() {
    const found = { password: passwordProblem(password, user.username) ?? undefined, confirm: confirm !== password ? "Hai lần nhập mật khẩu chưa giống nhau" : undefined };
    setErrors(found);
    setGeneral(null);
    if (!found.password && !found.confirm) setStep("confirm");
  }

  async function send() {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setGeneral(null);
    setUnknown(false);
    try {
      await apiFetch<void>(`/api/users/${user.id}/reset-password`, { method: "POST", json: { newPassword: password }, userId: actorId });
      setPassword("");
      setConfirm("");
      onDone(`Đã đặt lại mật khẩu của ${user.username}.`);
    } catch (caught) {
      const outcome = classifyFailure(caught);
      if (outcome === "unknown") {
        setUnknown(true);
        setRetrying(false);
        setStep("form");
      } else if (outcome === "rejected") {
        refreshRoleOnForbidden(client, caught);
        const { byField, general: rest } = splitErrors(caught, ["newPassword"]);
        setErrors({ password: byField.newPassword });
        setGeneral(rest);
        setStep("form");
      }
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  const locked = pending || unknown;

  return (
    <Dialog
      open
      onOpenChange={(next) => (!next && !pending ? onClose() : undefined)}
      title={step === "form" ? "Đặt lại mật khẩu" : "Xác nhận đặt lại mật khẩu"}
      description={`Tài khoản ${user.username}${user.fullName ? ` (${user.fullName})` : ""}.`}
      dismissible={!locked}
    >
      {step === "form" ? (
        <form
          noValidate
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!locked) toConfirm();
          }}
        >
          <Field label="Mật khẩu mới" hint="Ít nhất 12 ký tự, tối đa 72 byte UTF-8, khác tên đăng nhập. Không tự cắt khoảng trắng." error={errors.password}>
            {(control) => (
              <Input
                {...control}
                type="password"
                value={password}
                disabled={locked}
                autoComplete="new-password"
                onChange={(event) => {
                  setPassword(event.target.value);
                  setErrors((current) => ({ ...current, password: undefined }));
                }}
              />
            )}
          </Field>
          <Field label="Nhập lại mật khẩu mới" error={errors.confirm}>
            {(control) => (
              <Input
                {...control}
                type="password"
                value={confirm}
                disabled={locked}
                autoComplete="new-password"
                onChange={(event) => {
                  setConfirm(event.target.value);
                  setErrors((current) => ({ ...current, confirm: undefined }));
                }}
              />
            )}
          </Field>
          {general && <ErrorAlert error={general} />}
          {unknown && (
            <div role="alert" className="grid gap-2 rounded-panel border border-warning bg-warning-soft px-3 py-2 text-[13px]">
              <p className="font-medium text-warning">Chưa biết mật khẩu đã được đặt lại hay chưa</p>
              <p>
                Mất kết nối hoặc máy chủ không trả lời đúng lúc. Hệ thống không có cách đọc lại để kiểm tra việc này. Có thể gửi lại thủ công sau khi xác nhận, nhưng đây không phải thao tác lặp lại an toàn tuyệt đối: mỗi lần gửi có thể tạo thêm một lần băm
                mật khẩu và một dòng nhật ký. Mật khẩu sau cùng là mật khẩu bạn vừa nhập.
              </p>
              <div>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    setUnknown(false);
                    setRetrying(true);
                    setStep("confirm");
                  }}
                >
                  Gửi lại (xác nhận lại)
                </Button>
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button disabled={pending} onClick={onClose}>
              Hủy
            </Button>
            <Button type="submit" variant="primary" disabled={locked}>
              Tiếp tục
            </Button>
          </div>
        </form>
      ) : (
        <div className="grid gap-3">
          <p className={WARNING}>
            Mật khẩu cũ không còn dùng để đăng nhập được. Phiên đang mở của người này không bị đóng: token đã cấp vẫn dùng được đến khi hết hạn (mặc định 8 giờ). Muốn chặn ngay hãy khóa tài khoản; mở lại sau đó sẽ làm token chưa hết hạn dùng được trở lại.
          </p>
          <p className="text-[13px] text-muted">Mật khẩu mới không hiển thị lại. Hãy chuyển cho người dùng qua kênh an toàn.</p>
          {retrying && (
            <p role="alert" className="rounded-panel border border-danger px-3 py-2 text-[13px]">
              Lần gửi trước chưa rõ kết quả. Gửi lại có thể tạo thêm một lần đặt lại và một dòng nhật ký.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button disabled={pending} onClick={() => setStep("form")}>
              Quay lại
            </Button>
            <Button variant="primary" loading={pending} onClick={() => void send()}>
              {retrying ? "Xác nhận gửi lại" : "Đặt lại mật khẩu"}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
