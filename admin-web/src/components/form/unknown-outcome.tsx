"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ErrorAlert } from "@/components/ui/error-alert";
import { asApiError } from "@/lib/api";
import type { ApiError } from "@/lib/problem";

export type Verification = {
  message: string;
  /** Đã đọc lại và chưa thấy thay đổi: cho gửi lại thủ công. */
  canResend: boolean;
  link?: { href: string; label: string };
};

type Props = {
  /** Đọc lại dữ liệu để biết lần gửi trước đã ghi hay chưa. Lỗi ném ra thì vẫn "chưa rõ". */
  verify: () => Promise<Verification>;
  /** Có thì hiện nút gửi lại sau khi kiểm tra cho thấy chưa ghi. Không có thì form tự dùng nút Lưu. */
  onResend?: () => void;
  resendLabel?: string;
};

/**
 * Chưa biết thao tác đã được ghi hay chưa. Không có "gửi lại không kiểm tra": phải đọc lại trước (docs/43 mục 6).
 * Một lần đọc lại không loại trừ được request còn đang bay ở máy chủ, nên thông báo nói rõ giới hạn đó.
 */
export function UnknownOutcome({ verify, onResend, resendLabel = "Gửi lại" }: Props) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [result, setResult] = useState<Verification | null>(null);

  async function check() {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    try {
      setResult(await verify());
    } catch (caught) {
      setResult(null);
      setFailure(asApiError(caught));
    }
    setBusy(false);
  }

  return (
    <div role="alert" className="grid gap-2 rounded-panel border border-warning bg-warning-soft px-3 py-2 text-[13px]">
      <p className="font-medium text-warning">Chưa biết thao tác đã được thực hiện hay chưa</p>
      <p>
        Mất kết nối hoặc máy chủ không trả lời đúng lúc. Đừng gửi lại ngay: hãy kiểm tra bằng cách đọc lại dữ liệu. Nếu máy chủ vẫn đang xử lý, kết quả có thể
        xuất hiện muộn hơn; khi nghi ngờ hãy mở danh sách để xem.
      </p>
      {failure && <ErrorAlert error={failure} />}
      {result && (
        <p role="status" className="text-ink">
          {result.message}{" "}
          {result.link && (
            <Link href={result.link.href} className="text-accent underline-offset-4 hover:underline">
              {result.link.label}
            </Link>
          )}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" loading={busy} onClick={() => void check()}>
          Kiểm tra
        </Button>
        {onResend && result?.canResend && (
          <Button size="sm" variant="primary" onClick={onResend}>
            {resendLabel}
          </Button>
        )}
      </div>
    </div>
  );
}
