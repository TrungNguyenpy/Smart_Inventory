"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

/** Một lần ghi lên URL mà `useSearchParams()` chưa phản ánh. */
type Pending = { query: string; at: number; landed: boolean };

/** `router.replace` bất đồng bộ; quá lâu mà URL không về thì coi như bị hủy và theo URL thật. */
const PENDING_TTL_MS = 2000;

/**
 * Bộ lọc và trang nằm trên URL: tải lại, Back và gửi link đều giữ được.
 * Trang dùng hook này phải bọc trong `<Suspense>` (yêu cầu của `useSearchParams`).
 *
 * Các lần ghi liên tiếp dựng từ **lần ghi gần nhất** chứ không từ ảnh chụp URL của lần render trước (B12): nếu không,
 * `reset()` rồi `setFilter()` ngay làm bộ lọc vừa xóa sống lại. Trạng thái "đã ghi, URL chưa về" bị bỏ khi URL đổi sang
 * giá trị không phải do mình ghi (Back, Forward, liên kết), khi rời trang và sau `PENDING_TTL_MS`.
 */
export function useListParams<K extends string>(keys: readonly K[]) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const current = search.toString();
  const pending = useRef<Pending[]>([]);
  const shown = useRef(current);

  useEffect(() => {
    shown.current = current;
    const list = pending.current;
    if (list.length === 0) return;
    const index = list.findIndex((item) => item.query === current && !item.landed);
    if (index < 0) {
      // URL đổi sang giá trị lạ (Back/Forward, liên kết) hoặc tiếng vọng đã dùng rồi: theo URL thật.
      pending.current = [];
    } else if (index === list.length - 1) {
      pending.current = [];
    } else {
      // Phản hồi của lần ghi cũ đến trước lần ghi mới nhất: lần ghi mới nhất vẫn là ý định hiện tại.
      pending.current = list.map((item, position) => (position <= index ? { ...item, landed: true } : item));
    }
  }, [current]);

  useEffect(() => {
    pending.current = [];
  }, [pathname]);

  const values = Object.fromEntries(keys.map((key) => [key, search.get(key) ?? ""])) as Record<K, string>;
  const page = Math.max(0, Math.trunc(Number(search.get("page")) || 0));

  function replace(change: (next: URLSearchParams) => void) {
    const now = Date.now();
    const live = pending.current.filter((item) => now - item.at < PENDING_TTL_MS);
    const base = live.length > 0 ? live[live.length - 1]!.query : shown.current;
    const next = new URLSearchParams(base);
    change(next);
    const query = next.toString();
    if (query === base) {
      pending.current = live;
      return; // Không đổi gì: không ghi, nên cũng không để lại trạng thái chờ không bao giờ đáp xuống.
    }
    pending.current = [...live, { query, at: now, landed: false }];
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  return {
    values,
    page,
    active: keys.some((key) => values[key] !== ""),
    /** Đổi bộ lọc luôn về trang đầu. */
    setFilter: (key: K, value: string) =>
      replace((next) => {
        if (value) next.set(key, value);
        else next.delete(key);
        next.delete("page");
      }),
    setPage: (value: number) =>
      replace((next) => {
        if (value > 0) next.set("page", String(value));
        else next.delete("page");
      }),
    reset: () =>
      replace((next) => {
        for (const key of keys) next.delete(key);
        next.delete("page");
      }),
  };
}
