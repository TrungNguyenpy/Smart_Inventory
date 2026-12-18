"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";

type Props = {
  requestId: string;
  sentAt: string | undefined;
  /** Tóm tắt nội dung đã gửi, do loại phiếu cung cấp (không được chứa dữ liệu người xem không có quyền). */
  summary: ReactNode;
  pending: boolean;
  /** Có giá trị: không cho gửi lại, kèm lý do. */
  resendBlocked?: string;
  /** Có giá trị: người dùng không được bỏ yêu cầu này, kèm lý do. */
  discardBlocked?: string;
  onResend: () => void;
  onDiscard: () => void;
};

/** Lần ghi chưa biết Backend đã nhận hay chưa: chỉ gửi lại đúng nội dung cũ, hoặc người dùng chủ động bỏ. */
export function UnresolvedPanel({ requestId, sentAt, summary, pending, resendBlocked, discardBlocked, onResend, onDiscard }: Props) {
  const [checked, setChecked] = useState(false);
  return (
    <section aria-label="Chưa rõ kết quả" className="grid gap-2 rounded-panel border border-danger bg-danger-soft p-3 text-[13px]">
      <h2 className="text-base font-semibold">Chưa rõ kết quả lần ghi trước</h2>
      <p>Backend có thể đã ghi phiếu này. Đừng nhập lại phiếu trước khi biết chắc.</p>
      <p className="text-muted">
        Gửi lúc {formatDateTime(sentAt)} · Mã yêu cầu <code className="font-mono select-all">{requestId}</code>
      </p>
      {summary}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" loading={pending} disabled={resendBlocked !== undefined} onClick={onResend}>
          Gửi lại đúng nội dung cũ
        </Button>
        <Link href="/documents" className="text-accent underline underline-offset-4">
          Kiểm tra Chứng từ
        </Link>
      </div>
      {resendBlocked && <p role="alert">{resendBlocked}</p>}
      {discardBlocked ? (
        <p className="border-t border-line pt-2">{discardBlocked}</p>
      ) : (
      <div className="grid gap-2 border-t border-line pt-2">
        <p>
          Tạo yêu cầu mới <strong>có thể làm trùng phiếu</strong>. Chưa thấy phiếu trong Chứng từ không chứng minh chắc chắn là chưa ghi: yêu cầu cũ có thể vẫn đang được xử lý.
        </p>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} />
          Tôi đã kiểm tra Chứng từ cùng người có quyền phù hợp và chấp nhận rủi ro trùng phiếu
        </label>
        <div>
          <Button disabled={!checked || pending} onClick={onDiscard}>
            Bỏ yêu cầu cũ, tạo yêu cầu mới
          </Button>
        </div>
      </div>
      )}
    </section>
  );
}
