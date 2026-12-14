"use client";

import { useState } from "react";
import type { ApiError } from "@/lib/problem";
import { Button } from "./button";

/** Hiện `detail` và mã dò log; cho sao chép để tìm trong log. */
export function ErrorAlert({ error }: { error: ApiError }) {
  const [copied, setCopied] = useState<string | null>(null);
  const id = error.correlationId;

  return (
    <div role="alert" className="rounded-panel border border-danger bg-danger-soft px-3 py-2 text-[13px]">
      <p className="text-danger">{error.detail}</p>
      {id && (
        <p className="mt-1 flex flex-wrap items-center gap-2 text-muted">
          <span>
            Mã dò log: <code className="font-mono">{id}</code>
          </span>
          {/* clipboard chỉ có trên HTTPS hoặc localhost; qua LAN HTTP người dùng bôi đen để chép. */}
          <Button size="sm" variant="ghost" onClick={() => void navigator.clipboard?.writeText(id).then(() => setCopied(id))}>
            {copied === id ? "Đã chép" : "Chép"}
          </Button>
        </p>
      )}
    </div>
  );
}
