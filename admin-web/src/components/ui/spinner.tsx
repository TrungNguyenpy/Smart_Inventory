import { cn } from "@/lib/cn";

/** Chỉ trang trí: thành phần chứa nó phải tự thông báo trạng thái (ví dụ `aria-busy`). */
export function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-block size-3.5 animate-spin rounded-full border-2 border-current border-r-transparent", className)}
    />
  );
}
