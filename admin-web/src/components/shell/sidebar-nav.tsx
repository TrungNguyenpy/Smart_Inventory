import Link from "next/link";
import type { Role } from "@/lib/auth";
import { cn } from "@/lib/cn";
import { focusRing } from "@/components/ui/styles";
import { isWithin, navFor } from "./nav";

const item = "flex min-h-control items-center justify-between gap-2 rounded-control px-2 pointer-coarse:min-h-11";

export function SidebarNav({ role, pathname, onNavigate }: { role: Role; pathname: string; onNavigate?: () => void }) {
  return (
    <nav aria-label="Menu chính" className="grid gap-3 p-2">
      {navFor(role).map((group) => (
        <div key={group.title ?? "home"}>
          {group.title && <p className="px-2 pb-1 text-xs font-medium text-muted">{group.title}</p>}
          <ul>
            {group.items.map((entry) => (
              <li key={entry.href}>
                {entry.batch ? (
                  <span aria-disabled="true" title={`Chưa triển khai, dự kiến đợt ${entry.batch}`} className={cn(item, "cursor-not-allowed text-muted opacity-70")}>
                    {entry.label}
                    <span className="text-xs">Đợt {entry.batch}</span>
                  </span>
                ) : (
                  <Link
                    href={entry.href}
                    onClick={onNavigate}
                    aria-current={isWithin(pathname, entry.href) ? "page" : undefined}
                    className={cn(item, focusRing, isWithin(pathname, entry.href) ? "bg-accent-soft font-medium text-accent" : "hover:bg-subtle")}
                  >
                    {entry.label}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}
