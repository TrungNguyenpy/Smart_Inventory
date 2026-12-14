import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";
import { fieldControl } from "./styles";

/** `select` gốc của trình duyệt: dùng được bằng bàn phím và trên tablet mà không cần thêm mã. */
export function Select({ className, ...props }: ComponentProps<"select">) {
  return <select className={cn(fieldControl, className)} {...props} />;
}
