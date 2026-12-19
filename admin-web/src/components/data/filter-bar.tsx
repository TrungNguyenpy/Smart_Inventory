"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { focusRing } from "@/components/ui/styles";
import { cn } from "@/lib/cn";

/** Tăng mỗi lần bấm "Xóa lọc": ô đang gõ dở hủy bộ đếm và xóa chữ, không để lần gõ cũ ghi lại bộ lọc vừa xóa (B12). */
const ResetCount = createContext(0);

export function FilterBar({ children, active, onReset }: { children: ReactNode; active: boolean; onReset: () => void }) {
  const [resets, setResets] = useState(0);
  return (
    <ResetCount.Provider value={resets}>
      <div role="search" className="flex min-w-0 flex-wrap items-center gap-2 rounded-panel border border-line bg-surface p-3 shadow-panel">
        {children}
        {active && (
          <Button
            variant="ghost"
            onClick={() => {
              setResets((count) => count + 1);
              onReset();
            }}
          >
            Xóa lọc
          </Button>
        )}
      </div>
    </ResetCount.Provider>
  );
}

/**
 * Giá trị ô đã gửi lên URL. URL trả về đúng một giá trị đã gửi là "tiếng vọng" của chính ô (kể cả đến muộn hoặc sai thứ tự):
 * không được ghi đè chữ đang gõ. Giá trị khác là thay đổi từ bên ngoài (Xóa lọc, Back): theo URL và bỏ lần gõ đang chờ.
 */
function useSentValues() {
  const [api] = useState(() => {
    const list = new Set<string>();
    return {
      isEcho: (value: string) => list.has(value),
      remember: (value: string) => void list.add(value),
      forget: () => list.clear(),
    };
  });
  return api;
}

const TYPING = "input, textarea, select, [contenteditable]";

type SearchInputProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Mỗi trang chỉ một ô nhận phím `/`. */
  shortcut?: boolean;
};

/** Gõ xong 300 ms mới lọc. Phím `/` để nhảy vào ô, `Esc` để xóa. */
export function SearchInput({ label, value, onChange, shortcut = true }: SearchInputProps) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  const resets = useContext(ResetCount);
  const [seenReset, setSeenReset] = useState(resets);
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const sent = useSentValues();

  // URL đổi từ bên ngoài (Back, Xóa lọc) thì ô theo URL. URL chỉ phản hồi lần ghi của chính ô này thì giữ nguyên chữ đang gõ.
  if (value !== seen) {
    setSeen(value);
    if (!sent.isEcho(value) && value !== text.trim()) setText(value);
  }
  if (resets !== seenReset) {
    setSeenReset(resets);
    setText("");
  }

  useEffect(() => {
    if (sent.isEcho(value)) return;
    clearTimeout(timer.current);
    sent.forget();
  }, [value, sent]);

  useEffect(() => {
    // "Xóa lọc" hủy lần gõ cũ. URL sẽ về "" sau một nhịp: đó là hệ quả của chính lần bấm, không được hủy chữ gõ MỚI hơn.
    clearTimeout(timer.current);
    sent.forget();
    if (resets > 0) sent.remember("");
  }, [resets, sent]);

  useEffect(() => {
    const focus = (event: KeyboardEvent) => {
      if (!shortcut || event.key !== "/" || (event.target as Element | null)?.closest?.(TYPING)) return;
      event.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", focus);
    return () => {
      window.removeEventListener("keydown", focus);
      clearTimeout(timer.current);
    };
  }, [shortcut]);

  function update(next: string, delay: number) {
    setText(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      sent.remember(next.trim());
      onChange(next.trim());
    }, delay);
  }

  return (
    <Input
      ref={input}
      type="search"
      aria-label={label}
      placeholder={shortcut ? `${label} ( / )` : label}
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

export function FilterCheckbox({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  // URL cập nhật sau một nhịp: giữ trạng thái tại chỗ để ô đổi ngay khi bấm.
  const [on, setOn] = useState(checked);
  const [seen, setSeen] = useState(checked);
  if (checked !== seen) {
    setSeen(checked);
    setOn(checked);
  }

  return (
    <label className="flex min-h-control cursor-pointer items-center gap-1.5 pointer-coarse:min-h-11">
      <input
        type="checkbox"
        className={cn("size-4 accent-accent", focusRing)}
        checked={on}
        onChange={(event) => {
          setOn(event.target.checked);
          onChange(event.target.checked);
        }}
      />
      {label}
    </label>
  );
}

/**
 * Ngày `yyyy-MM-dd`. Khi gõ tay, trình duyệt phát cả giá trị dở dang (năm 0002, 0020...),
 * nên chỉ lọc khi năm đủ 4 chữ số và đã ngừng gõ.
 */
export function DateFilter({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  const resets = useContext(ResetCount);
  const [seenReset, setSeenReset] = useState(resets);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const sent = useSentValues();

  if (value !== seen) {
    setSeen(value);
    if (!sent.isEcho(value)) setText(value);
  }
  if (resets !== seenReset) {
    setSeenReset(resets);
    setText("");
  }

  useEffect(() => {
    if (sent.isEcho(value)) return;
    clearTimeout(timer.current);
    sent.forget();
  }, [value, sent]);

  useEffect(() => {
    // "Xóa lọc" hủy lần gõ cũ. URL sẽ về "" sau một nhịp: đó là hệ quả của chính lần bấm, không được hủy chữ gõ MỚI hơn.
    clearTimeout(timer.current);
    sent.forget();
    if (resets > 0) sent.remember("");
  }, [resets, sent]);

  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <label className="flex items-center gap-1.5 whitespace-nowrap text-muted">
      {label}
      <span className="w-40">
        <Input
          type="date"
          value={text}
          onChange={(event) => {
            const next = event.target.value;
            setText(next);
            clearTimeout(timer.current);
            if (next === "" || next >= "1000") {
              timer.current = setTimeout(() => {
                sent.remember(next);
                onChange(next);
              }, 400);
            }
          }}
        />
      </span>
    </label>
  );
}
