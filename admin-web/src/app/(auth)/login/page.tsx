import { Package } from "lucide-react";
import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = { title: "Đăng nhập" };

export default function LoginPage() {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-4 py-10">
      <div className="w-full max-w-md overflow-hidden rounded-panel border border-line bg-surface shadow-overlay">
        <div className="flex items-center gap-3 bg-sidebar px-6 py-6 text-sidebar-ink sm:px-8">
          <span aria-hidden="true" className="grid size-12 place-items-center rounded-panel bg-accent text-white">
            <Package size={28} strokeWidth={1.8} />
          </span>
          <div>
            <p className="text-lg font-semibold tracking-tight">Smart Inventory</p>
            <p className="mt-0.5 text-sm text-sidebar-muted">Quản lý kho nguyên liệu</p>
          </div>
        </div>
        <div className="p-6 sm:p-8">
          <h1 className="mb-5 text-xl font-semibold tracking-tight">Đăng nhập Smart Inventory</h1>
          <LoginForm />
        </div>
      </div>
    </main>
  );
}
