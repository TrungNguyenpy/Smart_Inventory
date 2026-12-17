"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { UnknownOutcome, type Verification } from "@/components/form/unknown-outcome";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ErrorAlert } from "@/components/ui/error-alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { apiFetch } from "@/lib/api";
import { classifyFailure, refreshRoleOnForbidden, splitErrors } from "@/lib/form/failure";
import { INT64_UI_MAX, parseRequiredInteger } from "@/lib/form/text";
import { baseUnitLabel, formatQuantity } from "@/lib/format";
import type { ApiError } from "@/lib/problem";
import {
  fetchSkuExact,
  normalizeUnitCode,
  SKU_LISTS_KEY,
  skuKey,
  UNIT_CODE_MESSAGE,
  UNIT_CODE_PATTERN,
  unitFactorText,
  type AddUnitPayload,
  type ExactSku,
} from "@/lib/skus";
import { INVENTORY_KEY } from "@/lib/inventory";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  skuId: number;
  exact: ExactSku;
  userId: number;
  /** Thông báo hiện ở trang chi tiết sau khi đóng hộp thoại. */
  onDone: (message: string) => void;
};

const FIELDS = ["code", "factor"] as const;

type Step = "form" | "confirm";

/**
 * Hộp thoại "Thêm đơn vị" (docs/47). Hai bước: nhập có xem trước, rồi xác nhận vì đơn vị không sửa, không xóa được.
 * Không bao giờ tự gửi lại; kết quả chưa rõ phải kiểm tra bằng cách đọc lại SKU. Phản hồi POST không vào cache (B5):
 * sau khi ghi chỉ làm mất hiệu lực khóa SKU để tải lại bằng `fetchSkuExact`.
 */
export function AddUnitDialog({ open, onOpenChange, skuId, exact, userId, onDone }: Props) {
  const client = useQueryClient();
  const sku = exact.sku;
  const base = baseUnitLabel(sku.baseUnit);
  const busy = useRef(false);
  const [codeText, setCodeText] = useState("");
  const [factorText, setFactorText] = useState("");
  const [step, setStep] = useState<Step>("form");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<ApiError | null>(null);
  const [pending, setPending] = useState(false);
  const [unknown, setUnknown] = useState<AddUnitPayload | null>(null);

  const code = normalizeUnitCode(codeText);
  const factor = parseRequiredInteger(factorText, { min: 2, max: INT64_UI_MAX });
  const preview = code !== "" && factor.ok ? `1 ${code} = ${formatQuantity(factor.value)} ${base}` : null;
  const locked = pending || unknown !== null;

  function close() {
    if (pending) return;
    onOpenChange(false);
    setStep("form");
    setErrors({});
    setGeneral(null);
    setUnknown(null);
    setCodeText("");
    setFactorText("");
  }

  function validate(): AddUnitPayload | null {
    const found: Record<string, string> = {};
    if (code === "") found.code = "Nhập mã đơn vị";
    else if (!UNIT_CODE_PATTERN.test(code)) found.code = UNIT_CODE_MESSAGE;
    else if (sku.units.some((unit) => unit.code === code)) found.code = "Mã này đã có ở SKU này (kể cả đơn vị gốc)";
    const text = factorText.trim();
    if (text === "") found.factor = "Nhập hệ số";
    else if (/^0*[01]$/.test(text)) found.factor = "Hệ số phải từ 2 trở lên (hệ số 1 dành cho đơn vị gốc)";
    else if (!factor.ok) found.factor = factor.message;
    setErrors(found);
    return Object.keys(found).length === 0 && factor.ok ? { code, factor: factor.value } : null;
  }

  function toConfirm() {
    setGeneral(null);
    if (validate()) setStep("confirm");
  }

  async function send(payload: AddUnitPayload) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setGeneral(null);
    setUnknown(null);
    try {
      await apiFetch(`/api/skus/${skuId}/units`, { method: "POST", json: payload, userId });
      // Không dùng phản hồi POST (đã qua `JSON.parse`, có thể làm tròn số lớn): tải lại bằng `fetchSkuExact`.
      void client.invalidateQueries({ queryKey: skuKey(skuId) });
      void client.invalidateQueries({ queryKey: SKU_LISTS_KEY });
      void client.invalidateQueries({ queryKey: [INVENTORY_KEY] });
      busy.current = false;
      setPending(false);
      onDone("Đã thêm đơn vị.");
      closeAfterSuccess();
    } catch (caught) {
      busy.current = false;
      setPending(false);
      const outcome = classifyFailure(caught);
      if (outcome === "unknown") {
        setUnknown(payload);
        setStep("form");
        return;
      }
      if (outcome === "silent") return;
      refreshRoleOnForbidden(client, caught);
      const { byField, general: rest } = splitErrors(caught, FIELDS, {
        code: "UNIT_CODE_TAKEN",
        field: "code",
        message: "Mã này đã được dùng ở SKU này. Có thể do người khác thêm hoặc do lần gửi trước; chưa thể kết luận đó là đơn vị của bạn.",
      });
      setErrors(byField);
      setGeneral(rest);
      setStep("form");
    }
  }

  function closeAfterSuccess() {
    onOpenChange(false);
    setStep("form");
    setErrors({});
    setUnknown(null);
    setCodeText("");
    setFactorText("");
  }

  async function verify(): Promise<Verification> {
    const sent = unknown!;
    const current = await fetchSkuExact(skuId);
    client.setQueryData(skuKey(skuId), current);
    const found = current.sku.units.find((unit) => unit.code === sent.code);
    const wanted = `1 ${sent.code} = ${formatQuantity(sent.factor)} ${base}`;
    if (!found) {
      return { message: "Chưa thấy đơn vị này trên SKU: lần gửi trước chưa được ghi. Có thể gửi lại.", canResend: true };
    }
    const actual = unitFactorText(current, found);
    if (actual === String(sent.factor)) {
      // Đọc lại chỉ chứng minh đơn vị mong muốn đã tồn tại, không chứng minh lần gửi của mình là nguồn gốc.
      setUnknown(null);
      void client.invalidateQueries({ queryKey: SKU_LISTS_KEY });
      onDone(`Đã có đơn vị ${wanted} trên SKU này (xác nhận bằng cách đọc lại dữ liệu; chưa thể khẳng định do lần gửi của bạn tạo ra).`);
      closeAfterSuccess();
      return { message: "Đơn vị mong muốn đã tồn tại.", canResend: false };
    }
    setUnknown(null);
    setStep("form");
    setErrors({ code: `SKU đã có đơn vị ${sent.code} với hệ số khác (1 ${sent.code} = ${formatQuantity(actual)} ${base}). Có thể người khác đã thêm; không gửi lại. Đổi mã hoặc hệ số.` });
    return { message: "Đã có đơn vị cùng mã nhưng khác hệ số.", canResend: false };
  }

  function resend() {
    setUnknown(null);
    setStep("confirm");
  }

  const shown = code !== "" && codeText.trim() !== code ? `Sẽ lưu là: ${code}` : null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : close())}
      title={step === "form" ? "Thêm đơn vị" : "Xác nhận thêm đơn vị"}
      description={step === "form" ? `Đơn vị quy đổi về đơn vị gốc của SKU ${sku.code} (${base}).` : "Kiểm tra kỹ trước khi thêm."}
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
          {!sku.active && <p className="text-[13px] text-muted">SKU này đang ngừng dùng. Vẫn thêm được đơn vị.</p>}
          <Field label="Mã đơn vị" hint="Ví dụ: thùng, hộp. Tự bỏ khoảng trắng đầu cuối và đổi sang chữ thường." error={errors.code}>
            {(control) => <Input {...control} value={codeText} disabled={locked} autoComplete="off" onChange={(event) => setCodeText(event.target.value)} />}
          </Field>
          {shown && <p className="text-[13px] text-muted">{shown}</p>}
          <Field label="Hệ số" hint={`Số nguyên từ 2 trở lên: 1 đơn vị này bằng bao nhiêu ${base}.`} error={errors.factor}>
            {(control) => <Input {...control} value={factorText} disabled={locked} inputMode="numeric" autoComplete="off" onChange={(event) => setFactorText(event.target.value)} />}
          </Field>
          {preview && <p className="font-medium">Xem trước: {preview}</p>}
          {general && <ErrorAlert error={general} />}
          {unknown && <UnknownOutcome verify={verify} onResend={resend} resendLabel="Gửi lại (xác nhận lại)" />}
          <div className="flex justify-end gap-2">
            <Button disabled={pending} onClick={close}>
              Hủy
            </Button>
            <Button type="submit" variant="primary" disabled={locked}>
              Tiếp tục
            </Button>
          </div>
        </form>
      ) : (
        <div className="grid gap-3">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            <dt className="text-muted">Mã SKU</dt>
            <dd>{sku.code}</dd>
            <dt className="text-muted">Đơn vị gốc</dt>
            <dd>{base}</dd>
            <dt className="text-muted">Mã đơn vị (đã chuẩn hóa)</dt>
            <dd className="font-medium">{code}</dd>
            <dt className="text-muted">Hệ số</dt>
            <dd className="font-medium">{factor.ok ? formatQuantity(factor.value) : ""}</dd>
          </dl>
          <p className="font-medium">Sẽ thêm: {preview}</p>
          <p role="alert" className="rounded-panel border border-warning bg-warning-soft px-3 py-2 text-[13px]">
            Đơn vị không sửa và không xóa được. Nhập sai thì phải thêm đơn vị mới, đơn vị sai vẫn còn.
          </p>
          {!sku.active && <p className="text-[13px] text-muted">SKU này đang ngừng dùng.</p>}
          <div className="flex justify-end gap-2">
            <Button disabled={pending} onClick={() => setStep("form")}>
              Quay lại
            </Button>
            <Button variant="primary" loading={pending} onClick={() => factor.ok && void send({ code, factor: factor.value })}>
              Thêm đơn vị
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
