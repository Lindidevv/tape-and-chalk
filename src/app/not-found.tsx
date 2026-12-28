import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

export const metadata: Metadata = {
  title: "404 Unpriced Route",
  description: "No closed bars exist at this path on Tape & Chalk.",
};

export default function NotFound() {
  return (
    <main
      id="main-content"
      className="flex min-h-screen flex-col items-center justify-center bg-[var(--ground)] px-6 text-center"
    >
      <div className="max-w-lg rounded-[3px] border border-[var(--line)] bg-[var(--surface)] p-8">
        <div className="font-mono-num text-xs uppercase tracking-[0.08em] text-[var(--accent)]">
          HTTP 404 · Out-of-Sample Gap
        </div>
        <h1 className="mt-3 font-display text-4xl font-medium tracking-[-0.03em] text-[var(--ink)]">
          Unpriced Route
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[var(--muted)]">
          No closed bars exist at this path. Return to the live Operate workbench or open the Socratic Learning Studio.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link href="/" className="btn-primary text-xs">
            <span>Return to Operate</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
          <Link href="/learn" className="btn-instrument text-xs">
            <span>Open Socratic Studio</span>
          </Link>
        </div>
      </div>
    </main>
  );
}
