import type { Metadata } from "next";
import { ChangePasswordForm } from "@/components/auth/change-password-form";

export const metadata: Metadata = { title: "Đổi mật khẩu" };

export default function ChangePasswordPage() {
  return (
    <div className="max-w-sm">
      <h1 className="mb-4 text-xl font-semibold">Đổi mật khẩu</h1>
      <ChangePasswordForm />
    </div>
  );
}
