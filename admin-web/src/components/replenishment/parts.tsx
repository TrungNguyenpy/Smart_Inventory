import { Badge } from "@/components/ui/badge";
import { WARNING_INFO } from "@/lib/replenishment";

/** Một cảnh báo của Backend. Mã lạ hiện nguyên mã để không mất thông tin. */
export function WarningBadge({ code }: { code: string }) {
  const info = WARNING_INFO[code];
  return (
    <span title={info?.hint ?? code}>
      <Badge tone={info?.tone ?? "neutral"}>{info?.label ?? code}</Badge>
    </span>
  );
}
