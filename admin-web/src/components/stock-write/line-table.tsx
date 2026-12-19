"use client";

import { Plus, X } from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { MAX_LINES, type LineBase } from "@/lib/stock-write";

type Props<L extends LineBase> = {
  lines: L[];
  disabled: boolean;
  onAdd: () => void;
  onRemove: (index: number) => void;
  children: (line: L, index: number) => ReactNode;
};

/** Danh sách dòng của phiếu. Mỗi loại phiếu tự vẽ các ô của dòng. Enter ở ô cuối của dòng cuối thêm dòng mới. */
export function LineTable<L extends LineBase>({ lines, disabled, onAdd, onRemove, children }: Props<L>) {
  const full = lines.length >= MAX_LINES;

  function onKeyDown(event: KeyboardEvent<HTMLElement>, index: number) {
    if (event.key !== "Enter" || event.ctrlKey || event.metaKey || index !== lines.length - 1 || full) return;
    const fields = event.currentTarget.querySelectorAll("input, select");
    if (event.target !== fields[fields.length - 1]) return;
    event.preventDefault();
    onAdd();
  }

  return (
    <div className="grid gap-2">
      {lines.map((line, index) => (
        <fieldset
          key={line.key}
          disabled={disabled}
          aria-label={`Dòng ${index + 1}`}
          className="flex min-w-0 flex-wrap items-start gap-2 rounded-panel border border-line bg-surface p-3 shadow-panel"
          onKeyDown={(event) => onKeyDown(event, index)}
        >
          <span aria-hidden="true" className="mt-6 grid size-7 shrink-0 place-items-center rounded-control bg-subtle text-[13px] font-semibold tabular-nums text-muted">
            {index + 1}
          </span>
          {children(line, index)}
          <Button size="sm" variant="ghost" className="mt-6" aria-label={`Xóa dòng ${index + 1}`} disabled={lines.length === 1} onClick={() => onRemove(index)}>
            <X aria-hidden="true" size={14} />
          </Button>
        </fieldset>
      ))}
      <div>
        <Button size="sm" disabled={disabled || full} onClick={onAdd}>
          <Plus aria-hidden="true" size={14} />
          Thêm dòng
        </Button>
      </div>
    </div>
  );
}
