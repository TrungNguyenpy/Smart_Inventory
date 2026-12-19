import { BellRing, Boxes, ClipboardCheck, FileText, FileUp, History, LayoutDashboard, Package, PackageMinus, PackagePlus, ShoppingCart, Trash2, Truck, Undo2, Users, Warehouse, ClipboardList, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { Role } from "@/lib/auth";
import { cn } from "@/lib/cn";
import { isWithin, navFor } from "./nav";

const item = "relative flex min-h-9 items-center gap-2.5 rounded-control px-3 text-[13px] pointer-coarse:min-h-11";
const icons: Record<string, LucideIcon> = {
  "/": LayoutDashboard, "/alerts": BellRing, "/inventory": Warehouse, "/documents": FileText,
  "/receipts/new": PackagePlus, "/issues/new": PackageMinus, "/wastes/new": Trash2,
  "/openings/new": Package, "/stocktakes": ClipboardCheck, "/reversals": Undo2,
  "/replenishment": ShoppingCart, "/expected-orders": ClipboardList, "/skus": Boxes,
  "/suppliers": Truck, "/imports": FileUp, "/users": Users, "/audit-logs": History,
};

export function SidebarNav({ role, pathname, onNavigate }: { role: Role; pathname: string; onNavigate?: () => void }) {
  return (
    <nav aria-label="Menu chính" className="grid gap-4 px-3 pb-5">
      {navFor(role).map((group) => (
        <div key={group.title ?? "home"}>
          {group.title && <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.09em] text-sidebar-muted">{group.title}</p>}
          <ul className="grid gap-0.5">
            {group.items.map((entry) => {
              const Icon = icons[entry.href] ?? Package;
              const active = isWithin(pathname, entry.href);
              return (
              <li key={entry.href}>
                {entry.batch ? (
                  <span aria-disabled="true" title={`Chưa triển khai, dự kiến đợt ${entry.batch}`} className={cn(item, "cursor-not-allowed text-sidebar-muted opacity-70")}>
                    <Icon aria-hidden="true" size={17} className="shrink-0" />
                    {entry.label}
                    <span className="ml-auto text-xs">Đợt {entry.batch}</span>
                  </span>
                ) : (
                  <Link
                    href={entry.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(item, "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sidebar-indicator", active ? "bg-sidebar-active font-semibold text-sidebar-ink before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-sidebar-indicator" : "text-sidebar-ink hover:bg-sidebar-hover")}
                  >
                    <Icon aria-hidden="true" size={17} strokeWidth={1.8} className={cn("shrink-0", active ? "text-sidebar-indicator" : "text-sidebar-muted")} />
                    {entry.label}
                  </Link>
                )}
              </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
