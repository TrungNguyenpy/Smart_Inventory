"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { UnknownOutcome, type Verification } from "@/components/form/unknown-outcome";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ErrorAlert } from "@/components/ui/error-alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { apiFetch, asApiError } from "@/lib/api";
import { reasonProblem, REASON_MAX, type CancelAction } from "@/lib/document-cancel";
import { fetchDocumentExact } from "@/lib/documents";
import { classifyFailure, splitErrors } from "@/lib/form/failure";
import type { ApiError } from "@/lib/problem";

type Props = {
  documentId: number;
  action: CancelAction;
  /** ID của người đang thao tác (bắt buộc cho request ghi qua proxy). */
  actorId: number;
  onClose: () => void;
  onDone: (message: string) => void;
};

/** Mọi dữ liệu có thể đã đổi sau khi hủy; chỉ giữ lại `me`. */
const NOT_ME = { predicate: (query: { queryKey: readonly unknown[] }) => query.queryKey[0] !== "me" };

/**
 * Hộp thoại hủy phiếu nháp. Lý do không được lưu nháp. Gửi lại sau khi mất phản hồi luôn đi qua bước Kiểm tra
 * (đọc lại phiếu) và dùng đúng lý do đã gửi: hủy tự idempotent theo trạng thái nên gửi lại không ghi thêm.
 */
export function CancelDocumentDialog({ documentId, action, actorId, onClose, onDone }: Props) {
  const client = useQueryClient();
  const busy = useRef(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [general, setGeneral] = useState<ApiError | null>(null);
  const [pending, setPending] = useState(false);
  /** Lý do của lần gửi chưa rõ kết quả; có giá trị thì khóa mọi ô cho tới khi kiểm tra xong. */
  const [unknown, setUnknown] = useState<string | null>(null);
  const locked = pending || unknown !== null;

  function finish(message: string) {
    void client.invalidateQueries(NOT_ME);
    onDone(message);
  }

  async function send(text: string) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setGeneral(null);
    setUnknown(null);
    try {
      await apiFetch<unknown>(`/api/documents/${documentId}/cancel`, { method: "POST", json: { reason: text }, userId: actorId });
      finish(action.success);
    } catch (caught) {
      const outcome = classifyFailure(caught);
      if (outcome === "unknown") {
        setUnknown(text);
      } else if (outcome === "rejected") {
        const failure = asApiError(caught);
        // Quyền hoặc trạng thái đã đổi: đọc lại vai trò và phiếu để trang và nút khớp thực tế.
        if (failure.code === "FORBIDDEN" || failure.code === "PERMISSION_DENIED") void client.invalidateQueries({ queryKey: ["me"] });
        if (failure.code === "STATE_CONFLICT" || failure.code === "NOT_FOUND" || failure.code === "PERMISSION_DENIED") {
          void client.invalidateQueries(NOT_ME);
        }
        const { byField, general: rest } = splitErrors(caught, ["reason"]);
        setError(byField.reason);
        setGeneral(rest);
      }
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  function submit() {
    if (locked) return;
    const problem = reasonProblem(reason);
    setError(problem ?? undefined);
    if (problem) return;
    void send(reason.trim());
  }

  async function verify(): Promise<Verification> {
    const current = await fetchDocumentExact(documentId);
    if (current.status === "CANCELLED") {
      finish(`${action.success} (xác nhận bằng cách đọc lại phiếu).`);
      return { message: "Phiếu đã được hủy.", canResend: false };
    }
    void client.invalidateQueries(NOT_ME);
    if (current.status === "DRAFT") {
      return { message: "Phiếu vẫn còn ở trạng thái nháp, nên lần gửi trước chưa được ghi. Có thể gửi lại đúng lý do đã nhập.", canResend: true };
    }
    return { message: "Phiếu không còn là nháp (đã được duyệt hoặc xử lý bởi người khác), nên không thể hủy nữa.", canResend: false };
  }

  const length = reason.trim().length;
  return (
    <Dialog
      open
      onOpenChange={(next) => (!next && !pending ? onClose() : undefined)}
      title={action.title}
      description={action.description}
    >
      <form
        noValidate
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Field label={action.reasonLabel} hint={`Bắt buộc, 3-${REASON_MAX} ký tự (${length}/${REASON_MAX}).`} error={error}>
          {(control) => (
            <Input
              {...control}
              value={reason}
              disabled={locked}
              autoComplete="off"
              onChange={(event) => {
                setReason(event.target.value);
                setError(undefined);
              }}
            />
          )}
        </Field>
        {general && <ErrorAlert error={general} />}
        {unknown !== null && <UnknownOutcome verify={verify} onResend={() => void send(unknown)} />}
        <div className="flex justify-end gap-2">
          <Button disabled={pending} onClick={onClose}>
            Đóng
          </Button>
          <Button type="submit" variant="danger" loading={pending} disabled={locked}>
            {action.confirmLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
