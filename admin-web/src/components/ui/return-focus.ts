"use client";

import { useRef } from "react";

/**
 * Trả tiêu điểm về phần tử đã mở hộp thoại khi hộp đóng.
 * Radix chỉ trả tiêu điểm về `Dialog.Trigger`/`AlertDialog.Trigger`; các hộp thoại của ứng dụng được mở bằng state (không có Trigger),
 * nên sau Esc hoặc Hủy tiêu điểm bị mất (rơi về `body`). Ghi nhớ phần tử đang giữ tiêu điểm lúc hộp mở và trả lại khi đóng, nếu nó còn trong trang.
 * Không đổi focus trap, Esc hay điều kiện khóa khi đang gửi: chỉ xử lý điểm đáp của tiêu điểm lúc đóng.
 */
export function useReturnFocus() {
  const opener = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: () => {
      const active = document.activeElement;
      opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
    },
    onCloseAutoFocus: (event: Event) => {
      const target = opener.current;
      opener.current = null;
      if (target?.isConnected) {
        event.preventDefault();
        target.focus();
      }
    },
  };
}
