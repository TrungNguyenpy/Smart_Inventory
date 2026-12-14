"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

/**
 * Bộ lọc và trang nằm trên URL: tải lại, Back và gửi link đều giữ được.
 * Trang dùng hook này phải bọc trong `<Suspense>` (yêu cầu của `useSearchParams`).
 */
export function useListParams<K extends string>(keys: readonly K[]) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();

  const values = Object.fromEntries(keys.map((key) => [key, search.get(key) ?? ""])) as Record<K, string>;
  const page = Math.max(0, Math.trunc(Number(search.get("page")) || 0));

  function replace(change: (next: URLSearchParams) => void) {
    const next = new URLSearchParams(search.toString());
    change(next);
    const query = next.toString();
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
