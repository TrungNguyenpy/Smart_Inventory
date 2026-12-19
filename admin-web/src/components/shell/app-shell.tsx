"use client";

import { ChevronRight, Menu, Package, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { Dialog as Drawer } from "radix-ui";
import { useState, type ReactNode } from "react";
import { useSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { dialogOverlay } from "@/components/ui/styles";
import { breadcrumbsFor } from "./nav";
import { SidebarNav } from "./sidebar-nav";
import { UserActions } from "./user-actions";

/** Từ 1024px có sidebar cố định; hẹp hơn (tablet dọc) thì menu mở dạng ngăn kéo. */
export function AppShell({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const crumbs = breadcrumbsFor(pathname);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] xl:grid-cols-[15rem_minmax(0,1fr)]">
      <a href="#content" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-10 focus:bg-surface focus:p-2">
        Bỏ qua menu
      </a>

      <aside className="hidden bg-sidebar text-sidebar-ink lg:sticky lg:top-0 lg:block lg:h-dvh lg:overflow-y-auto">
        <Brand />
        <SidebarNav role={user.role} pathname={pathname} />
      </aside>

      <div className="min-w-0">
        <header className="flex min-h-16 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-surface px-4 py-2 lg:px-6">
          <Drawer.Root open={open} onOpenChange={setOpen}>
            <Drawer.Trigger asChild>
              <Button variant="ghost" className="lg:hidden pointer-coarse:size-11" aria-label="Mở menu">
                <Menu aria-hidden="true" size={18} />
              </Button>
            </Drawer.Trigger>
            <Drawer.Portal>
              <Drawer.Overlay className={dialogOverlay} />
              <Drawer.Content aria-describedby={undefined} className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] overflow-y-auto bg-sidebar text-sidebar-ink shadow-overlay">
                <div className="flex items-center justify-between pr-2">
                  <Drawer.Title asChild><div><Brand /></div></Drawer.Title>
                  <Drawer.Close asChild>
                    <Button variant="ghost" className="!text-sidebar-ink enabled:hover:!bg-sidebar-hover pointer-coarse:size-11" aria-label="Đóng menu">
                      <X aria-hidden="true" size={18} />
                    </Button>
                  </Drawer.Close>
                </div>
                <SidebarNav role={user.role} pathname={pathname} onNavigate={() => setOpen(false)} />
              </Drawer.Content>
            </Drawer.Portal>
          </Drawer.Root>

          <nav aria-label="Đường dẫn" className="mr-auto">
            <ol className="flex items-center gap-1.5 text-muted">
              {crumbs.map((crumb, index) => (
                <li key={crumb} className="flex items-center gap-1.5">
                  {index > 0 && <ChevronRight aria-hidden="true" size={14} className="shrink-0 text-muted" />}
                  <span aria-current={index === crumbs.length - 1 ? "page" : undefined} className={index === crumbs.length - 1 ? "font-medium text-ink" : undefined}>
                    {crumb}
                  </span>
                </li>
              ))}
            </ol>
          </nav>
          <UserActions />
        </header>
        <main id="content" tabIndex={-1} className="app-content min-w-0 p-4 lg:p-6 xl:p-7">
          {children}
        </main>
      </div>
    </div>
  );
}

function Brand() {
  return (
    <div className="flex min-h-18 items-center gap-3 px-4 py-4">
      <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-panel bg-accent text-white">
        <Package size={24} strokeWidth={1.8} />
      </span>
      <span className="text-base font-semibold tracking-tight text-sidebar-ink">Smart Inventory</span>
    </div>
  );
}
