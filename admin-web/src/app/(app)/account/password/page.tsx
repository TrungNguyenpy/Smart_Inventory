import type { Metadata } from "next";
import { ChangePasswordForm } from "@/components/auth/change-password-form";

export const metadata: Metadata = { title: "Đổi mật khẩu" };

export default function ChangePasswordPage() {
  return (
    <main className="mx-auto max-w-sm px-6 py-16">
      <h1 className="mb-4 text-xl font-semibold">Đổi mật khẩu</h1>
      <ChangePasswordForm />
    </main>
  );
}
