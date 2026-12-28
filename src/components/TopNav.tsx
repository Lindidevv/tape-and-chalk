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
  { href: "/", label: "Operate" },
  { href: "/learn", label: "Learn" },
  { href: "/research", label: "Research" },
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
        ? { label: "CACHED", color: "var(--accent)", bg: "var(--accent-soft)" }
        : { label: "FIXTURE", color: "var(--muted)", bg: "rgba(152,164,179,0.14)" }
    : null;

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--line)] bg-[var(--ground)]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-4 gap-y-2.5 px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <Link
            href="/"
            prefetch={false}
            className="group flex shrink-0 items-baseline gap-2.5 whitespace-nowrap text-[var(--ink)] transition-transform duration-200 hover:-translate-y-[1px]"
          >
            <span className="font-display text-lg font-medium tracking-[-0.02em]">
              Tape &amp; Chalk
            </span>
            <span className="hidden font-mono-num text-[11px] uppercase tracking-[0.08em] text-[var(--muted)] sm:inline">
              Quant Bench
            </span>
          </Link>

          <nav aria-label="Primary" className="flex flex-wrap items-center gap-x-3.5 gap-y-1 sm:gap-5">
            {NAV_ITEMS.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={symbol && item.href !== "/method" ? `${item.href}?symbol=${encodeURIComponent(symbol)}` : item.href}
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

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:gap-2.5">
          {onSelectSymbol && symbol && (
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="symbol-select" className="sr-only">
                Select watchlist asset
              </label>
              <select
                id="symbol-select"
                value={WATCHLIST.some((w) => w.symbol === symbol) ? symbol : "CUSTOM"}
                onChange={(e) => {
                  if (e.target.value !== "CUSTOM") onSelectSymbol(e.target.value);
                }}
                className="btn-instrument font-mono-num max-w-[175px] cursor-pointer pr-6 text-xs sm:max-w-none sm:pr-7"
              >
                {WATCHLIST.map((w) => (
                  <option key={w.symbol} value={w.symbol} className="bg-[var(--surface)] text-[var(--ink)]">
                    {w.symbol} · {w.name}
                  </option>
                ))}
                {!WATCHLIST.some((w) => w.symbol === symbol) && (
                  <option value="CUSTOM" className="bg-[var(--surface)] text-[var(--ink)]">
                    {symbol} (Custom)
                  </option>
                )}
              </select>

              <form onSubmit={handleCustomSubmit} className="flex items-center">
                <label htmlFor="custom-ticker" className="sr-only">
                  Enter any stock or crypto ticker
                </label>
                <div className="relative flex items-center">
                  <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--muted)]" />
                  <input
                    id="custom-ticker"
                    type="text"
                    value={customInput}
                    onChange={(e) => setCustomInput(e.target.value)}
                    placeholder="Ticker (AMD)"
                    className="h-9 w-28 rounded-l-[3px] border border-[var(--line)] bg-[var(--well)] pl-8 pr-2 font-mono-num text-xs text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none sm:w-44"
                  />
                  <button
                    type="submit"
                    aria-label="Analyze custom ticker"
                    className="btn-instrument h-9 rounded-l-none border-l-0 px-2.5 text-xs"
                  >
                    Go
                  </button>
                </div>
              </form>
            </div>
          )}

          {onSelectInterval && interval && (
            <div className="flex items-center rounded-[3px] border border-[var(--line)] bg-[var(--well)] p-0.5" role="group" aria-label="Timeframe">
              {(["1d", "1w"] as Interval[]).map((iv) => (
                <button
                  key={iv}
                  type="button"
                  onClick={() => onSelectInterval(iv)}
                  data-active={interval === iv ? "true" : "false"}
                  className="min-h-[30px] rounded-[2px] px-2.5 font-mono-num text-xs uppercase transition-colors duration-150 data-[active=true]:bg-[var(--accent)] data-[active=true]:font-semibold data-[active=true]:text-[var(--accent-ink)] text-[var(--muted)] hover:text-[var(--ink)]"
                >
                  {iv}
                </button>
              ))}
            </div>
          )}

          {modeBadge && (
            <span
              className="inline-flex items-center gap-2 rounded-[3px] border border-[var(--line)] px-2.5 py-1.5 font-mono-num text-[11px] font-medium tracking-[0.06em]"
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
              data-magnetic="0.18"
              className="btn-primary text-xs"
            >
              <span>Socratic Drill</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
