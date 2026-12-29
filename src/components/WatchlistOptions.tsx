"use client";

import { WATCHLIST } from "@/data/fixtures";

const CRYPTO_PAIRS = WATCHLIST.filter((w) => w.assetClass === "crypto");
const EQUITY_PAIRS = WATCHLIST.filter((w) => w.assetClass === "equity");
const ETF_PAIRS = WATCHLIST.filter((w) => w.assetClass === "etf");

export function WatchlistOptions({ currentSymbol }: { currentSymbol: string }) {
  const isCustom = !WATCHLIST.some((w) => w.symbol === currentSymbol);
  return (
    <>
      <optgroup label={`Crypto (${CRYPTO_PAIRS.length})`} className="bg-[var(--surface-solid)] text-[var(--muted)]">
        {CRYPTO_PAIRS.map((w) => (
          <option key={w.symbol} value={w.symbol} className="bg-[var(--surface-solid)] text-[var(--ink)]">
            {w.symbol} · {w.name}
          </option>
        ))}
      </optgroup>
      <optgroup label={`US Stocks (${EQUITY_PAIRS.length})`} className="bg-[var(--surface-solid)] text-[var(--muted)]">
        {EQUITY_PAIRS.map((w) => (
          <option key={w.symbol} value={w.symbol} className="bg-[var(--surface-solid)] text-[var(--ink)]">
            {w.symbol} · {w.name}
          </option>
        ))}
      </optgroup>
      <optgroup label={`Macro ETFs (${ETF_PAIRS.length})`} className="bg-[var(--surface-solid)] text-[var(--muted)]">
        {ETF_PAIRS.map((w) => (
          <option key={w.symbol} value={w.symbol} className="bg-[var(--surface-solid)] text-[var(--ink)]">
            {w.symbol} · {w.name}
          </option>
        ))}
      </optgroup>
      {isCustom && (
        <option value="CUSTOM" className="bg-[var(--surface-solid)] text-[var(--ink)]">
          {currentSymbol} (Custom)
        </option>
      )}
    </>
  );
}
