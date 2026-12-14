import { AccountHome } from "@/components/auth/account-home";

export default function HomePage() {
  return (
    <main className="mx-auto max-w-sm px-6 py-16">
      <h1 className="mb-4 text-xl font-semibold">Smart Inventory</h1>
      <AccountHome />
    </main>
  );
}
