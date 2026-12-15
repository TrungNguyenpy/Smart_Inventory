import type { Metadata } from "next";
import { Suspense } from "react";
import { DocumentList } from "@/components/documents/document-list";
import { LoadingState } from "@/components/states";

export const metadata: Metadata = { title: "Chứng từ" };

export default function DocumentsPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <DocumentList />
    </Suspense>
  );
}
