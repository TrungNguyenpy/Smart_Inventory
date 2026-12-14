import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-sm px-6 py-16">
      <h1 className="text-lg font-semibold">Không tìm thấy trang</h1>
      <Link href="/" className="mt-3 inline-block text-accent underline-offset-4 hover:underline">
        Về Tổng quan
      </Link>
    </main>
  );
}
