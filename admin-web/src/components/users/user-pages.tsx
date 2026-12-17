"use client";

import { RequireRole } from "@/components/form/form-parts";
import { canManageUsers } from "@/lib/users";
import { UserDetail } from "./user-detail";
import { UserForm } from "./user-form";
import { UserList } from "./user-list";

/** Chỉ OWNER. Vai trò khác chỉ thấy "Không có quyền truy cập" và không gửi request nào; Backend vẫn trả 403 nếu gọi thẳng. */
const gate = { allow: canManageUsers, backHref: "/", backLabel: "Tổng quan" } as const;

export function UserListPage() {
  return (
    <RequireRole {...gate}>
      <UserList />
    </RequireRole>
  );
}

export function UserCreatePage() {
  return (
    <RequireRole {...gate}>
      <UserForm />
    </RequireRole>
  );
}

export function UserDetailPage({ userId }: { userId: number }) {
  return (
    <RequireRole {...gate}>
      <UserDetail userId={userId} />
    </RequireRole>
  );
}
