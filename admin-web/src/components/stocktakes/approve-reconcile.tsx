"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState, useSyncExternalStore } from "react";
import { UnknownOutcome, type Verification } from "@/components/form/unknown-outcome";
import { useSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { asApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { discardApprove, isSending, resendApprove, snapshot, subscribe, unresolvedApprove } from "@/lib/stocktake-approve";
import { fetchBlindSummary } from "@/lib/stocktake-count";
import { conflictOf, type ApprovalResult, type Conflict } from "@/lib/stocktake-review";
import { ApproveConflicts } from "./approve-conflicts";

export const IDEMPOTENCY_TEXT =
  "Mã yêu cầu của lần gửi này đã được máy chủ ghi nhận cho một nội dung khác (ví dụ lý do khác, có thể từ tab khác). Ứng dụng không tự đổi mã yêu cầu. Hãy kiểm tra kết quả của đợt, rồi chỉ bỏ yêu cầu cũ để nhập lại khi chắc chắn lần gửi cũ không còn cần.";

/**
 * Đối soát lần duyệt chưa rõ kết quả (docs/74 N5). Đọc từ kho nháp nên luôn hiện, kể cả khi đợt đã đóng. Quy trình: Kiểm tra, rồi Gửi lại ĐÚNG
 * nội dung cũ (cùng người gửi, `requestId` và lý do). Trạng thái POSTED của đợt KHÔNG được coi là bằng chứng lần gửi của mình thành công:
 * chỉ phản hồi 200 của chính request gửi lại mới chứng minh. Không bao giờ tự gửi lại, không tự sinh `requestId` mới.
 */
export function ApproveReconcile({ stocktakeId, onResolved }: { stocktakeId: number; onResolved: (result: ApprovalResult) => void }) {
  const { user } = useSession();
  const client = useQueryClient();
  useSyncExternalStore(subscribe, snapshot, () => 0);
  const draft = unresolvedApprove(user.id, stocktakeId);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<{ text: string; conflict: Conflict | null } | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const [accepted, setAccepted] = useState(false);
  if (!draft && !notice && !error) return null;

  async function verify(): Promise<Verification> {
    const view = await fetchBlindSummary(stocktakeId);
    if (view.status === "DRAFT") {
      return {
        message:
          "Đợt vẫn đang kiểm: chưa có bằng chứng lần duyệt đã được ghi. Nếu máy chủ vẫn đang xử lý, kết quả có thể xuất hiện muộn. Gửi lại đúng nội dung cũ là an toàn vì máy chủ nhận theo mã yêu cầu cũ.",
        canResend: true,
      };
    }
    if (view.status === "POSTED") {
      return {
        message:
          "Đợt đã ghi sổ, nhưng điều đó không cho biết lần gửi này hay một người khác đã duyệt. Gửi lại đúng nội dung cũ: nếu là lần của tài khoản này, máy chủ trả lại kết quả; nếu không, máy chủ báo đợt đã được duyệt.",
        canResend: true,
      };
    }
    return { message: "Đợt đã bị hủy nên lần gửi này không thể đã duyệt thành công. Gửi lại sẽ bị máy chủ từ chối; có thể bỏ yêu cầu cũ.", canResend: true };
  }

  async function resend() {
    setError(null);
    setNotice(null);
    try {
      const outcome = await resendApprove({ userId: user.id, stocktakeId });
      if (outcome.status === "sent") {
        setNotice("Máy chủ xác nhận lần duyệt (kết quả được trả lại theo mã yêu cầu đã gửi).");
        onResolved(outcome.response.result);
      }
    } catch (caught) {
      const failure = asApiError(caught);
      if (failure.code === "PERMISSION_DENIED" || failure.code === "FORBIDDEN") void client.invalidateQueries({ queryKey: ["me"] });
      if (failure.code === "STATE_CONFLICT") void client.invalidateQueries({ predicate: (query) => query.queryKey[0] !== "me" });
      setError({ text: failure.code === "IDEMPOTENCY_CONFLICT" ? IDEMPOTENCY_TEXT : failure.detail, conflict: conflictOf(failure) });
    }
  }

  const sending = isSending(stocktakeId);
  return (
    <section aria-label="Đối soát lần duyệt chưa rõ kết quả" className="grid gap-2 rounded-panel border border-warning bg-warning-soft px-3 py-2 text-[13px]">
      {draft && (
        <>
          <p className="font-medium text-warning">Có một lần duyệt chưa rõ kết quả</p>
          <p>
            Đã gửi lúc {formatDateTime(draft.sent?.at)} với lý do &quot;{draft.data.reason}&quot;. Chưa biết máy chủ đã ghi hay chưa nên không duyệt thêm được. Kiểm tra, rồi gửi lại đúng nội dung cũ; ứng dụng không tự gửi lại.
          </p>
          <p className="text-muted">
            Mã yêu cầu: <code className="font-mono">{draft.intent.requestId}</code>
          </p>
          {draft.data.lastCode === "IDEMPOTENCY_CONFLICT" && (
            <p role="alert" className="text-danger">
              {IDEMPOTENCY_TEXT}
            </p>
          )}
          <UnknownOutcome verify={verify} onResend={() => void resend()} resendLabel="Gửi lại đúng nội dung cũ" />
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="ghost" disabled={sending} onClick={() => (setAccepted(false), setDiscarding(!discarding))}>
              Bỏ yêu cầu cũ
            </Button>
          </div>
          {discarding && (
            <div className="grid gap-1.5">
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />
                <span>Tôi đã kiểm tra kết quả của đợt và chấp nhận rủi ro duyệt trùng.</span>
              </label>
              <div>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={!accepted}
                  onClick={() => {
                    discardApprove(user.id, stocktakeId);
                    setDiscarding(false);
                    setNotice("Đã bỏ yêu cầu cũ. Lần duyệt tiếp theo dùng mã yêu cầu mới.");
                  }}
                >
                  Bỏ yêu cầu cũ, nhập lại
                </Button>
              </div>
            </div>
          )}
        </>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && (
        <>
          <p role="alert" className="text-danger">
            {error.text}
          </p>
          {error.conflict && <ApproveConflicts stocktakeId={stocktakeId} conflict={error.conflict} />}
        </>
      )}
    </section>
  );
}
