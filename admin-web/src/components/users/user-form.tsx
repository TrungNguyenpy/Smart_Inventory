"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { LeaveDialog } from "@/components/form/form-parts";
import { UnknownOutcome, type Verification } from "@/components/form/unknown-outcome";
import { useSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ErrorAlert } from "@/components/ui/error-alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { apiFetch } from "@/lib/api";
import { ROLE_LABELS, type Role } from "@/lib/auth";
import { classifyFailure, refreshRoleOnForbidden, splitErrors } from "@/lib/form/failure";
import { formatDateTime } from "@/lib/format";
import type { ApiError } from "@/lib/problem";
import { useFormDraft } from "@/lib/use-form-draft";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { findUserNamed, fullNameProblem, normalizeUsername, passwordProblem, USER_LISTS_KEY, userKey, USERNAME_MESSAGE, USERNAME_PATTERN, type UserRecord } from "@/lib/users";

const FIELDS = ["username", "fullName", "role", "password"] as const;
type FieldName = (typeof FIELDS)[number] | "confirm";
type Errors = Partial<Record<FieldName, string>>;

/** Mật khẩu chỉ nằm ở `Values` (bộ nhớ của form đang mở). `Draft` là phần duy nhất được lưu vào nháp. */
type Values = { username: string; fullName: string; role: Role | ""; password: string; confirm: string };
type Draft = Pick<Values, "username" | "fullName" | "role">;

const EMPTY_VALUES: Values = { username: "", fullName: "", role: "", password: "", confirm: "" };
const ROLES = Object.keys(ROLE_LABELS) as Role[];

function validate(values: Values): Errors {
  const errors: Errors = {};
  const username = normalizeUsername(values.username);
  if (username === "") errors.username = "Nhập tên đăng nhập";
  else if (!USERNAME_PATTERN.test(username)) errors.username = USERNAME_MESSAGE;
  const name = fullNameProblem(values.fullName);
  if (name) errors.fullName = name;
  if (values.role === "") errors.role = "Chọn vai trò";
  const password = passwordProblem(values.password, username);
  if (password) errors.password = password;
  if (values.confirm !== values.password) errors.confirm = "Hai lần nhập mật khẩu chưa giống nhau";
  return errors;
}

/** Tạo người dùng (docs/49). Mật khẩu không vào nháp, storage, URL, cache; gửi bằng `apiFetch` trực tiếp. */
export function UserForm() {
  const { user } = useSession();
  const client = useQueryClient();
  const router = useRouter();
  const draft = useFormDraft<Draft>(user.id, "user-new");
  const formRef = useRef<HTMLFormElement>(null);
  const busy = useRef(false);

  const [restored] = useState(() => draft.load());
  const [restoredAt, setRestoredAt] = useState<string | null>(restored?.savedAt ?? null);
  const [values, setValues] = useState<Values>(() => ({ ...EMPTY_VALUES, ...restored?.data }));
  const [errors, setErrors] = useState<Errors>({});
  const [general, setGeneral] = useState<ApiError | null>(null);
  const [focusSignal, setFocusSignal] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [unknown, setUnknown] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);

  const username = normalizeUsername(values.username);
  const dirty = Object.values(values).some((value) => value !== "");
  const unsaved = useUnsavedChanges(dirty && !done);
  const locked = submitting || done || (unknown !== null && !verified);

  useEffect(() => {
    if (focusSignal > 0) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [focusSignal]);

  function update(field: keyof Values, value: string) {
    const next = { ...values, [field]: value } as Values;
    setValues(next);
    setErrors((current) => ({ ...current, [field]: undefined }));
    if (field === "password") setErrors((current) => ({ ...current, confirm: undefined }));
    if (field !== "password" && field !== "confirm") {
      const saved: Draft = { username: next.username, fullName: next.fullName, role: next.role };
      if (saved.username.trim() !== "" || saved.fullName.trim() !== "" || saved.role !== "") draft.save(saved);
      else draft.clear();
    }
  }

  function discardDraft() {
    draft.clear();
    setRestoredAt(null);
    setValues(EMPTY_VALUES);
    setErrors({});
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || busy.current) return;
    const found = validate(values);
    setErrors(found);
    setGeneral(null);
    if (Object.keys(found).length > 0) return setFocusSignal((count) => count + 1);
    setConfirming(true);
  }

  async function send() {
    if (busy.current) return;
    busy.current = true;
    setSubmitting(true);
    setGeneral(null);
    setUnknown(null);
    try {
      const saved = await apiFetch<UserRecord>("/api/users", {
        method: "POST",
        json: { username, fullName: values.fullName.trim(), role: values.role, password: values.password },
        userId: user.id,
      });
      setDone(true);
      unsaved.markSaved();
      draft.clear();
      setValues(EMPTY_VALUES); // Xóa mật khẩu khỏi bộ nhớ của form.
      client.setQueryData(userKey(saved.id), saved);
      void client.invalidateQueries({ queryKey: USER_LISTS_KEY });
      setConfirming(false);
      router.push(`/users/${saved.id}?notice=created`);
    } catch (caught) {
      setConfirming(false);
      const outcome = classifyFailure(caught);
      if (outcome === "unknown") {
        setUnknown(username);
        setVerified(false);
      } else if (outcome === "rejected") {
        refreshRoleOnForbidden(client, caught);
        const { byField, general: rest } = splitErrors(caught, FIELDS, {
          code: "USERNAME_TAKEN",
          field: "username",
          message: "Tên đăng nhập này đã được dùng. Có thể do người khác tạo hoặc do lần gửi trước; chưa thể kết luận đó là tài khoản của bạn.",
        });
        setErrors(byField);
        setGeneral(rest);
        setFocusSignal((count) => count + 1);
      }
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
  }

  /** Không có "gửi lại không kiểm tra". Tìm theo tên đăng nhập chỉ cho biết tên đã có, không chứng minh ai tạo. */
  async function verify(): Promise<Verification> {
    try {
      const found = await findUserNamed(unknown!);
      setVerified(true);
      if (found) {
        return {
          message: `Đã có tài khoản "${found.username}" (${ROLE_LABELS[found.role]}, ${found.active ? "đang hoạt động" : "đã khóa"}, tạo lúc ${formatDateTime(found.createdAt)}). Chưa thể kết luận đó là lần gửi trước của bạn hay do người khác tạo. Mở bản ghi để đối chiếu, hoặc đổi tên đăng nhập khác rồi tạo.`,
          canResend: false,
          link: { href: `/users/${found.id}`, label: "Mở bản ghi" },
        };
      }
      return { message: "Chưa thấy tài khoản tên này. Có thể gửi lại (sẽ phải xác nhận lại).", canResend: true };
    } catch (caught) {
      refreshRoleOnForbidden(client, caught);
      throw caught;
    }
  }

  return (
    <div className="grid max-w-xl gap-3">
      <h1 className="text-xl font-semibold">Thêm người dùng</h1>
      {restoredAt && (
        <p role="status" className="flex flex-wrap items-center gap-2 rounded-panel bg-accent-soft px-3 py-2 text-[13px]">
          Đã khôi phục bản nháp lúc {formatDateTime(restoredAt)} (không gồm mật khẩu).
          <Button size="sm" variant="ghost" disabled={locked} onClick={discardDraft}>
            Bỏ nháp
          </Button>
        </p>
      )}
      <form ref={formRef} noValidate onSubmit={onSubmit} aria-busy={submitting || undefined} className="grid gap-3">
        <Field
          label="Tên đăng nhập"
          hint={username !== "" && values.username !== username ? `Sẽ lưu là: ${username}` : "Không đổi được sau khi tạo. Tự bỏ khoảng trắng đầu cuối và đổi sang chữ thường."}
          error={errors.username}
        >
          {(control) => <Input {...control} value={values.username} disabled={locked} autoComplete="off" onChange={(event) => update("username", event.target.value)} />}
        </Field>
        <Field label="Họ tên" hint="Bắt buộc, tối đa 100 ký tự." error={errors.fullName}>
          {(control) => <Input {...control} value={values.fullName} disabled={locked} autoComplete="off" onChange={(event) => update("fullName", event.target.value)} />}
        </Field>
        <Field label="Vai trò" error={errors.role}>
          {(control) => (
            <Select {...control} value={values.role} disabled={locked} onChange={(event) => update("role", event.target.value)}>
              <option value="">— Chọn vai trò —</option>
              {ROLES.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Mật khẩu" hint="Ít nhất 12 ký tự, tối đa 72 byte UTF-8, khác tên đăng nhập. Hệ thống không cắt khoảng trắng và không hiển thị lại mật khẩu." error={errors.password}>
          {(control) => <Input {...control} type="password" value={values.password} disabled={locked} autoComplete="new-password" onChange={(event) => update("password", event.target.value)} />}
        </Field>
        <Field label="Nhập lại mật khẩu" error={errors.confirm}>
          {(control) => <Input {...control} type="password" value={values.confirm} disabled={locked} autoComplete="new-password" onChange={(event) => update("confirm", event.target.value)} />}
        </Field>
        {general && <ErrorAlert error={general} />}
        {unknown && <UnknownOutcome verify={verify} />}
        <div className="flex items-center gap-2">
          <Button type="submit" variant="primary" loading={submitting} disabled={locked}>
            {unknown ? "Gửi lại" : "Tiếp tục"}
          </Button>
          <Button disabled={submitting} onClick={() => unsaved.requestLeave("/users")}>
            Hủy
          </Button>
        </div>
      </form>

      <Dialog
        open={confirming}
        onOpenChange={(next) => (!next && !submitting ? setConfirming(false) : undefined)}
        title="Xác nhận tạo người dùng"
        description="Kiểm tra kỹ trước khi tạo."
        dismissible={!submitting}
      >
        <div className="grid gap-3">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            <dt className="text-muted">Tên đăng nhập</dt>
            <dd className="font-medium">{username}</dd>
            <dt className="text-muted">Họ tên</dt>
            <dd>{values.fullName.trim()}</dd>
            <dt className="text-muted">Vai trò</dt>
            <dd className="font-medium">{values.role === "" ? "" : ROLE_LABELS[values.role]}</dd>
          </dl>
          <p role="alert" className="rounded-panel border border-warning bg-warning-soft px-3 py-2 text-[13px]">
            Tên đăng nhập không đổi được sau khi tạo và tài khoản không xóa được (chỉ khóa được).
          </p>
          {values.role === "OWNER" && (
            <p role="alert" className="rounded-panel border border-danger px-3 py-2 text-[13px]">
              Chủ sở hữu (OWNER) có toàn quyền, gồm quản lý người dùng. Chỉ cấp cho người thật sự cần.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button disabled={submitting} onClick={() => setConfirming(false)}>
              Quay lại
            </Button>
            <Button variant="primary" loading={submitting} onClick={() => void send()}>
              Tạo người dùng
            </Button>
          </div>
        </div>
      </Dialog>
      <LeaveDialog pending={unsaved.pending} onStay={unsaved.stay} onLeave={unsaved.leave} />
    </div>
  );
}
