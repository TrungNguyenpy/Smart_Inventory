import type { Metadata } from "next";
import { UserCreatePage } from "@/components/users/user-pages";

export const metadata: Metadata = { title: "Thêm người dùng" };

export default function NewUserPage() {
  return <UserCreatePage />;
}
