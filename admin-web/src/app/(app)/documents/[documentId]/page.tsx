import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { DocumentView } from "@/components/documents/document-detail";
import { LoadingState } from "@/components/states";

export const metadata: Metadata = { title: "Chi tiết chứng từ" };

export default async function DocumentPage({ params }: { params: Promise<{ documentId: string }> }) {
  const { documentId } = await params;
  if (!/^[1-9]\d{0,14}$/.test(documentId)) notFound();
  return (
    <Suspense fallback={<LoadingState />}>
      <DocumentView key={documentId} documentId={Number(documentId)} />
    </Suspense>
  );
}
