import type { Metadata } from "next";
import { Suspense } from "react";
import { AuditListPage } from "@/components/audit/audit-list";
import { LoadingState } from "@/components/states";

export const metadata: Metadata = { title: "Nhật ký" };

export default function AuditLogsPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <AuditListPage />
    </Suspense>
  );
}
