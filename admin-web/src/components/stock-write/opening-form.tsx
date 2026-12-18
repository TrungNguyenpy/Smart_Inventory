"use client";

import Link from "next/link";
import { useEffect } from "react";
import { AccessDenied } from "@/components/form/form-parts";
import { useSession } from "@/components/session/session-provider";
import { stripPrices } from "@/lib/draft-prices";
import { canManageCatalog } from "@/lib/form/roles";
import { loadDraft } from "@/lib/draft-store";
import { InboundForm } from "./inbound-form";

/** Chỉ OWNER và MANAGER (docs/54 mục 1). Vai trò khác không dựng form và không gửi request nào; Backend vẫn trả 403. */
export function OpeningForm() {
  const { user } = useSession();
  return canManageCatalog(user.role) ? <InboundForm kind="OPENING" /> : <OpeningDenied userId={user.id} />;
}

/**
 * STAFF (kể cả vừa bị hạ khi đang có yêu cầu chưa rõ kết quả): gỡ giá khỏi mọi nháp có giá, giữ mã yêu cầu để đối soát,
 * không có nút gửi lại hay bỏ yêu cầu (docs/58 QĐ4).
 */
function OpeningDenied({ userId }: { userId: number }) {
  useEffect(() => {
    stripPrices(userId);
  }, [userId]);
  const pending = loadDraft<unknown>(userId, "opening");
  return (
    <div className="grid gap-3">
      <AccessDenied backHref="/" backLabel="Tổng quan" />
      {pending?.intent.unresolved && (
        <p role="status" className="max-w-xl text-[13px]">
          Có một phiếu tồn đầu chưa rõ kết quả, mã yêu cầu <span className="font-mono">{pending.intent.requestId}</span>. Giá nhập đã được gỡ khỏi trình duyệt. Đưa mã này cho quản lý để đối chiếu{" "}
          <Link href="/documents" className="text-accent underline underline-offset-4">
            Chứng từ
          </Link>
          .
        </p>
      )}
    </div>
  );
}
