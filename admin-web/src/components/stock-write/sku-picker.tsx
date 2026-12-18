"use client";

import { useQuery } from "@tanstack/react-query";
import { useId, useState, type KeyboardEvent } from "react";
import { Input } from "@/components/ui/input";
import { apiFetch } from "@/lib/api";
import { CATALOG_KEY } from "@/lib/catalog";
import { cn } from "@/lib/cn";
import { withQuery } from "@/lib/inventory";
import type { Page } from "@/lib/page";
import type { SkuListItem } from "@/lib/skus";

type Props = {
  label: string;
  /** Nhãn của SKU đang chọn, rỗng nếu chưa chọn. */
  selected: string;
  error?: string;
  disabled?: boolean;
  /** Xuất kho cần chọn cả SKU vô hiệu còn tồn (docs/60 QĐ2). Mặc định chỉ SKU đang hoạt động. */
  includeInactive?: boolean;
  onSelect: (sku: SkuListItem | null) => void;
};

/** Ô chọn SKU (mặc định chỉ SKU đang hoạt động): gõ mã hoặc tên, mũi tên để di chuyển, Enter để chọn, Esc để đóng. */
export function SkuPicker({ label, selected, error, disabled, includeInactive = false, onSelect }: Props) {
  const id = useId();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const q = text.trim();
  const path = withQuery("/api/skus", { q, active: includeInactive ? undefined : "true", size: 10 });
  const results = useQuery({
    queryKey: [CATALOG_KEY, "sku-picker", path],
    queryFn: ({ signal }) => apiFetch<Page<SkuListItem>>(path, { signal }),
    enabled: open && q !== "",
  });
  const items = results.data?.items ?? [];
  const shown = open && q !== "";

  function choose(sku: SkuListItem) {
    onSelect(sku);
    setText("");
    setOpen(false);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (!shown) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActive((current) => Math.max(0, Math.min(items.length - 1, current + (event.key === "ArrowDown" ? 1 : -1))));
    } else if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      const sku = items[active];
      if (sku) choose(sku);
    } else if (event.key === "Escape") setOpen(false);
  }

  return (
    <div className="relative grid gap-1">
      <label htmlFor={id} className="text-[13px] font-medium">
        {label}
      </label>
      <Input
        id={id}
        role="combobox"
        aria-expanded={shown}
        aria-controls={`${id}-list`}
        aria-activedescendant={shown && items[active] ? `${id}-${active}` : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        autoComplete="off"
        placeholder="Gõ mã hoặc tên"
        disabled={disabled}
        value={open ? text : selected}
        onFocus={(event) => {
          event.target.select(); // gõ tiếp thì thay nhãn đang chọn, không nối vào sau
          setText("");
          setOpen(false);
        }}
        onChange={(event) => {
          setText(event.target.value);
          setOpen(true);
          setActive(0);
          if (selected) onSelect(null);
        }}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      {shown && (
        <ul id={`${id}-list`} role="listbox" aria-label={label} className="absolute top-full z-10 mt-1 max-h-60 w-full min-w-64 overflow-y-auto rounded-panel border border-line bg-surface shadow-overlay">
          {items.map((sku, index) => (
            <li
              key={sku.id}
              id={`${id}-${index}`}
              role="option"
              aria-selected={index === active}
              className={cn("cursor-pointer px-2.5 py-1.5 text-[13px]", index === active && "bg-subtle")}
              // `mousedown` chạy trước `blur`, nên chọn được bằng chuột.
              onMouseDown={(event) => {
                event.preventDefault();
                choose(sku);
              }}
            >
              <span className="font-mono">{sku.code}</span> {sku.name}
              {!sku.active && <span className="text-muted"> (vô hiệu)</span>}
            </li>
          ))}
          {items.length === 0 && (
            <li className="px-2.5 py-1.5 text-[13px] text-muted">{results.isError ? "Không tải được danh sách SKU" : results.isFetching ? "Đang tìm…" : "Không có SKU phù hợp"}</li>
          )}
        </ul>
      )}
      {error && (
        <p id={`${id}-error`} className="text-[13px] text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
