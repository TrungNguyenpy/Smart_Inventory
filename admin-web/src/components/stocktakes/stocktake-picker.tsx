"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiFetch, asApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { INVENTORY_KEY, withQuery, type Stock } from "@/lib/inventory";
import type { Page } from "@/lib/page";
import { MAX_SKUS, toSelected, type SelectedSku } from "@/lib/stocktake";

type Props = {
  selected: SelectedSku[];
  disabled?: boolean;
  /** Thêm các SKU (đã loại trùng ở nơi gọi). Nơi gọi đọc danh sách MỚI NHẤT, không dùng ảnh chụp lúc bấm. */
  onAdd: (skus: SelectedSku[]) => void;
};

const PAGE_SIZE = 100;

/**
 * Chọn nhiều SKU cho đợt kiểm kê (docs/70 C5, C6). Nguồn là `GET /api/inventory/stock` (mặc định chỉ SKU còn lô tồn, kể cả SKU
 * đã ngừng hoạt động) và **không hiện số lượng tồn**. "Thêm mọi kết quả đang lọc" đọc đủ mọi trang và chỉ thêm khi:
 * bộ lọc không đổi trong lúc tải, mọi trang cùng một tổng, số SKU đọc được đúng bằng tổng, và tổng sau khi thêm không quá 200.
 */
export function StocktakePicker({ selected, disabled, onAdd }: Props) {
  const id = useId();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const q = text.trim();
  const path = withQuery("/api/inventory/stock", { q, size: 10 });
  const results = useQuery({
    queryKey: [INVENTORY_KEY, "stocktake-picker", path],
    queryFn: ({ signal }) => apiFetch<Page<Stock>>(path, { signal }),
  });
  const items = results.data?.items ?? [];
  const chosen = new Set(selected.map((sku) => sku.skuId));
  const selectedRef = useRef(selected);
  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);

  // Mỗi lần bộ lọc đổi, lần "Thêm mọi kết quả" đang chạy bị bỏ: không thêm kết quả của bộ lọc cũ.
  const run = useRef(0);
  const controller = useRef<AbortController | null>(null);
  function changeFilter(next: string) {
    if (next.trim() === q) return;
    if (loading) setNotice("Bộ lọc đã đổi trong lúc tải: chưa thêm SKU nào.");
    run.current += 1;
    controller.current?.abort();
    setLoading(false);
  }

  const total = results.data?.totalItems ?? 0;
  const bulkAllowed = results.data !== undefined && total > 0 && total <= MAX_SKUS && !disabled;

  function add(sku: Stock) {
    if (chosen.has(sku.skuId)) {
      setNotice(`${sku.code} đã có trong danh sách.`);
      return;
    }
    if (selectedRef.current.length >= MAX_SKUS) {
      setNotice(`Đã đủ ${MAX_SKUS} SKU, tối đa cho một đợt. Chia thành nhiều đợt.`);
      return;
    }
    setNotice(null);
    onAdd([toSelected(sku)]);
    changeFilter("");
    setText("");
    setActive(0);
  }

  async function addAll() {
    const mine = ++run.current;
    const query = q;
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setLoading(true);
    setNotice(null);
    try {
      const found = new Map<number, SelectedSku>();
      let expected: number | null = null;
      for (let page = 0; ; page += 1) {
        const result = await apiFetch<Page<Stock>>(withQuery("/api/inventory/stock", { q: query, size: PAGE_SIZE, page }), { signal: abort.signal });
        if (run.current !== mine) return;
        expected ??= result.totalItems;
        if (result.totalItems !== expected) throw new Changed();
        if (expected > MAX_SKUS) {
          setNotice(`Có ${expected} SKU khớp bộ lọc, nhiều hơn ${MAX_SKUS}. Thu hẹp bộ lọc hoặc chia thành nhiều đợt.`);
          return;
        }
        for (const item of result.items) found.set(item.skuId, toSelected(item));
        if (page + 1 >= result.totalPages) break;
      }
      if (found.size !== expected) throw new Changed();
      const fresh = [...found.values()].filter((sku) => !selectedRef.current.some((current) => current.skuId === sku.skuId));
      if (selectedRef.current.length + fresh.length > MAX_SKUS) {
        setNotice(`Thêm ${fresh.length} SKU sẽ vượt ${MAX_SKUS} SKU mỗi đợt. Chưa thêm SKU nào.`);
        return;
      }
      onAdd(fresh);
      setNotice(fresh.length === 0 ? "Mọi SKU khớp bộ lọc đã có trong danh sách." : `Đã thêm ${fresh.length} SKU.`);
    } catch (error) {
      if (run.current !== mine) return;
      setNotice(error instanceof Changed ? "Dữ liệu đổi trong lúc tải nhiều trang. Chưa thêm SKU nào, hãy thử lại." : `Không thêm được: ${asApiError(error).detail}`);
    } finally {
      if (run.current === mine) setLoading(false);
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    if (!open) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActive((current) => Math.max(0, Math.min(items.length - 1, current + (event.key === "ArrowDown" ? 1 : -1))));
    } else if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      const sku = items[active];
      if (sku) add(sku);
    } else if (event.key === "Escape") setOpen(false);
  }

  return (
    <div className="grid gap-1.5">
      <div className="relative grid gap-1">
        <label htmlFor={id} className="text-[13px] font-medium">
          Thêm SKU vào đợt
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-64 flex-1">
            <Input
              id={id}
              role="combobox"
              aria-expanded={open}
              aria-controls={`${id}-list`}
              aria-activedescendant={open && items[active] ? `${id}-${active}` : undefined}
              autoComplete="off"
              placeholder="Gõ mã hoặc tên, Enter để thêm"
              disabled={disabled}
              value={text}
              onFocus={() => setOpen(true)}
              onChange={(event) => {
                changeFilter(event.target.value);
                setText(event.target.value);
                setOpen(true);
                setActive(0);
              }}
              onBlur={() => setOpen(false)}
              onKeyDown={onKeyDown}
            />
            {open && (
              <ul id={`${id}-list`} role="listbox" aria-label="SKU còn tồn" className="absolute top-full z-10 mt-1 max-h-60 w-full min-w-64 overflow-y-auto rounded-panel border border-line bg-surface shadow-overlay">
                {items.map((sku, index) => (
                  <li
                    key={sku.skuId}
                    id={`${id}-${index}`}
                    role="option"
                    aria-selected={index === active}
                    aria-disabled={chosen.has(sku.skuId) || undefined}
                    className={cn("cursor-pointer px-2.5 py-1.5 text-[13px]", index === active && "bg-subtle", chosen.has(sku.skuId) && "text-muted")}
                    // `mousedown` chạy trước `blur`, nên chọn được bằng chuột.
                    onMouseDown={(event) => {
                      event.preventDefault();
                      add(sku);
                    }}
                  >
                    <span className="font-mono">{sku.code}</span> {sku.name}
                    <span className="text-muted"> · {sku.lotCount} lô</span>
                    {!sku.active && <span className="text-muted"> (ngừng hoạt động)</span>}
                    {chosen.has(sku.skuId) && <span className="text-muted"> · đã chọn</span>}
                  </li>
                ))}
                {items.length === 0 && (
                  <li className="px-2.5 py-1.5 text-[13px] text-muted">{results.isError ? "Không tải được danh sách SKU" : results.isFetching ? "Đang tìm…" : "Không có SKU còn tồn phù hợp"}</li>
                )}
              </ul>
            )}
          </div>
          <Button
            loading={loading}
            disabled={!bulkAllowed || loading}
            title={total > MAX_SKUS ? `Có ${total} SKU khớp bộ lọc, nhiều hơn ${MAX_SKUS}` : undefined}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => void addAll()}
          >
            Thêm mọi kết quả đang lọc{results.data ? ` (${total})` : ""}
          </Button>
        </div>
      </div>
      {notice && (
        <p role="status" className="text-[13px] text-muted">
          {notice}
        </p>
      )}
    </div>
  );
}

/** Dữ liệu đổi giữa các lần đọc trang: bỏ cả lượt, không thêm một phần. */
class Changed extends Error {}
