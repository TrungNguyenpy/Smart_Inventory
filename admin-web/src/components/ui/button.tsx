import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";
import { Spinner } from "./spinner";
import { disabledState, focusRing } from "./styles";

const variants = {
  primary: "border-accent bg-accent text-white shadow-panel enabled:hover:border-accent-hover enabled:hover:bg-accent-hover",
  secondary: "border-line-strong bg-surface text-ink enabled:hover:bg-subtle",
  ghost: "border-transparent bg-transparent text-ink enabled:hover:bg-subtle",
  danger: "border-danger bg-danger text-white enabled:hover:border-danger-hover enabled:hover:bg-danger-hover",
} as const;

const sizes = {
  sm: "h-control-sm px-2 text-[13px]",
  md: "h-control px-3",
} as const;

export type ButtonProps = ComponentProps<"button"> & {
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
  /** Đang gửi: khóa nút để không gửi lặp. */
  loading?: boolean;
};

export function Button({
  variant = "secondary",
  size = "md",
  loading = false,
  disabled,
  type = "button",
  className,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-control border font-semibold transition-colors",
        variants[variant],
        sizes[size],
        focusRing,
        disabledState,
        className,
      )}
      {...props}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
}
