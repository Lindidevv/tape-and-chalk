import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

export const metadata: Metadata = {
  title: "404 Page Not Found",
  description: "No closed market bars exist at this path on Tape & Chalk.",
};

export default function NotFound() {
  return (
    <main
      id="main-content"
      className="flex min-h-screen flex-col items-center justify-center bg-[var(--ground)] px-6 text-center"
    >
      <div className="glass-panel max-w-lg p-8">
        <h1 className="font-display text-4xl font-medium tracking-[-0.03em] text-[var(--ink)]">
          404 · Page Not Found
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[var(--muted)]">
          No closed market bars exist at this path. Return to the live charting studio or practice reading live charts in the Socratic Quiz.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link href="/" className="btn-primary text-xs">
            <span>Return to Studio</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
          <Link href="/learn" className="btn-instrument text-xs">
            <span>Open Practice Quiz</span>
          </Link>
        </div>
      </div>
    </main>
  );
}
