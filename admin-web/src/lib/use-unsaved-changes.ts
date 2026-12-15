"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/**
 * Cảnh báo rời form chưa lưu (docs/43 mục 8, Q7): `beforeunload` (tải lại, đóng tab) và chặn bấm liên kết nội bộ.
 * Cố ý KHÔNG chèn mục lịch sử đệm để bắt nút Back của trình duyệt (kỹ thuật popstate làm sai hành vi Back/Forward):
 * Back và Forward không có cảnh báo khi form chưa lưu. Đây là giới hạn đã chấp nhận.
 */
export function useUnsavedChanges(dirty: boolean) {
  const router = useRouter();
  const [target, setTarget] = useState<string | null>(null);
  const allowed = useRef(false);

  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (allowed.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    const onClick = (event: MouseEvent) => {
      if (allowed.current || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      // Chặn ở pha capture để Next không điều hướng trước khi người dùng quyết định.
      event.preventDefault();
      event.stopPropagation();
      setTarget(`${url.pathname}${url.search}${url.hash}`);
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);

  return {
    /** Đường dẫn đang chờ người dùng quyết định rời hay ở lại. */
    pending: target,
    /** Nút Hủy hay "Quay lại": hỏi nếu chưa lưu, không thì đi ngay. */
    requestLeave: (href: string) => (dirty && !allowed.current ? setTarget(href) : router.push(href)),
    stay: () => setTarget(null),
    leave: () => {
      const href = target;
      allowed.current = true;
      setTarget(null);
      if (href) router.push(href);
    },
    /** Gọi ngay trước khi điều hướng sau khi lưu thành công: không hỏi nữa. */
    markSaved: () => {
      allowed.current = true;
    },
  };
}
