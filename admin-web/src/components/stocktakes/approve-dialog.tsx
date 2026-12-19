"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRef, useState } from "react";
import { useSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ErrorAlert } from "@/components/ui/error-alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { asApiError } from "@/lib/api";
import { reasonProblem, REASON_MAX } from "@/lib/document-cancel";
import { classifyFailure, splitErrors } from "@/lib/form/failure";
import { formatQuantity } from "@/lib/format";
import type { ApiError } from "@/lib/problem";
import { loadApprove, refreshStatusAfterConflict, submitApprove } from "@/lib/stocktake-approve";
import { conflictOf, type ApprovalResult, type Conflict, type ReviewView } from "@/lib/stocktake-review";
import { ApproveConflicts } from "./approve-conflicts";

const link = "text-accent underline-offset-4 hover:underline";

export const COUNTER_RULE_TEXT = "Người đã từng đếm bất kỳ dòng nào của đợt này (kể cả số đếm sau đó bị thay bằng lần đếm khác) không được duyệt đợt đó; máy chủ sẽ từ chối.";

type Props = {
  stocktakeId: number;
  summary: ReviewView["summary"];
  unlistedTotal: number;
  onClose: () => void;
  onApproved: (result: ApprovalResult) => void;
};

/**
 * Hộp thoại duyệt (docs/74 N4, N6). Máy chủ quyết định mọi điều kiện nghiệp vụ: ở đây chỉ **cảnh báo** khi còn dòng chưa đếm hoặc lô chưa có dòng,
 * không khóa nút. Lý do được giữ nguyên sau mỗi lần bị từ chối. Lần gửi chưa rõ kết quả đóng hộp thoại và chuyển sang khung đối soát.
 */
export function ApproveDialog({ stocktakeId, summary, unlistedTotal, onClose, onApproved }: Props) {
  const { user } = useSession();
  const client = useQueryClient();
  const busy = useRef(false);
  const [reason, setReason] = useState(() => loadApprove(user.id, stocktakeId)?.data.reason ?? "");
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [general, setGeneral] = useState<ApiError | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [pending, setPending] = useState(false);

  async function submit() {
    if (busy.current) return;
    const problem = reasonProblem(reason);
    setFieldError(problem ?? undefined);
    if (problem) return;
    busy.current = true;
    setPending(true);
    setGeneral(null);
    setConflict(null);
    try {
      const outcome = await submitApprove({ userId: user.id, stocktakeId, reason });
      if (outcome.status === "sent") onApproved(outcome.response.result);
      else if (outcome.status === "blocked") setFieldError("Còn lần duyệt chưa rõ kết quả với lý do khác: hãy đối soát trước (khung phía trên).");
    } catch (caught) {
      const outcome = classifyFailure(caught);
      if (outcome === "unknown") {
        // Chưa rõ (mất mạng, 5xx, IDEMPOTENCY_CONFLICT): bản ghi "chưa rõ" đã nằm trong kho nháp, khung đối soát nhận tiếp.
        onClose();
      } else if (outcome === "rejected") {
        const failure = asApiError(caught);
        if (failure.code === "PERMISSION_DENIED" || failure.code === "FORBIDDEN") void client.invalidateQueries({ queryKey: ["me"] });
        if (failure.code === "STATE_CONFLICT") void refreshStatusAfterConflict(client, stocktakeId);
        const found = conflictOf(failure);
        if (found) setConflict(found);
        const { byField, general: rest } = splitErrors(caught, ["reason"]);
        setFieldError(byField.reason);
        setGeneral(rest);
      }
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  const length = reason.trim().length;
  const incomplete = summary.uncounted > 0 || unlistedTotal > 0;
  return (
    <Dialog
      open
      onOpenChange={(next) => (!next && !pending ? onClose() : undefined)}
      title="Duyệt và ghi sổ đợt kiểm kê"
      description="Ghi sổ các điều chỉnh tồn kho theo số đếm. Thao tác này không hoàn tác bằng chức năng đảo phiếu."
    >
      <form
        noValidate
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
          <dt className="text-muted">Tổng dòng</dt>
          <dd className="tabular-nums">{formatQuantity(summary.lines)}</dd>
          <dt className="text-muted">Đã đếm</dt>
          <dd className="tabular-nums">{formatQuantity(summary.counted)}</dd>
          <dt className="text-muted">Chưa đếm</dt>
          <dd className="tabular-nums">{formatQuantity(summary.uncounted)}</dd>
          <dt className="text-muted">Dòng có chênh lệch</dt>
          <dd className="tabular-nums">{formatQuantity(summary.withVariance)}</dd>
          <dt className="text-muted">Lô chưa có dòng</dt>
          <dd className="tabular-nums">{formatQuantity(unlistedTotal)}</dd>
        </dl>
        {incomplete && (
          <p role="status" className="rounded-panel border border-warning bg-warning-soft px-3 py-2 text-[13px] text-warning">
            Còn dòng chưa đếm hoặc lô chưa có dòng. Máy chủ sẽ từ chối nếu đợt chưa đầy đủ; bạn vẫn có thể thử và đọc danh sách lý do.
          </p>
        )}
        <p className="text-[13px] text-muted">{COUNTER_RULE_TEXT}</p>
        <Field label="Lý do duyệt" hint={`Bắt buộc, 3-${REASON_MAX} ký tự (${length}/${REASON_MAX}).`} error={fieldError}>
          {(control) => (
            <Input
              {...control}
              value={reason}
              disabled={pending}
              autoComplete="off"
              onChange={(event) => {
                setReason(event.target.value);
                setFieldError(undefined);
              }}
            />
          )}
        </Field>
        {general && (
          <div className="grid gap-1.5">
            <ErrorAlert error={general} />
            {general.code === "STATE_CONFLICT" && (
              <p className="text-[13px]">
                Đợt không còn ở trạng thái đang kiểm.{" "}
                <Link href={`/stocktakes/${stocktakeId}`} className={link}>
                  Xem trạng thái và kết quả
                </Link>
              </p>
            )}
            {general.code === "STOCKTAKE_CONFLICT" && (
              <p className="text-[13px]">
                Đợt này không duyệt được. Hãy hủy đợt tại{" "}
                <Link href={`/documents/${stocktakeId}`} className={link}>
                  chi tiết chứng từ
                </Link>{" "}
                và tạo đợt kiểm kê mới.
              </p>
            )}
          </div>
        )}
        {conflict && <ApproveConflicts stocktakeId={stocktakeId} conflict={conflict} />}
        <div className="flex justify-end gap-2">
          <Button disabled={pending} onClick={onClose}>
            Đóng
          </Button>
          <Button type="submit" variant="primary" loading={pending}>
            Duyệt và ghi sổ
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
