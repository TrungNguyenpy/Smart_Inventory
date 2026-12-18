import type { Metadata } from "next";
import { IssueForm } from "@/components/stock-write/issue-form";

export const metadata: Metadata = { title: "Xuất kho" };

export default function NewIssuePage() {
  return <IssueForm />;
}
