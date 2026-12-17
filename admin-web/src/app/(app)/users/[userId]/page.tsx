import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LoadingState } from "@/components/states";
import { UserDetailPage } from "@/components/users/user-pages";

export const metadata: Metadata = { title: "Người dùng" };

export default async function UserPage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  if (!/^[1-9]\d{0,14}$/.test(userId)) notFound();
  return (
    <Suspense fallback={<LoadingState />}>
      <UserDetailPage userId={Number(userId)} />
    </Suspense>
  );
}
