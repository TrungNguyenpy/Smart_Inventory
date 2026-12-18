"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRef, useState } from "react";
import { UnknownOutcome, type Verification } from "@/components/form/unknown-outcome";
import { ShortageList } from "@/components/stock-write/issue-preview-panel";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ErrorAlert } from "@/components/ui/error-alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { asApiError } from "@/lib/api";
import { reasonProblem, REASON_MAX } from "@/lib/document-cancel";
import { fetchDocumentExact, statusLabel, type DocumentDetail } from "@/lib/documents";
import { classifyFailure, splitErrors } from "@/lib/form/failure";
import { formatDateTime } from "@/lib/format";
import type { ApiError } from "@/lib/problem";
import { sendBody } from "@/lib/raw-fetch";
import { stringifyExact } from "@/lib/exact-json";
import { canOpenDocument } from "@/lib/stock-write";
import { newIntent, prepareSend, settleFailure, type WriteIntent } from "@/lib/write-intent";
import { shortagesOf } from "@/lib/issue-preview";

/** Mọi dữ liệu có thể đã đổi sau khi ghi; chỉ giữ lại `me`. */
const NOT_ME = { predicate: (query: { queryKey: readonly unknown[] }) => query.queryKey[0] !== "me" };
const link = "text-accent underline-offset-4 hover:underline";

type WriteProps = {
  title: string;
  description: string;
  reasonLabel: string;
  confirmLabel: string;
  /** Đường dẫn ghi và phần thân (không gồm `requestId`, do `write-intent` quản lý). */
  path: string;
  payloadOf: (reason: string) => Record<string, unknown>;
  /** ID người đang thao tác (bắt buộc cho request ghi qua proxy). */
  actorId: number;
  /** Đọc lại dữ liệu để biết lần gửi trước đã ghi hay chưa. Không được khẳng định ai là người thực hiện nếu chưa có bằng chứng. */
  verify: () => Promise<Verification>;
  onClose: () => void;
  onDone: (document: DocumentDetail) => void;
};

/**
 * Hộp thoại ghi có lý do cho đảo phiếu (yêu cầu, duyệt). Khác hộp thoại hủy ở chỗ có `requestId` idempotency:
 * - Cùng nội dung: giữ nguyên `requestId` và thân request khi gửi lại (thân dựng lại từ đúng payload đã gửi).
 * - Sau khi Backend từ chối rõ ràng rồi đổi lý do: `requestId` mới. Đổi lý do khi một lần gửi chưa rõ kết quả: bị chặn, phải Kiểm tra.
 * - Số lượng trong lỗi `INSUFFICIENT_STOCK` đi qua `sendBody` nên giữ nguyên chữ số (64 bit).
 */
function ReasonWriteDialog({ title, description, reasonLabel, confirmLabel, path, payloadOf, actorId, verify, onClose, onDone }: WriteProps) {
  const client = useQueryClient();
  const busy = useRef(false);
  const intent = useRef<WriteIntent>(newIntent());
  /** Payload của lần gửi gần nhất: gửi lại luôn dùng đúng payload này, không dùng ô nhập hiện tại. */
  const sent = useRef<Record<string, unknown> | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [general, setGeneral] = useState<ApiError | null>(null);
  const [pending, setPending] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const locked = pending || unknown;

  async function post(payload: Record<string, unknown>) {
    if (busy.current) return;
    const prepared = prepareSend(intent.current, payload);
    if (prepared.blocked) {
      setUnknown(true); // lần gửi trước chưa rõ kết quả: phải Kiểm tra trước, không gửi nội dung khác
      return;
    }
    busy.current = true;
    intent.current = prepared.intent;
    sent.current = payload;
    setPending(true);
    setGeneral(null);
    setUnknown(false);
    try {
      const body = stringifyExact({ requestId: prepared.intent.requestId, ...payload });
      const response = await sendBody<DocumentDetail>(path, body, { userId: actorId });
      intent.current = { ...intent.current, unresolved: false };
      void client.invalidateQueries(NOT_ME);
      onDone(response.data);
    } catch (caught) {
      intent.current = settleFailure(prepared, caught);
      const outcome = classifyFailure(caught);
      if (outcome === "unknown") {
        setUnknown(true);
      } else if (outcome === "rejected") {
        const failure = asApiError(caught);
        // Quyền, trạng thái hoặc tồn kho đã đổi: đọc lại vai trò và dữ liệu để trang và nút khớp thực tế.
        if (failure.code === "FORBIDDEN" || failure.code === "PERMISSION_DENIED") void client.invalidateQueries({ queryKey: ["me"] });
        if (failure.status === 404 || failure.status === 409 || failure.code === "PERMISSION_DENIED") void client.invalidateQueries(NOT_ME);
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
    void post(payloadOf(reason.trim()));
  }

  const length = reason.trim().length;
  return (
    <Dialog open onOpenChange={(next) => (!next && !pending ? onClose() : undefined)} title={title} description={description}>
      <form
        noValidate
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Field label={reasonLabel} hint={`Bắt buộc, 3-${REASON_MAX} ký tự (${length}/${REASON_MAX}).`} error={error}>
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
        {general && <Failure error={general} />}
        {unknown && <UnknownOutcome verify={verify} onResend={() => sent.current && void post(sent.current)} />}
        <div className="flex justify-end gap-2">
          <Button disabled={pending} onClick={onClose}>
            Đóng
          </Button>
          <Button type="submit" variant="primary" loading={pending} disabled={locked}>
            {confirmLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Lỗi Backend kèm chi tiết có cấu trúc: thiếu hàng, yêu cầu đang chờ, xung đột kiểm kê. Chỉ hiển thị số Backend trả. */
function Failure({ error }: { error: ApiError }) {
  const shortages = error.code === "INSUFFICIENT_STOCK" ? shortagesOf(error.extensions) : [];
  const pending = error.extensions.pendingReversalId;
  const stocktakes = Array.isArray(error.extensions.stocktakeIds) ? (error.extensions.stocktakeIds as unknown[]) : [];
  return (
    <div className="grid gap-2">
      <ErrorAlert error={error} />
      {shortages.length > 0 && <ShortageList items={shortages} />}
      {error.code === "REVERSAL_PENDING" && typeof pending === "number" && canOpenDocument(pending) && (
        <p className="text-[13px]">
          Yêu cầu đảo đang chờ:{" "}
          <Link href={`/documents/${pending}`} className={link}>
            #{pending}
          </Link>
        </p>
      )}
      {error.code === "STOCKTAKE_CONFLICT" && stocktakes.length > 0 && (
        <p className="text-[13px]">
          Đợt kiểm kê liên quan:{" "}
          {stocktakes
            .filter((id): id is number => typeof id === "number" && canOpenDocument(id))
            .map((id) => (
              <Link key={id} href={`/documents/${id}`} className={`${link} mr-2`}>
                #{id}
              </Link>
            ))}
        </p>
      )}
    </div>
  );
}

type RequestProps = { original: Pick<DocumentDetail, "id">; actorId: number; onClose: () => void; onDone: (reversal: DocumentDetail) => void };

/** Yêu cầu đảo phiếu gốc. Gửi `{requestId, documentId, reason}` (đúng tên trường của Backend `ReversalRequest`). */
export function ReversalRequestDialog({ original, actorId, onClose, onDone }: RequestProps) {
  const client = useQueryClient();
  async function verify(): Promise<Verification> {
    const current = await fetchDocumentExact(original.id);
    void client.invalidateQueries(NOT_ME);
    if (current.reversal) {
      const where = current.reversal.status === "DRAFT" ? "yêu cầu đảo đang chờ duyệt" : "phiếu đảo đã ghi sổ";
      return {
        message: `Phiếu gốc hiện có ${where} #${current.reversal.id}. Chưa có bằng chứng đó là kết quả của lần gửi này, nên không thể khẳng định do bạn tạo; có thể do thao tác khác hoặc người khác.`,
        canResend: false,
        link: canOpenDocument(current.reversal.id) ? { href: `/documents/${current.reversal.id}`, label: `Mở phiếu #${current.reversal.id}` } : undefined,
      };
    }
    if (current.status !== "POSTED") {
      return { message: `Phiếu gốc hiện ở trạng thái "${statusLabel(current.status, current.type)}", không còn đảo được.`, canResend: false };
    }
    return {
      message: "Chưa thấy yêu cầu đảo nào trên phiếu gốc, nên chưa có bằng chứng lần gửi trước đã được ghi. Có thể gửi lại đúng lý do cũ với cùng mã yêu cầu: nếu máy chủ đã nhận thì nhận lại đúng kết quả cũ, không tạo thêm.",
      canResend: true,
    };
  }
  return (
    <ReasonWriteDialog
      title="Yêu cầu đảo phiếu"
      description={`Gửi yêu cầu đảo phiếu #${original.id}. Chưa ghi sổ cho tới khi một OWNER hoặc MANAGER khác duyệt; người yêu cầu không tự duyệt được.`}
      reasonLabel="Lý do yêu cầu đảo"
      confirmLabel="Gửi yêu cầu"
      path="/api/reversals"
      payloadOf={(reason) => ({ documentId: original.id, reason })}
      actorId={actorId}
      verify={verify}
      onClose={onClose}
      onDone={onDone}
    />
  );
}

type ApproveProps = { reversal: Pick<DocumentDetail, "id" | "reversesDocumentId">; actorId: number; onClose: () => void; onDone: (reversal: DocumentDetail) => void };

/** Duyệt phiếu đảo. Gửi `{requestId, reason}` tới `/api/reversals/{id}/approve`. */
export function ReversalApproveDialog({ reversal, actorId, onClose, onDone }: ApproveProps) {
  const client = useQueryClient();
  async function verify(): Promise<Verification> {
    const current = await fetchDocumentExact(reversal.id);
    void client.invalidateQueries(NOT_ME);
    const decided = current.decision ? ` (${current.decision.action === "APPROVE" ? "duyệt" : "hủy"} bởi ${current.decision.by.fullName} lúc ${formatDateTime(current.decision.at)})` : "";
    if (current.status === "POSTED") {
      return { message: `Phiếu đảo #${reversal.id} đã được ghi sổ${decided}. Chưa có bằng chứng đó là kết quả của lần gửi này, nên không thể khẳng định do bạn duyệt.`, canResend: false };
    }
    if (current.status === "CANCELLED") {
      return { message: `Yêu cầu đảo #${reversal.id} đã bị hủy${decided}, nên không thể duyệt nữa.`, canResend: false };
    }
    return { message: "Phiếu đảo vẫn đang chờ duyệt, nên chưa có bằng chứng lần gửi trước đã được ghi. Có thể gửi lại đúng lý do cũ với cùng mã yêu cầu.", canResend: true };
  }
  const original = reversal.reversesDocumentId !== null ? `phiếu gốc #${reversal.reversesDocumentId}` : "phiếu gốc";
  return (
    <ReasonWriteDialog
      title="Duyệt đảo phiếu"
      description={`Duyệt sẽ ghi sổ biến động âm đúng bằng ${original}, và ${original} chuyển sang "Đã đảo". Không hoàn tác được.`}
      reasonLabel="Lý do duyệt"
      confirmLabel="Duyệt đảo"
      path={`/api/reversals/${reversal.id}/approve`}
      payloadOf={(reason) => ({ reason })}
      actorId={actorId}
      verify={verify}
      onClose={onClose}
      onDone={onDone}
    />
  );
}
