"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, Search } from "lucide-react";
import { useState } from "react";
import { WATCHLIST } from "@/data/fixtures";
import type { DataSourceInfo, Interval } from "@/quant/types";

interface TopNavProps {
  symbol?: string;
  interval?: Interval;
  source?: DataSourceInfo;
  onSelectSymbol?: (symbol: string) => void;
  onSelectInterval?: (interval: Interval) => void;
}

const NAV_ITEMS = [
  { href: "/", label: "Studio" },
  { href: "/learn", label: "Learn" },
  { href: "/research", label: "Backtest" },
  { href: "/method", label: "Method" },
];

export function TopNav({
  symbol,
  interval,
  source,
  onSelectSymbol,
  onSelectInterval,
}: TopNavProps) {
  const pathname = usePathname();
  const [customInput, setCustomInput] = useState("");

  function handleCustomSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = customInput.trim().toUpperCase();
    if (!cleaned || !onSelectSymbol) return;
    onSelectSymbol(cleaned);
    setCustomInput("");
  }

  const modeBadge = source
    ? source.mode === "live"
      ? { label: "LIVE", color: "var(--positive)", bg: "var(--positive-soft)" }
      : source.mode === "cached"
        ? { label: "CACHED", color: "var(--accent-cyan)", bg: "var(--cyan-soft)" }
        : { label: "FIXTURE", color: "var(--muted)", bg: "rgba(148,163,184,0.14)" }
    : null;

  return (
    <header className="sticky top-0 z-40 bg-gradient-to-b from-[#05070b] via-[#05070b]/95 to-transparent px-3 pt-3 pb-2 sm:px-5">
      <div className="glass-pill-nav mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-x-4 gap-y-2.5 rounded-2xl px-4 py-2.5 sm:rounded-full sm:px-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Link
            href="/"
            prefetch={false}
            className="group flex shrink-0 items-center gap-2.5 whitespace-nowrap text-[var(--ink)] transition-transform duration-200 hover:-translate-y-[1px]"
          >
            {/* Bespoke SVG prism-wave brand mark */}
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <defs>
                <linearGradient id="tcMark" x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#34D399" />
                  <stop offset="1" stopColor="#38BDF8" />
                </linearGradient>
              </defs>
              <rect x="2" y="2" width="20" height="20" rx="6" stroke="url(#tcMark)" strokeWidth="1.6" />
              <path
                d="M6.5 15.2L10 10.6L13.1 13.1L17.5 7.8"
                stroke="url(#tcMark)"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="17.5" cy="7.8" r="1.7" fill="#E2FBF4" />
            </svg>
            <span className="font-display text-base font-semibold tracking-[-0.03em]">
              Tape &amp; Chalk
            </span>
          </Link>

          <nav aria-label="Primary" className="flex flex-wrap items-center gap-1">
            {NAV_ITEMS.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={
                    symbol && item.href !== "/method"
                      ? `${item.href}?symbol=${encodeURIComponent(symbol)}`
                      : item.href
                  }
                  prefetch={false}
                  className="nav-link"
                  data-active={active ? "true" : "false"}
                  aria-current={active ? "page" : undefined}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="hidden items-center gap-2.5 md:flex">
          {onSelectSymbol && symbol && (
            <div className="flex items-center gap-2">
              <label htmlFor="symbol-select" className="sr-only">
                Select watchlist asset
              </label>
              <select
                id="symbol-select"
                value={WATCHLIST.some((w) => w.symbol === symbol) ? symbol : "CUSTOM"}
                onChange={(e) => {
                  if (e.target.value !== "CUSTOM") onSelectSymbol(e.target.value);
                }}
                className="btn-instrument font-mono-num max-w-[168px] cursor-pointer pr-6 text-xs sm:max-w-none sm:pr-7"
              >
                {WATCHLIST.map((w) => (
                  <option key={w.symbol} value={w.symbol} className="bg-[#0c111b] text-[var(--ink)]">
                    {w.symbol} · {w.name}
                  </option>
                ))}
                {!WATCHLIST.some((w) => w.symbol === symbol) && (
                  <option value="CUSTOM" className="bg-[#0c111b] text-[var(--ink)]">
                    {symbol} (Custom)
                  </option>
                )}
              </select>

              <form onSubmit={handleCustomSubmit} className="flex items-center">
                <label htmlFor="custom-ticker" className="sr-only">
                  Enter any stock or crypto ticker
                </label>
                <div className="relative flex items-center">
                  <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--muted)]" />
                  <input
                    id="custom-ticker"
                    type="text"
                    value={customInput}
                    onChange={(e) => setCustomInput(e.target.value)}
                    placeholder="Ticker (AMD)"
                    className="h-9 w-28 rounded-l-full border border-[var(--line)] bg-[var(--well)] pl-8 pr-2 font-mono-num text-xs text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--accent-cyan)] focus:outline-none sm:w-36"
                  />
                  <button
                    type="submit"
                    aria-label="Analyze custom ticker"
                    className="btn-instrument h-9 rounded-l-none rounded-r-full border-l-0 px-3 text-xs"
                  >
                    Go
                  </button>
                </div>
              </form>
            </div>
          )}

          {onSelectInterval && interval && (
            <div
              className="flex items-center rounded-full border border-[var(--line)] bg-[var(--well)] p-0.5"
              role="group"
              aria-label="Timeframe"
            >
              {(["1d", "1w"] as Interval[]).map((iv) => (
                <button
                  key={iv}
                  type="button"
                  onClick={() => onSelectInterval(iv)}
                  data-active={interval === iv ? "true" : "false"}
                  className="min-h-[30px] rounded-full px-2.5 font-mono-num text-xs uppercase text-[var(--muted)] transition-colors duration-150 hover:text-[var(--ink)] data-[active=true]:bg-[var(--accent)] data-[active=true]:font-semibold data-[active=true]:text-[var(--accent-ink)]"
                >
                  {iv}
                </button>
              ))}
            </div>
          )}

          {modeBadge && (
            <span
              className="inline-flex items-center gap-2 rounded-full border border-[var(--line)] px-3 py-1.5 font-mono-num text-[11px] font-medium tracking-[0.06em]"
              style={{ backgroundColor: modeBadge.bg, color: modeBadge.color }}
              title={source?.provider}
            >
              <span className="telemetry-dot" style={{ backgroundColor: modeBadge.color }} />
              {modeBadge.label}
            </span>
          )}

          {pathname !== "/learn" && (
            <Link
              href={symbol ? `/learn?symbol=${encodeURIComponent(symbol)}` : "/learn"}
              prefetch={false}
              data-magnetic="0.16"
              className="btn-primary px-4 py-2 text-xs"
            >
              <span>Practice Quiz</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
