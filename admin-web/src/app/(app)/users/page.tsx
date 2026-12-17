import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/states";
import { UserListPage } from "@/components/users/user-pages";

export const metadata: Metadata = { title: "Người dùng" };

export default function UsersPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <UserListPage />
    </Suspense>
  );
}
