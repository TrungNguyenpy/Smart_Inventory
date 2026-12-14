import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = { title: "Đăng nhập" };

export default function LoginPage() {
  return (
    <main className="mx-auto max-w-sm px-6 py-16">
      <div className="rounded-panel border border-line bg-surface p-5">
        <h1 className="mb-4 text-lg font-semibold">Đăng nhập Smart Inventory</h1>
        <LoginForm />
      </div>
    </main>
  );
}
