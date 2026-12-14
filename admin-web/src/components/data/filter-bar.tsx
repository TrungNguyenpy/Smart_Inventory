"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

export function FilterBar({ children, active, onReset }: { children: ReactNode; active: boolean; onReset: () => void }) {
  return (
    <div role="search" className="flex flex-wrap items-center gap-2">
      {children}
      {active && (
        <Button variant="ghost" onClick={onReset}>
          Xóa lọc
        </Button>
      )}
    </div>
  );
}

const TYPING = "input, textarea, select, [contenteditable]";

/** Gõ xong 300 ms mới lọc. Phím `/` để nhảy vào ô, `Esc` để xóa. */
export function SearchInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // URL đổi từ bên ngoài (Back, Xóa lọc) thì ô theo URL.
  if (value !== seen) {
    setSeen(value);
    setText(value);
  }

  useEffect(() => {
    const focus = (event: KeyboardEvent) => {
      if (event.key !== "/" || (event.target as Element | null)?.closest?.(TYPING)) return;
      event.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", focus);
    return () => {
      window.removeEventListener("keydown", focus);
      clearTimeout(timer.current);
    };
  }, []);

  function update(next: string, delay: number) {
    setText(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => onChange(next.trim()), delay);
  }

  return (
    <Input
      ref={input}
      type="search"
      aria-label={label}
      placeholder={`${label} ( / )`}
      className="w-64 max-w-full"
      value={text}
      onChange={(event) => update(event.target.value, 300)}
      onKeyDown={(event) => {
        if (event.key === "Escape") update("", 0);
      }}
    />
  );
}

type Option = { value: string; label: string };

export function FilterSelect({ label, value, options, onChange }: { label: string; value: string; options: Option[]; onChange: (value: string) => void }) {
  return (
    <Select aria-label={label} className="w-auto" value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">{label}: tất cả</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </Select>
  );
}
