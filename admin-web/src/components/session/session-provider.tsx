"use client";

import { QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ErrorState, LoadingState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { apiFetch, asApiError } from "@/lib/api";
import type { CurrentUser, Role } from "@/lib/auth";
import { clearDrafts } from "@/lib/draft-store";
import { hardNavigate } from "@/lib/navigate";
import { announceSession, listenSession } from "@/lib/session-channel";
import { onSessionSignal } from "@/lib/session-events";
import { createQueryClient, discardRoleScopedData, discardSessionData } from "./query-client";
import { ReloginDialog } from "./relogin-dialog";

type Session = { user: CurrentUser; logout: () => Promise<void> };

const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession phải nằm trong SessionProvider.");
  return session;
}

const ME = ["me"] as const;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [client] = useState(createQueryClient);
  return (
    <QueryClientProvider client={client}>
      <SessionGate>{children}</SessionGate>
    </QueryClientProvider>
  );
}

function SessionGate({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const [expired, setExpired] = useState(false);
  const [changed, setChanged] = useState(false);
  const [ownerId, setOwnerId] = useState<number | null>(null);
  const me = useQuery({
    queryKey: ME,
    queryFn: ({ signal }) => apiFetch<CurrentUser>("/api/auth/me", { signal }),
    enabled: !changed,
  });

  // Người dùng của trang được chốt ở lần tải đầu; khác ID là đã đổi tài khoản.
  if (me.data && ownerId === null) setOwnerId(me.data.id);
  if (me.data && ownerId !== null && me.data.id !== ownerId && !changed) setChanged(true);

  useEffect(() => {
    if (changed) discardSessionData(client);
  }, [changed, client]);

  // Cùng tài khoản nhưng vai trò đổi (Backend đọc lại vai trò mỗi request): bỏ dữ liệu theo quyền cũ. Menu và quyền
  // trên trang theo `user.role` mới ngay khi `me` cập nhật.
  const role = me.data?.role;
  const knownRole = useRef<Role | null>(null);
  useEffect(() => {
    if (!role) return;
    if (knownRole.current && knownRole.current !== role) discardRoleScopedData(client);
    knownRole.current = role;
  }, [role, client]);

  useEffect(
    () =>
      onSessionSignal((signal) => {
        if (signal === "changed") setChanged(true);
        else if (client.getQueryData(ME)) setExpired(true);
        else hardNavigate("/login");
      }),
    [client],
  );

  useEffect(
    () =>
      listenSession((message) => {
        if (message.type === "logout") {
          discardSessionData(client);
          hardNavigate("/login");
          return;
        }
        const current = client.getQueryData<CurrentUser>(ME);
        if (!current) return;
        if (message.userId !== current.id) setChanged(true);
        else {
          // Tab khác vừa đăng nhập lại cùng tài khoản.
          setExpired(false);
          void client.invalidateQueries();
        }
      }),
    [client],
  );

  // Nút Back có thể khôi phục nguyên trang cũ từ bộ nhớ của trình duyệt: tải lại.
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);

  if (changed) {
    return (
      <main className="mx-auto max-w-sm px-6 py-16">
        <h1 className="text-lg font-semibold">Tài khoản trên trình duyệt đã đổi</h1>
        <p className="mt-2 text-muted">Dữ liệu của tài khoản trước đã được gỡ khỏi trang này.</p>
        <Button className="mt-4" variant="primary" onClick={() => hardNavigate("/")}>
          Tải lại trang
        </Button>
      </main>
    );
  }

  const user = me.data;
  if (!user) {
    const failure = me.isError ? asApiError(me.error) : null;
    return (
      <main className="mx-auto max-w-sm px-6 py-16">
        {failure && failure.status !== 401 ? <ErrorState error={failure} onRetry={() => void me.refetch()} /> : <LoadingState />}
      </main>
    );
  }

  async function logout() {
    await apiFetch("/bff/session/logout", { method: "POST" });
    clearDrafts(user!.id);
    discardSessionData(client);
    announceSession({ type: "logout" });
    hardNavigate("/login");
  }

  return (
    <SessionContext value={{ user, logout }}>
      {children}
      {expired && (
        <ReloginDialog
          user={user}
          onSignedIn={(userId) => {
            announceSession({ type: "login", userId });
            if (userId !== user.id) return hardNavigate("/");
            setExpired(false);
            void client.invalidateQueries();
          }}
        />
      )}
    </SessionContext>
  );
}
