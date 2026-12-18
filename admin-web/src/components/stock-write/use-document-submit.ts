"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useSession } from "@/components/session/session-provider";
import { asApiError } from "@/lib/api";
import { classifyFailure } from "@/lib/form/failure";
import type { ApiError } from "@/lib/problem";
import { sendBody, sendExact, type ExactResponse } from "@/lib/raw-fetch";
import type { SendResult, useDraft } from "@/lib/use-draft";

type Draft<T> = ReturnType<typeof useDraft<T>>;

/**
 * Gửi phiếu: xem trước (không ghi), ghi sổ, gửi lại. Không biết gì về loại phiếu: nơi gọi đưa đường dẫn và thân request.
 * Bản xem trước gắn với đúng nội dung đã xem (`signature`), nên đổi nội dung hoặc phản hồi về muộn đều bị bỏ.
 */
export function useDocumentSubmit<T, P, D>({ draft, previewPath, writePath }: { draft: Draft<T>; previewPath: string; writePath: string }) {
  const { user } = useSession();
  const client = useQueryClient();
  const [preview, setPreview] = useState<{ signature: string; data: P } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [done, setDone] = useState<D | null>(null);

  function report(error: unknown) {
    const outcome = classifyFailure(error);
    if (outcome === "silent") return;
    const api = asApiError(error);
    // Hai mã 403 đều nghĩa là quyền hiện tại có thể đã khác: đọc lại vai trò.
    if (api.code === "FORBIDDEN" || api.code === "PERMISSION_DENIED") void client.invalidateQueries({ queryKey: ["me"] });
    setFailure(api);
  }

  async function runPreview(body: unknown, signature: string) {
    setPreviewing(true);
    setFailure(null);
    try {
      const response = await sendExact<P>(previewPath, { json: body, userId: user.id });
      setPreview({ signature, data: response.data });
    } catch (error) {
      setPreview(null);
      report(error);
    } finally {
      setPreviewing(false);
    }
  }

  const post = (body: string): Promise<ExactResponse<D>> => sendBody<D>(writePath, body, { userId: user.id });

  async function write(action: () => Promise<SendResult<ExactResponse<D>>>): Promise<D | null> {
    setFailure(null);
    try {
      const result = await action();
      if (result.status !== "sent") return null;
      setPreview(null);
      setDone(result.result.data);
      void client.invalidateQueries({ predicate: (query) => query.queryKey[0] !== "me" });
      return result.result.data;
    } catch (error) {
      report(error);
      return null;
    }
  }

  return {
    preview,
    previewing,
    runPreview,
    failure,
    done,
    /** Gọi khi dòng bị sửa, thêm hay xóa: lỗi theo chỉ số dòng không còn đúng chỗ. */
    clearFailure: () => setFailure(null),
    reset: () => {
      setFailure(null);
      setPreview(null);
      setDone(null);
    },
    submit: (payload: unknown, bodyOf: (requestId: string) => string) => write(() => draft.submit(payload, bodyOf, post)),
    resend: (amend?: (body: string) => string) => write(() => draft.resend(post, amend)),
  };
}
