import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { TopNav } from "@/components/TopNav";

export const metadata: Metadata = {
  title: "404 Page Not Found",
  description: "No closed market bars exist at this path on Tape & Chalk.",
};

export default function NotFound() {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--ground)]">
      <TopNav />
      <main
        id="main-content"
        className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center"
      >
        <div className="glass-panel max-w-lg p-8">
          {/* Missing-candle flatline graphic motif */}
          <svg
            width="240"
            height="48"
            viewBox="0 0 240 48"
            fill="none"
            className="mx-auto mb-5"
            aria-hidden="true"
          >
            <line x1="8" y1="28" x2="232" y2="28" stroke="rgba(226,240,255,0.14)" strokeDasharray="4 4" />
            <rect x="28" y="18" width="8" height="16" rx="2" fill="#34d399" />
            <line x1="32" y1="12" x2="32" y2="38" stroke="#34d399" strokeWidth="1.5" />
            <rect x="54" y="22" width="8" height="12" rx="2" fill="#fb7185" />
            <line x1="58" y1="16" x2="58" y2="39" stroke="#fb7185" strokeWidth="1.5" />
            <rect x="80" y="14" width="8" height="18" rx="2" fill="#34d399" />
            <line x1="84" y1="8" x2="84" y2="36" stroke="#34d399" strokeWidth="1.5" />
            <path d="M104 28H160" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" strokeDasharray="5 6" />
            <circle cx="176" cy="28" r="4" fill="#fb7185" />
            <path d="M190 28H226" stroke="rgba(148,163,184,0.35)" strokeWidth="1.5" strokeLinecap="round" />
          </svg>

          <h1 className="font-display text-4xl font-medium tracking-[-0.03em] text-[var(--ink)]">
            404 · Unpriced Route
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
    </div>
  );
}
