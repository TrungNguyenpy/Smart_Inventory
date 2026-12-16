"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useSupplierOptions } from "@/components/catalog/use-supplier-options";
import { ConcurrencyDialog, type Conflict } from "@/components/form/concurrency-dialog";
import { LeaveDialog } from "@/components/form/form-parts";
import { UnknownOutcome, type Verification } from "@/components/form/unknown-outcome";
import { useSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ErrorAlert } from "@/components/ui/error-alert";
import { Field, type FieldControlProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { apiFetch, asApiError } from "@/lib/api";
import { classifyFailure, refreshRoleOnForbidden, splitErrors } from "@/lib/form/failure";
import { decimalToInput, INT64_UI_MAX, parseDecimal, parseOptionalInteger, parseRequiredInteger } from "@/lib/form/text";
import { baseUnitLabel, formatDateTime, type BaseUnit } from "@/lib/format";
import type { ApiError } from "@/lib/problem";
import {
  applySku,
  fetchSkuExact,
  findSkuByCode,
  normalizeSkuCode,
  numberLabel,
  samePayload,
  SKU_CODE_PATTERN,
  toSkuPayload,
  type CreateSkuPayload,
  type ExactSku,
  type SkuDetail,
  type SkuPayload,
} from "@/lib/skus";
import { useFormDraft } from "@/lib/use-form-draft";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { SupplierSelect, supplierHint } from "./supplier-select";

const NAME_MAX = 150;
const CATEGORY_MAX = 60;

const FIELDS = [
  "code",
  "name",
  "category",
  "baseUnit",
  "trackExpiry",
  "supplierId",
  "minStock",
  "leadTimeDays",
  "reviewDays",
  "safetyDays",
  "expiryWarnDays",
  "shelfLifeDays",
  "manualDailyUsage",
  "orderPackQty",
  "moqQty",
] as const;
type FieldName = (typeof FIELDS)[number];

type Values = {
  code: string;
  name: string;
  category: string;
  baseUnit: "" | BaseUnit;
  trackExpiry: "" | "yes" | "no";
  supplierId: string;
  minStock: string;
  leadTimeDays: string;
  reviewDays: string;
  safetyDays: string;
  expiryWarnDays: string;
  shelfLifeDays: string;
  manualDailyUsage: string;
  orderPackQty: string;
  moqQty: string;
};
type Errors = Partial<Record<FieldName, string>>;

/** Mặc định của `docs/42` mục 3.3. `baseUnit` và `trackExpiry` không có mặc định: không đổi được sau khi tạo. */
const EMPTY_VALUES: Values = {
  code: "",
  name: "",
  category: "",
  baseUnit: "",
  trackExpiry: "",
  supplierId: "",
  minStock: "0",
  leadTimeDays: "",
  reviewDays: "7",
  safetyDays: "2",
  expiryWarnDays: "7",
  shelfLifeDays: "",
  manualDailyUsage: "",
  orderPackQty: "",
  moqQty: "",
};

/** Dựng ô từ bản ghi: số lấy theo văn bản gốc của JSON, không qua `Number`. */
function toValues(exact: ExactSku | null): Values {
  if (!exact) return EMPTY_VALUES;
  const { sku, raw } = exact;
  const text = (value: number | null) => (value === null ? "" : String(value));
  return {
    code: sku.code,
    name: sku.name,
    category: sku.category ?? "",
    baseUnit: sku.baseUnit,
    trackExpiry: sku.trackExpiry ? "yes" : "no",
    supplierId: sku.supplierId === null ? "" : String(sku.supplierId),
    minStock: raw.minStock ?? "0",
    leadTimeDays: text(sku.leadTimeDays),
    reviewDays: text(sku.reviewDays),
    safetyDays: text(sku.safetyDays),
    expiryWarnDays: text(sku.expiryWarnDays),
    shelfLifeDays: text(sku.shelfLifeDays),
    manualDailyUsage: decimalToInput(raw.manualDailyUsage),
    orderPackQty: raw.orderPackQty ?? "",
    moqQty: raw.moqQty ?? "",
  };
}

const EDITABLE: readonly (keyof Values)[] = [
  "name",
  "category",
  "supplierId",
  "minStock",
  "leadTimeDays",
  "reviewDays",
  "safetyDays",
  "expiryWarnDays",
  "shelfLifeDays",
  "manualDailyUsage",
  "orderPackQty",
  "moqQty",
];
const sameText = (a: Values, b: Values, create: boolean) => (create ? Object.keys(a) : EDITABLE).every((key) => a[key as keyof Values].trim() === b[key as keyof Values].trim());
const isPristine = (values: Values) => (Object.keys(EMPTY_VALUES) as (keyof Values)[]).every((key) => values[key].trim() === EMPTY_VALUES[key]);

type Checked = { ok: true; payload: SkuPayload; create: CreateSkuPayload | null } | { ok: false; errors: Errors };

/** Kiểm tra ở trình duyệt chỉ để người dùng sửa sớm; Backend vẫn kiểm lại (docs/43 mục 3.2). */
function validate(values: Values, edit: boolean): Checked {
  const errors: Errors = {};
  const code = normalizeSkuCode(values.code);
  const name = values.name.trim();
  const category = values.category.trim();
  if (!edit) {
    if (code === "") errors.code = "Nhập mã SKU";
    else if (!SKU_CODE_PATTERN.test(code)) errors.code = "2-40 ký tự: A-Z, 0-9, '.', '_', '-', bắt đầu bằng chữ hoặc số";
    if (values.baseUnit === "") errors.baseUnit = "Chọn đơn vị gốc";
    if (values.trackExpiry === "") errors.trackExpiry = "Chọn có hay không theo dõi hạn dùng";
  }
  if (name === "") errors.name = "Nhập tên SKU";
  else if (name.length > NAME_MAX) errors.name = `Tối đa ${NAME_MAX} ký tự`;
  if (category.length > CATEGORY_MAX) errors.category = `Tối đa ${CATEGORY_MAX} ký tự`;

  const minStock = parseRequiredInteger(values.minStock, { max: INT64_UI_MAX });
  const leadTimeDays = parseOptionalInteger(values.leadTimeDays);
  const reviewDays = parseRequiredInteger(values.reviewDays, { min: 1 });
  const safetyDays = parseRequiredInteger(values.safetyDays);
  const expiryWarnDays = parseRequiredInteger(values.expiryWarnDays);
  const shelfLifeDays = parseOptionalInteger(values.shelfLifeDays, { min: 1 });
  const manualDailyUsage = parseDecimal(values.manualDailyUsage);
  const orderPackQty = parseOptionalInteger(values.orderPackQty, { min: 1, max: INT64_UI_MAX });
  const moqQty = parseOptionalInteger(values.moqQty, { min: 1, max: INT64_UI_MAX });
  const numbers = { minStock, leadTimeDays, reviewDays, safetyDays, expiryWarnDays, shelfLifeDays, manualDailyUsage, orderPackQty, moqQty };
  for (const [field, parsed] of Object.entries(numbers)) if (!parsed.ok) errors[field as FieldName] = parsed.message;

  if (Object.keys(errors).length > 0 || !minStock.ok || !leadTimeDays.ok || !reviewDays.ok || !safetyDays.ok || !expiryWarnDays.ok || !shelfLifeDays.ok || !manualDailyUsage.ok || !orderPackQty.ok || !moqQty.ok) {
    return { ok: false, errors };
  }
  const payload: SkuPayload = {
    name,
    category: category === "" ? null : category,
    minStock: minStock.value,
    supplierId: values.supplierId === "" ? null : Number(values.supplierId),
    leadTimeDays: leadTimeDays.value,
    reviewDays: reviewDays.value,
    safetyDays: safetyDays.value,
    expiryWarnDays: expiryWarnDays.value,
    shelfLifeDays: shelfLifeDays.value,
    manualDailyUsage: manualDailyUsage.value,
    orderPackQty: orderPackQty.value,
    moqQty: moqQty.value,
  };
  const create = edit ? null : { ...payload, code, baseUnit: values.baseUnit as BaseUnit, trackExpiry: values.trackExpiry === "yes" };
  return { ok: true, payload, create };
}

/** Các trường khác nhau giữa nội dung người dùng định gửi và bản hiện tại trên Backend. */
function conflictsOf(payload: SkuPayload, current: SkuDetail, nameOf: (id: number | null) => string | null): Conflict[] {
  const labels: [keyof SkuPayload, string][] = [
    ["name", "Tên"],
    ["category", "Nhóm hàng"],
    ["supplierId", "Nhà cung cấp"],
    ["minStock", "Tồn tối thiểu"],
    ["leadTimeDays", "Thời gian giao (ngày)"],
    ["reviewDays", "Chu kỳ rà soát (ngày)"],
    ["safetyDays", "Tồn an toàn (ngày)"],
    ["expiryWarnDays", "Cảnh báo cận hạn (ngày)"],
    ["shelfLifeDays", "Hạn dùng (ngày)"],
    ["manualDailyUsage", "Mức tiêu thụ thủ công / ngày"],
    ["orderPackQty", "Quy cách đặt hàng"],
    ["moqQty", "Đặt tối thiểu (MOQ)"],
  ];
  const format = (field: keyof SkuPayload, value: string | number | null) => {
    if (value === null) return "(trống)";
    return field === "supplierId" ? (nameOf(value as number) ?? `Nhà cung cấp #${value}`) : String(value);
  };
  const theirs = toSkuPayload(current);
  return labels.flatMap(([field, label]) => (payload[field] === theirs[field] ? [] : [{ label, yours: format(field, payload[field]), current: format(field, theirs[field]) }]));
}

/** Trường tùy chọn từng có giá trị mà nay để trống: ghi PUT sẽ xóa chúng (docs/45 B6). */
function clearedFields(before: SkuPayload, after: SkuPayload, nameOf: (id: number | null) => string | null): string[] {
  const rows: [string, keyof SkuPayload][] = [
    ["Nhóm hàng", "category"],
    ["Nhà cung cấp", "supplierId"],
    ["Thời gian giao", "leadTimeDays"],
    ["Hạn dùng", "shelfLifeDays"],
    ["Mức tiêu thụ thủ công", "manualDailyUsage"],
    ["Quy cách đặt hàng", "orderPackQty"],
    ["Đặt tối thiểu (MOQ)", "moqQty"],
  ];
  return rows.filter(([, field]) => before[field] !== null && after[field] === null).map(([label, field]) => `${label} (${field === "supplierId" ? (nameOf(before.supplierId) ?? `#${before.supplierId}`) : String(before[field])})`);
}

type ConflictState = { current: ExactSku; payload: SkuPayload; conflicts: Conflict[] };

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="grid content-start gap-3 rounded-panel border border-line bg-surface p-3">
      <h2 className="text-[13px] font-semibold text-muted">{title}</h2>
      {children}
    </section>
  );
}

/** Tạo (không có `exact`) hoặc sửa (có `exact`, đọc từ chi tiết bằng văn bản JSON gốc, không từ dòng danh sách). */
export function SkuForm({ exact }: { exact?: ExactSku }) {
  const edit = exact !== undefined;
  const { user } = useSession();
  const client = useQueryClient();
  const router = useRouter();
  const suppliers = useSupplierOptions();
  const draft = useFormDraft<Values>(user.id, "sku-new");
  const formRef = useRef<HTMLFormElement>(null);
  const busy = useRef(false);

  const [restored] = useState(() => (edit ? null : draft.load()));
  const [restoredAt, setRestoredAt] = useState<string | null>(restored?.savedAt ?? null);
  const [values, setValues] = useState<Values>(() => restored?.data ?? toValues(exact ?? null));
  const [baseline, setBaseline] = useState<ExactSku | null>(exact ?? null);
  const [errors, setErrors] = useState<Errors>({});
  const [general, setGeneral] = useState<ApiError | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [focusSignal, setFocusSignal] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [unknown, setUnknown] = useState<{ payload: SkuPayload; create: CreateSkuPayload | null } | null>(null);
  const [verified, setVerified] = useState(false);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [confirmClear, setConfirmClear] = useState<{ payload: SkuPayload; fields: string[] } | null>(null);
  const [confirmCreate, setConfirmCreate] = useState<{ payload: SkuPayload; create: CreateSkuPayload } | null>(null);

  const dirty = edit ? !sameText(values, toValues(baseline), false) : !isPristine(values);
  const unsaved = useUnsavedChanges(dirty && !done);
  // Số vượt phạm vi chính xác: không bao giờ PUT (docs/45 B5). Kiểm khi mở form và lại ngay trước khi gửi.
  const inexact = baseline?.inexact ?? [];
  const blocked = inexact.length > 0;
  const locked = submitting || done || blocked || (unknown !== null && !verified);
  const back = edit ? `/skus/${exact.sku.id}` : "/skus";
  const unit = values.baseUnit === "" ? "đơn vị gốc" : baseUnitLabel(values.baseUnit);

  useEffect(() => {
    if (focusSignal > 0) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [focusSignal]);

  function update(field: keyof Values, value: string) {
    const next = { ...values, [field]: field === "code" ? value.toUpperCase() : value };
    setValues(next);
    setErrors((current) => ({ ...current, [field]: undefined }));
    if (!edit) {
      if (isPristine(next)) draft.clear();
      else draft.save(next);
    }
  }

  function discardDraft() {
    draft.clear();
    setRestoredAt(null);
    setValues(EMPTY_VALUES);
    setErrors({});
  }

  function finish(saved: SkuDetail) {
    setDone(true);
    unsaved.markSaved();
    draft.clear();
    applySku(client, saved);
    router.push(`/skus/${saved.id}?notice=${edit ? "updated" : "created"}`);
  }

  function reject(error: unknown) {
    refreshRoleOnForbidden(client, error);
    const { byField, general: rest } = splitErrors(error, FIELDS, {
      code: "SKU_CODE_TAKEN",
      field: "code",
      message: "Mã này đã được dùng. Có thể do người khác tạo hoặc do lần gửi trước; chưa thể kết luận đó là bản ghi của bạn.",
    });
    setErrors(byField);
    setGeneral(rest);
    setFocusSignal((count) => count + 1);
  }

  async function send(payload: SkuPayload, create: CreateSkuPayload | null) {
    try {
      const saved = create
        ? await apiFetch<SkuDetail>("/api/skus", { method: "POST", json: create, userId: user.id })
        : await apiFetch<SkuDetail>(`/api/skus/${exact!.sku.id}`, { method: "PUT", json: payload, userId: user.id });
      finish(saved);
    } catch (error) {
      const outcome = classifyFailure(error);
      if (outcome === "rejected") reject(error);
      else if (outcome === "unknown") {
        setUnknown({ payload, create });
        setVerified(false);
      }
    }
  }

  /** Đọc lại bản hiện tại. Chưa gửi gì nên lỗi ở đây không phải "chưa rõ kết quả". */
  async function readCurrent(): Promise<ExactSku | null> {
    try {
      return await fetchSkuExact(exact!.sku.id);
    } catch (error) {
      if (classifyFailure(error) !== "silent") {
        setGeneral(asApiError(error));
        setNote("Chưa gửi thay đổi nào vì không đọc lại được dữ liệu hiện tại.");
      }
      return null;
    }
  }

  /** Bản vừa đọc có số không bảo đảm round-trip: không gửi PUT, báo rõ trường nào. */
  function refuseInexact(current: ExactSku): boolean {
    if (current.inexact.length === 0) return false;
    // Cảnh báo cố định ở đầu form (do `baseline.inexact`) nêu rõ trường nào; không gửi gì.
    setBaseline(current);
    setGeneral(null);
    setNote(null);
    return true;
  }

  /** PUT: đọc lại và so với bản lúc mở form trước khi gửi (Q5). Giảm nguy cơ ghi đè, không bảo đảm tuyệt đối. */
  async function proceed(payload: SkuPayload, create: CreateSkuPayload | null) {
    setUnknown(null);
    setGeneral(null);
    setNote(null);
    if (!edit) return send(payload, create);
    const current = await readCurrent();
    if (!current || refuseInexact(current)) return;
    const changed = !samePayload(toSkuPayload(current.sku), toSkuPayload(baseline!.sku));
    const conflicts = changed ? conflictsOf(payload, current.sku, suppliers.nameOf) : [];
    if (conflicts.length > 0) return setConflict({ current, payload, conflicts });
    return send(payload, null);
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
    const checked = validate(values, edit);
    if (!checked.ok) {
      setErrors(checked.errors);
      setGeneral(null);
      setFocusSignal((count) => count + 1);
      return;
    }
    setErrors({});
    // Luôn xác nhận ba giá trị bất biến, kể cả khi gửi lại sau "chưa rõ kết quả": nội dung có thể đã đổi.
    if (!edit) return setConfirmCreate({ payload: checked.payload, create: checked.create! });
    if (edit) {
      const cleared = clearedFields(toSkuPayload(baseline!.sku), checked.payload, suppliers.nameOf);
      if (cleared.length > 0) return setConfirmClear({ payload: checked.payload, fields: cleared });
    }
    void guarded(() => proceed(checked.payload, checked.create));
  }

  function overwrite() {
    const shown = conflict!;
    void guarded(async () => {
      const latest = await readCurrent();
      if (!latest) return setConflict(null);
      if (refuseInexact(latest)) return setConflict(null);
      const changedSince = !samePayload(toSkuPayload(latest.sku), toSkuPayload(shown.current.sku));
      const conflicts = conflictsOf(shown.payload, latest.sku, suppliers.nameOf);
      if (changedSince && conflicts.length > 0) return setConflict({ current: latest, payload: shown.payload, conflicts });
      setConflict(null);
      await send(shown.payload, null);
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
      const current = await fetchSkuExact(exact.sku.id);
      setVerified(true);
      if (samePayload(toSkuPayload(current.sku), sent.payload)) {
        finish(current.sku);
        return { message: "Đã lưu. Xác nhận bằng cách đọc lại dữ liệu.", canResend: false };
      }
      setBaseline(current);
      return { message: "Dữ liệu hiện tại khác nội dung bạn đã gửi, nên lần gửi trước chưa được ghi (hoặc đã bị thay đổi sau đó). Có thể gửi lại.", canResend: !current.inexact.length };
    }
    const found = await findSkuByCode(sent.create!.code);
    setVerified(true);
    if (found) {
      return {
        message: `Đã có SKU mã "${found.code}" (${found.active ? "đang dùng" : "ngừng dùng"}). Chưa thể kết luận đó là lần gửi trước của bạn hay do người khác tạo. Mở bản ghi để đối chiếu, hoặc đổi mã khác rồi lưu.`,
        canResend: false,
        link: { href: `/skus/${found.id}`, label: "Mở bản ghi" },
      };
    }
    return { message: "Chưa thấy SKU mã này. Có thể gửi lại.", canResend: true };
  }

  const text = (field: keyof Values, extra: { inputMode?: "numeric" | "decimal" } = {}) =>
    function TextControl(control: FieldControlProps) {
      return <Input {...control} value={values[field]} disabled={locked} autoComplete="off" inputMode={extra.inputMode} onChange={(event) => update(field, event.target.value)} />;
    };
  const fixed = (label: string, value: string, why: string) => (
    <div className="grid gap-1">
      <span className="text-[13px] font-medium">{label}</span>
      <p className="flex h-control items-center rounded-panel border border-line bg-subtle px-3">{value}</p>
      <p className="text-[13px] text-muted">{why}</p>
    </div>
  );

  return (
    <div className="grid max-w-4xl gap-3">
      <h1 className="text-xl font-semibold">{edit ? `Sửa SKU: ${exact.sku.code}` : "Thêm SKU"}</h1>
      {restoredAt && (
        <p role="status" className="flex flex-wrap items-center gap-2 rounded-panel bg-accent-soft px-3 py-2 text-[13px]">
          Đã khôi phục bản nháp lúc {formatDateTime(restoredAt)}.
          <Button size="sm" variant="ghost" disabled={locked} onClick={discardDraft}>
            Bỏ nháp
          </Button>
        </p>
      )}
      {blocked && (
        <p role="alert" className="rounded-panel border border-danger px-3 py-2 text-[13px]">
          Không thể sửa SKU này ở đây: {inexact.map(numberLabel).join(", ")} có giá trị vượt phạm vi mà giao diện ghi đúng được (15 chữ số). Lưu sẽ làm tròn
          giá trị mà không báo lỗi, nên mọi thao tác lưu bị chặn. Sửa giá trị này bằng công cụ khác rồi mở lại trang.
        </p>
      )}
      <form ref={formRef} noValidate onSubmit={onSubmit} aria-busy={submitting || undefined} className="grid gap-3">
        <div className="grid gap-3 lg:grid-cols-2">
          <Section title="Thông tin chung">
            {edit ? (
              fixed("Mã SKU", exact.sku.code, "Không đổi được sau khi tạo.")
            ) : (
              <Field label="Mã SKU" hint="Tự viết hoa. 2-40 ký tự: A-Z, 0-9, '.', '_', '-'. Không đổi được sau khi tạo." error={errors.code}>
                {text("code")}
              </Field>
            )}
            <Field label="Tên SKU" hint={`Bắt buộc, tối đa ${NAME_MAX} ký tự.`} error={errors.name}>
              {text("name")}
            </Field>
            <Field label="Nhóm hàng" hint={`Không bắt buộc, tối đa ${CATEGORY_MAX} ký tự. Bộ lọc nhóm khớp đúng từng chữ.`} error={errors.category}>
              {text("category")}
            </Field>
            {edit ? (
              <>
                {fixed("Đơn vị gốc", baseUnitLabel(exact.sku.baseUnit), "Không đổi được sau khi tạo: tồn kho và đơn vị quy đổi dựa vào đơn vị này.")}
                {fixed("Theo dõi hạn dùng", exact.sku.trackExpiry ? "Có" : "Không", "Không đổi được sau khi tạo.")}
              </>
            ) : (
              <>
                <Field label="Đơn vị gốc" hint="Không đổi được sau khi tạo." error={errors.baseUnit}>
                  {(control) => (
                    <Select {...control} value={values.baseUnit} disabled={locked} onChange={(event) => update("baseUnit", event.target.value)}>
                      <option value="">Chọn đơn vị gốc</option>
                      <option value="g">g (gam)</option>
                      <option value="ml">ml (mililít)</option>
                      <option value="piece">cái (piece)</option>
                    </Select>
                  )}
                </Field>
                <Field label="Theo dõi hạn dùng" hint="Không đổi được sau khi tạo." error={errors.trackExpiry}>
                  {(control) => (
                    <Select {...control} value={values.trackExpiry} disabled={locked} onChange={(event) => update("trackExpiry", event.target.value)}>
                      <option value="">Chọn</option>
                      <option value="yes">Có</option>
                      <option value="no">Không</option>
                    </Select>
                  )}
                </Field>
              </>
            )}
            <Field label="Nhà cung cấp" hint={supplierHint(suppliers)} error={errors.supplierId}>
              {(control) => (
                <SupplierSelect
                  control={control}
                  options={suppliers}
                  value={values.supplierId}
                  currentId={exact?.sku.supplierId ?? null}
                  disabled={locked}
                  onChange={(value) => update("supplierId", value)}
                />
              )}
            </Field>
          </Section>

          <Section title="Thông số bổ sung hàng">
            <Field label={`Tồn tối thiểu (${unit})`} hint="Số nguyên theo đơn vị gốc. Dưới mức này SKU bị cảnh báo." error={errors.minStock}>
              {text("minStock", { inputMode: "numeric" })}
            </Field>
            <Field label="Thời gian giao (ngày)" hint="Để trống: dùng thời gian giao của nhà cung cấp." error={errors.leadTimeDays}>
              {text("leadTimeDays", { inputMode: "numeric" })}
            </Field>
            <Field label="Chu kỳ rà soát (ngày)" hint="Từ 1 ngày trở lên." error={errors.reviewDays}>
              {text("reviewDays", { inputMode: "numeric" })}
            </Field>
            <Field label="Tồn an toàn (ngày)" error={errors.safetyDays}>
              {text("safetyDays", { inputMode: "numeric" })}
            </Field>
            <Field
              label="Cảnh báo cận hạn (ngày)"
              hint={values.trackExpiry === "no" || (edit && !exact.sku.trackExpiry) ? "Không áp dụng cho SKU không theo dõi hạn dùng, nhưng vẫn được lưu." : undefined}
              error={errors.expiryWarnDays}
            >
              {text("expiryWarnDays", { inputMode: "numeric" })}
            </Field>
            <Field
              label="Hạn dùng (ngày)"
              hint={values.trackExpiry === "no" || (edit && !exact.sku.trackExpiry) ? "Không áp dụng cho SKU không theo dõi hạn dùng, nhưng vẫn được lưu." : "Không bắt buộc."}
              error={errors.shelfLifeDays}
            >
              {text("shelfLifeDays", { inputMode: "numeric" })}
            </Field>
            <Field label={`Mức tiêu thụ thủ công / ngày (${unit})`} hint="Không bắt buộc. Dấu phẩy là dấu thập phân, tối đa 3 chữ số sau dấu phẩy." error={errors.manualDailyUsage}>
              {text("manualDailyUsage", { inputMode: "decimal" })}
            </Field>
            <Field label={`Quy cách đặt hàng (${unit})`} hint="Không bắt buộc, theo đơn vị gốc." error={errors.orderPackQty}>
              {text("orderPackQty", { inputMode: "numeric" })}
            </Field>
            <Field label={`Đặt tối thiểu, MOQ (${unit})`} hint="Không bắt buộc, theo đơn vị gốc." error={errors.moqQty}>
              {text("moqQty", { inputMode: "numeric" })}
            </Field>
          </Section>
        </div>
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
        open={confirmCreate !== null}
        onOpenChange={(open) => (open ? undefined : setConfirmCreate(null))}
        title="Tạo SKU?"
        description={
          confirmCreate
            ? `Mã ${confirmCreate.create.code}, đơn vị gốc ${baseUnitLabel(confirmCreate.create.baseUnit)}, ${confirmCreate.create.trackExpiry ? "có" : "không"} theo dõi hạn dùng. Ba giá trị này không đổi được sau khi tạo. Nhập sai thì phải khóa SKU và tạo mã mới.`
            : ""
        }
        confirmLabel="Tạo SKU"
        cancelLabel="Quay lại"
        onConfirm={() => {
          const sent = confirmCreate!;
          setConfirmCreate(null);
          void guarded(() => proceed(sent.payload, sent.create));
        }}
      />
      <ConfirmDialog
        open={confirmClear !== null}
        onOpenChange={(open) => (open ? undefined : setConfirmClear(null))}
        title="Xóa giá trị đang có?"
        description={confirmClear ? `Lưu sẽ xóa: ${confirmClear.fields.join("; ")}. Giá trị đã xóa không tự khôi phục.` : ""}
        confirmLabel="Xóa và lưu"
        destructive
        onConfirm={() => {
          const sent = confirmClear!;
          setConfirmClear(null);
          void guarded(() => proceed(sent.payload, null));
        }}
      />
      <ConcurrencyDialog open={conflict !== null} conflicts={conflict?.conflicts ?? []} pending={submitting} onReload={reload} onOverwrite={overwrite} onCancel={() => setConflict(null)} />
      <LeaveDialog pending={unsaved.pending} onStay={unsaved.stay} onLeave={unsaved.leave} />
    </div>
  );
}
