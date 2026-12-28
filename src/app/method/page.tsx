import type { Metadata } from "next";
import { MethodFieldbook } from "@/components/MethodFieldbook";

export const metadata: Metadata = {
  title: "Method & Four-Repository Audit",
  description:
    "How Tape & Chalk synthesizes Microsoft Qlib, Goldman Sachs GS-Quant, JPMorgan Python Training, and Jane Street Socratic Tutor with verified mathematical contracts.",
  alternates: { canonical: "/method" },
};

export default function MethodPage() {
  return <MethodFieldbook />;
}
