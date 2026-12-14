import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";
import { fieldControl } from "./styles";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(fieldControl, className)} {...props} />;
}
