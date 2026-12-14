"use client";

import { Button } from "@/components/ui/button";

export default function PageError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div role="alert" className="grid justify-items-start gap-2">
      <p className="font-medium">Trang gặp lỗi</p>
      <p className="text-muted">Thử tải lại phần này. Nếu vẫn lỗi, tải lại cả trang.</p>
      <Button onClick={reset}>Thử lại</Button>
    </div>
  );
}
