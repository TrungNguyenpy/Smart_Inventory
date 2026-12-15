"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ConcurrencyDialog, type Conflict } from "@/components/form/concurrency-dialog";
import { LeaveDialog } from "@/components/form/form-parts";
import { UnknownOutcome, type Verification } from "@/components/form/unknown-outcome";
import { useSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ErrorAlert } from "@/components/ui/error-alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { apiFetch, asApiError } from "@/lib/api";
import { applySupplier, findSuppliersNamed, samePayload, toPayload, type Supplier, type SupplierPayload } from "@/lib/catalog";
import { classifyFailure, refreshRoleOnForbidden, splitErrors } from "@/lib/form/failure";
import { parseOptionalInteger } from "@/lib/form/text";
import { formatDateTime } from "@/lib/format";
import type { ApiError } from "@/lib/problem";
import { useFormDraft } from "@/lib/use-form-draft";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";

const NAME_MAX = 100;
const FIELDS = ["name", "leadTimeDays"] as const;
type Values = { name: string; leadTimeDays: string };
type Errors = Partial<Record<(typeof FIELDS)[number], string>>;

const toValues = (supplier: Supplier | null): Values => ({ name: supplier?.name ?? "", leadTimeDays: supplier?.leadTimeDays == null ? "" : String(supplier.leadTimeDays) });
const sameText = (a: Values, b: Values) => a.name.trim() === b.name.trim() && a.leadTimeDays.trim() === b.leadTimeDays.trim();
const show = (value: number | null) => (value === null ? "(trống)" : String(value));

/** Kiểm tra ở trình duyệt chỉ để người dùng sửa sớm; Backend vẫn kiểm lại (docs/43 mục 3.2). */
function validate(values: Values): { ok: true; payload: SupplierPayload } | { ok: false; errors: Errors } {
  const errors: Errors = {};
  const name = values.name.trim();
  if (name === "") errors.name = "Nhập tên nhà cung cấp";
  else if (name.length > NAME_MAX) errors.name = `Tối đa ${NAME_MAX} ký tự`;
  const lead = parseOptionalInteger(values.leadTimeDays);
  if (!lead.ok) errors.leadTimeDays = lead.message;
  if (errors.name || errors.leadTimeDays || !lead.ok) return { ok: false, errors };
  return { ok: true, payload: { name, leadTimeDays: lead.value } };
}

function conflictsOf(payload: SupplierPayload, current: Supplier): Conflict[] {
  const list: Conflict[] = [];
  if (payload.name !== current.name) list.push({ label: "Tên", yours: payload.name, current: current.name });
  if (payload.leadTimeDays !== current.leadTimeDays) list.push({ label: "Thời gian giao (ngày)", yours: show(payload.leadTimeDays), current: show(current.leadTimeDays) });
  return list;
}

type ConflictState = { current: Supplier; payload: SupplierPayload; conflicts: Conflict[] };

/** Tạo (không có `supplier`) hoặc sửa (có `supplier`, đọc từ chi tiết, không từ dòng danh sách). */
export function SupplierForm({ supplier }: { supplier?: Supplier }) {
  const edit = supplier !== undefined;
  const { user } = useSession();
  const client = useQueryClient();
  const router = useRouter();
  const draft = useFormDraft<Values>(user.id, "supplier-new");
  const formRef = useRef<HTMLFormElement>(null);
  const busy = useRef(false);

  const [restored] = useState(() => (edit ? null : draft.load()));
  const [restoredAt, setRestoredAt] = useState<string | null>(restored?.savedAt ?? null);
  const [values, setValues] = useState<Values>(() => restored?.data ?? toValues(supplier ?? null));
  const [baseline, setBaseline] = useState<Supplier | null>(supplier ?? null);
  const [errors, setErrors] = useState<Errors>({});
  const [general, setGeneral] = useState<ApiError | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [focusSignal, setFocusSignal] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [unknown, setUnknown] = useState<SupplierPayload | null>(null);
  const [verified, setVerified] = useState(false);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [confirmClear, setConfirmClear] = useState<SupplierPayload | null>(null);
  const [nameHint, setNameHint] = useState<string | null>(null);

  const dirty = edit ? !sameText(values, toValues(baseline)) : values.name.trim() !== "" || values.leadTimeDays.trim() !== "";
  const unsaved = useUnsavedChanges(dirty && !done);
  // Khóa tên và mọi ô trong lúc có lần gửi chưa rõ kết quả, cho tới khi đọc lại xong (docs/43 mục 6).
  const locked = submitting || done || (unknown !== null && !verified);
  const back = edit ? `/suppliers/${supplier.id}` : "/suppliers";

  useEffect(() => {
    if (focusSignal > 0) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [focusSignal]);

  function update(field: keyof Values, value: string) {
    const next = { ...values, [field]: value };
    setValues(next);
    setErrors((current) => ({ ...current, [field]: undefined }));
    if (field === "name") setNameHint(null);
    if (!edit) {
      if (next.name.trim() !== "" || next.leadTimeDays.trim() !== "") draft.save(next);
      else draft.clear();
    }
  }

  function discardDraft() {
    draft.clear();
    setRestoredAt(null);
    setValues(toValues(null));
    setErrors({});
  }

  /** Gợi ý không chặn: Backend coi "Công ty A" và "công ty a" là hai tên khác nhau (docs/42 F7). */
  async function checkName() {
    const name = values.name.trim();
    if (name === "" || name.length > NAME_MAX) return;
    try {
      const { exact, similar } = await findSuppliersNamed(name);
      const other = (exact ? [exact, ...similar] : similar).find((item) => item.id !== supplier?.id);
      if (!other) return;
      setNameHint(other.name === name ? `Đã có nhà cung cấp tên "${other.name}".` : `Đã có "${other.name}" (khác chữ hoa/thường). Hệ thống coi là hai tên khác nhau.`);
    } catch {
      // Chỉ là gợi ý: không đọc được thì bỏ qua.
    }
  }

  function finish(saved: Supplier) {
    setDone(true);
    unsaved.markSaved();
    draft.clear();
    applySupplier(client, saved);
    router.push(`/suppliers/${saved.id}?notice=${edit ? "updated" : "created"}`);
  }

  function reject(error: unknown) {
    refreshRoleOnForbidden(client, error);
    const { byField, general: rest } = splitErrors(error, FIELDS, {
      code: "SUPPLIER_NAME_TAKEN",
      field: "name",
      message: "Tên này đã được dùng. Có thể do người khác tạo hoặc do lần gửi trước; chưa thể kết luận đó là bản ghi của bạn.",
    });
    setErrors(byField);
    setGeneral(rest);
    setFocusSignal((count) => count + 1);
  }

  async function send(payload: SupplierPayload) {
    try {
      const saved = edit
        ? await apiFetch<Supplier>(`/api/suppliers/${supplier.id}`, { method: "PUT", json: payload, userId: user.id })
        : await apiFetch<Supplier>("/api/suppliers", { method: "POST", json: payload, userId: user.id });
      finish(saved);
    } catch (error) {
      const outcome = classifyFailure(error);
      if (outcome === "rejected") reject(error);
      else if (outcome === "unknown") {
        setUnknown(payload);
        setVerified(false);
      }
    }
  }

  async function readCurrent(): Promise<Supplier | null> {
    try {
      return await apiFetch<Supplier>(`/api/suppliers/${supplier!.id}`);
    } catch (error) {
      // Chưa gửi gì, nên đây không phải "chưa rõ kết quả".
      if (classifyFailure(error) !== "silent") {
        setGeneral(asApiError(error));
        setNote("Chưa gửi thay đổi nào vì không đọc lại được dữ liệu hiện tại.");
      }
      return null;
    }
  }

  /** PUT: đọc lại và so với bản lúc mở form trước khi gửi (Q5). Giảm nguy cơ ghi đè, không bảo đảm tuyệt đối. */
  async function proceed(payload: SupplierPayload) {
    setUnknown(null);
    setGeneral(null);
    setNote(null);
    if (!edit) return send(payload);
    const current = await readCurrent();
    if (!current) return;
    const conflicts = samePayload(toPayload(current), toPayload(baseline!)) ? [] : conflictsOf(payload, current);
    if (conflicts.length > 0) return setConflict({ current, payload, conflicts });
    return send(payload);
  }

  async function guarded(task: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setSubmitting(true);
    try {
      await task();
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || busy.current) return;
    const checked = validate(values);
    if (!checked.ok) {
      setErrors(checked.errors);
      setGeneral(null);
      setFocusSignal((count) => count + 1);
      return;
    }
    setErrors({});
    if (edit && baseline!.leadTimeDays !== null && checked.payload.leadTimeDays === null) return setConfirmClear(checked.payload);
    void guarded(() => proceed(checked.payload));
  }

  function overwrite() {
    const shown = conflict!;
    void guarded(async () => {
      const latest = await readCurrent();
      if (!latest) return setConflict(null);
      const changedSince = !samePayload(toPayload(latest), toPayload(shown.current));
      const conflicts = conflictsOf(shown.payload, latest);
      if (changedSince && conflicts.length > 0) return setConflict({ current: latest, payload: shown.payload, conflicts });
      setConflict(null);
      await send(shown.payload);
    });
  }

  function reload() {
    const shown = conflict!;
    setBaseline(shown.current);
    setValues(toValues(shown.current));
    setErrors({});
    setConflict(null);
  }

  async function verify(): Promise<Verification> {
    const sent = unknown!;
    if (edit) {
      const current = await apiFetch<Supplier>(`/api/suppliers/${supplier.id}`);
      setVerified(true);
      if (samePayload(toPayload(current), sent)) {
        finish(current);
        return { message: "Đã lưu. Xác nhận bằng cách đọc lại dữ liệu.", canResend: false };
      }
      setBaseline(current);
      return {
        message: "Dữ liệu hiện tại khác nội dung bạn đã gửi, nên lần gửi trước chưa được ghi (hoặc đã bị thay đổi sau đó). Có thể gửi lại.",
        canResend: true,
      };
    }
    const { exact } = await findSuppliersNamed(sent.name);
    setVerified(true);
    if (exact) {
      return {
        message: `Đã có nhà cung cấp tên "${exact.name}" (${exact.active ? "đang hoạt động" : "ngừng hoạt động"}). Chưa thể kết luận đó là lần gửi trước của bạn hay do người khác tạo. Mở bản ghi để đối chiếu, hoặc đổi tên khác rồi lưu.`,
        canResend: false,
        link: { href: `/suppliers/${exact.id}`, label: "Mở bản ghi" },
      };
    }
    return { message: "Chưa thấy nhà cung cấp tên này. Có thể gửi lại.", canResend: true };
  }

  return (
    <div className="grid max-w-xl gap-3">
      <h1 className="text-xl font-semibold">{edit ? `Sửa nhà cung cấp: ${supplier.name}` : "Thêm nhà cung cấp"}</h1>
      {restoredAt && (
        <p role="status" className="flex flex-wrap items-center gap-2 rounded-panel bg-accent-soft px-3 py-2 text-[13px]">
          Đã khôi phục bản nháp lúc {formatDateTime(restoredAt)}.
          <Button size="sm" variant="ghost" disabled={locked} onClick={discardDraft}>
            Bỏ nháp
          </Button>
        </p>
      )}
      <form ref={formRef} noValidate onSubmit={onSubmit} aria-busy={submitting || undefined} className="grid gap-3">
        <Field label="Tên nhà cung cấp" hint={nameHint ?? `Bắt buộc, tối đa ${NAME_MAX} ký tự.`} error={errors.name}>
          {(control) => (
            <Input {...control} value={values.name} disabled={locked} autoComplete="off" onChange={(event) => update("name", event.target.value)} onBlur={() => void checkName()} />
          )}
        </Field>
        <Field
          label="Thời gian giao (ngày)"
          hint={edit ? "Để trống là xóa giá trị đang có." : "Không bắt buộc. SKU không đặt riêng sẽ dùng giá trị này."}
          error={errors.leadTimeDays}
        >
          {(control) => <Input {...control} value={values.leadTimeDays} disabled={locked} inputMode="numeric" autoComplete="off" onChange={(event) => update("leadTimeDays", event.target.value)} />}
        </Field>
        {note && <p className="text-[13px] text-muted">{note}</p>}
        {general && <ErrorAlert error={general} />}
        {unknown && <UnknownOutcome verify={verify} />}
        <div className="flex items-center gap-2">
          <Button type="submit" variant="primary" loading={submitting} disabled={locked || (edit && !dirty)}>
            {unknown ? "Gửi lại" : "Lưu"}
          </Button>
          <Button disabled={submitting} onClick={() => unsaved.requestLeave(back)}>
            Hủy
          </Button>
        </div>
      </form>

      <ConfirmDialog
        open={confirmClear !== null}
        onOpenChange={(open) => (open ? undefined : setConfirmClear(null))}
        title="Xóa thời gian giao?"
        description={`Lưu sẽ xóa thời gian giao hiện có (${baseline?.leadTimeDays ?? ""} ngày). SKU không đặt thời gian giao riêng sẽ không còn dùng giá trị này.`}
        confirmLabel="Xóa và lưu"
        destructive
        onConfirm={() => {
          const payload = confirmClear!;
          setConfirmClear(null);
          void guarded(() => proceed(payload));
        }}
      />
      <ConcurrencyDialog open={conflict !== null} conflicts={conflict?.conflicts ?? []} pending={submitting} onReload={reload} onOverwrite={overwrite} onCancel={() => setConflict(null)} />
      <LeaveDialog pending={unsaved.pending} onStay={unsaved.stay} onLeave={unsaved.leave} />
    </div>
  );
}

