"use client";

import Link from "next/link";
import { ArrowRight, Terminal } from "lucide-react";
import { TapeFibresCanvas } from "@/components/TapeFibresCanvas";
import { TopNav } from "@/components/TopNav";
import { SpotlightSurface } from "@/components/react-bits/SpotlightSurface";

const REPO_CHAPTERS = [
  {
    repo: "microsoft/qlib",
    role: "Factor Engineering & Risk Accumulation",
    adopted:
      "Curated Alpha158 interpretable factor families: K-bar geometry (KMID, KLEN, KUP, KLOW, KSFT), rolling OLS regression (BETA trend slope, RSQR linearity, RESI displacement), range recency (RSV, IMAX, IMIN), price-volume correlation (CORR, CORD), and dual sum/product risk diagnostics.",
    fixed:
      "Inverted ROC/MA orientation surfaced transparently alongside conventional signed returns; replaced min_periods=1 warmup with strict full-window null warmup; replaced absolute 2e-5 variance mask with relative tolerance so sub-cent crypto tokens are never blanked; replaced 238 China A-share annualization with explicit 252/365.",
  },
  {
    repo: "goldmansachs/gs-quant",
    role: "Time-Series Indicators & Econometric Discipline",
    adopted:
      "SMA, SMA-seeded EMA, Wilder SMMA, Wilder RSI(14), Bollinger Bands (ddof=1), MACD(12,26,9), ATR(14), realized log-return volatility, EWMA volatility, max drawdown, Sharpe/Sortino ratios, and timestamp-aligned beta/correlation.",
    fixed:
      "Passed annualization factor explicitly instead of date-spacing heuristics (preventing daily crypto from getting 252); added explicit flat-series RSI=50 branch with flag instead of upstream 100; replaced full-sample winsorize with strictly causal trailing-window winsorize passing prefix-invariance tests.",
  },
  {
    repo: "jpmorganchase/python-training",
    role: "Market Data Workflows, Scenario Cones & Solvency Guardrails",
    adopted:
      "Public web API ingestion with validation, caching, and incomplete-bar exclusion (Binance Public Vision + Yahoo Finance chart); ATM straddle expected absolute move √(2/π)·σ·√T paired with closed-form GBM lognormal quantiles and seeded Monte Carlo paths; book-equity Altman Z'' credit health check.",
    fixed:
      "Explicitly separated realized-volatility cones from implied-volatility moves (with manual IV input) and zero-drift default; enforced Altman book-equity specification with point-in-time filedDate <= asOfDate guard and clean Not Applicable disclosure for crypto and ETFs.",
  },
  {
    repo: "janestreet/agent_skills/socratic-tutor",
    role: "Maieutic Pedagogy & Earned Mastery Engine",
    adopted:
      "Deterministic tutoring state machine anchored to frozen AnalysisSnapshots: 4-question diagnostic placement before teaching, 7-subskill 0 to 5 ASCII skill map, one question at a time, chart masking and candle replay, narrowing probes on first mistake, reveal after 2 failed attempts plus immediate re-test, devil's advocate challenges, and save/resume commands.",
    fixed:
      "Bound every question rubric to an immutable snapshotId so live ticks never invalidate an in-flight answer, and enforced 2+ independent demonstrations including unprompted recall before level promotion.",
  },
];

const UPSTREAM_FIXES = [
  ["Yahoo live daily bar repainting", "Drops or flags incomplete bars whose close timestamp exceeds clock time"],
  ["Qlib inverted ROC/MA sign", "Computes conventional C_t/C_{t-n} - 1 while logging raw Qlib ratio separately"],
  ["Qlib min_periods=1 early factor noise", "Returns null until full trailing window is populated"],
  ["Qlib 2e-5 absolute variance mask", "Uses relative tolerance 1e-12 * mean(|x|) for sub-cent crypto tokens"],
  ["GS-Quant 252 inference on crypto", "Requires explicit annualization argument: 252 equities, 365 daily crypto"],
  ["GS-Quant RSI=100 on flat series", "Returns 50 with flatFlags[i]=true when gains and losses are both zero"],
  ["GS-Quant full-sample winsorize leakage", "Strictly causal trailing-window winsorize verified by prefix invariance"],
  ["JPM straddle vs 1σ conflation", "Labels √(2/π)·σ·√T as Expected Absolute Move; plots GBM P05..P95 separately"],
];

export function MethodFieldbook() {
  return (
    <div className="min-h-screen flex flex-col">
      <TopNav />

      <main id="main-content" className="mx-auto w-full max-w-[1120px] flex-1 px-4 py-10 sm:px-6">
        <header data-reveal="up" data-intro="" className="border-b border-[var(--line)] pb-8">
          <h1 className="font-display text-4xl font-medium tracking-[-0.03em] text-[var(--ink)] sm:text-5xl">
            Four Institutional Repositories, Synthesized Without Illusions
          </h1>
          <p className="mt-4 max-w-[66ch] text-base leading-relaxed text-[var(--muted)]">
            Tape &amp; Chalk combines factor engineering from Microsoft Qlib, time-series numerical discipline from Goldman Sachs GS-Quant, scenario cones and solvency checks from JPMorgan Python Training, and maieutic pedagogy from Jane Street&apos;s Socratic Tutor. Every calculation runs deterministically in TypeScript and is verified against an independent Python standard-library numerical oracle.
          </p>
        </header>

        {/* Ambrel-inspired Sticky Scroll-Driven Copper Fibre Stage (single GSAP+Lenis clock) */}
        <section
          aria-label="Scroll-driven quantitative architecture visualization"
          className="mt-8"
        >
          <div className="sticky top-[56px] z-20 bg-[var(--ground)] pt-3 pb-2">
            <div className="overflow-hidden rounded-[3px] border border-[var(--line)] bg-[var(--well)] shadow-[0_14px_40px_rgba(0,0,0,0.45)]">
              <TapeFibresCanvas mode="cinematic" height={280} />
            </div>
          </div>

          {/* Four-Repository Synthesis Chapters scrolling beneath the live stage */}
          <div className="mt-10 space-y-6">
            <h2
              data-reveal="up"
              className="font-display text-2xl font-medium tracking-[-0.02em] text-[var(--ink)]"
            >
              What We Adopted and What We Repaired
            </h2>
            <div className="divide-y divide-[var(--line)] rounded-[3px] border border-[var(--line)] bg-[var(--surface)]">
              {REPO_CHAPTERS.map((ch) => (
                <SpotlightSurface key={ch.repo}>
                  <article
                    data-reveal="up"
                    className="grid grid-cols-1 gap-4 p-6 md:grid-cols-12"
                  >
                    <div className="md:col-span-4">
                      <div className="font-mono-num text-xs font-semibold text-[var(--accent)]">
                        {ch.repo}
                      </div>
                      <h3 className="mt-1 font-display text-xl font-medium text-[var(--ink)]">
                        {ch.role}
                      </h3>
                    </div>
                    <div className="space-y-3 text-sm md:col-span-8">
                      <p className="leading-relaxed text-[var(--ink)]/90">
                        <strong className="text-[var(--ink)]">Adopted:</strong> {ch.adopted}
                      </p>
                      <p className="leading-relaxed text-[var(--muted)]">
                        <strong className="text-[var(--accent)]">Audited &amp; Repaired:</strong>{" "}
                        {ch.fixed}
                      </p>
                    </div>
                  </article>
                </SpotlightSurface>
              ))}
            </div>
          </div>
        </section>

        {/* Audited Upstream Pitfalls Table */}
        <section aria-label="Upstream deviation audit" className="mt-12" data-reveal="up">
          <h2 className="font-display text-2xl font-medium tracking-[-0.02em] text-[var(--ink)]">
            Calculation Contract &amp; Upstream Audit Log
          </h2>
          <div className="mt-4 overflow-x-auto rounded-[3px] border border-[var(--line)] bg-[var(--surface)]">
            <table className="w-full min-w-[540px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--line)] bg-[var(--well)] font-mono-num text-[11px] uppercase tracking-[0.06em] text-[var(--muted)]">
                  <th className="px-4 py-3">Upstream Trap Identified</th>
                  <th className="px-4 py-3">Tape &amp; Chalk Safeguard</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {UPSTREAM_FIXES.map(([trap, fix]) => (
                  <tr key={trap}>
                    <td className="px-4 py-3 font-medium text-[var(--ink)]">{trap}</td>
                    <td className="px-4 py-3 text-[var(--muted)]">{fix}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* CLI Bot Reference */}
        <SpotlightSurface className="mt-12 rounded-[3px] border border-[var(--line)] bg-[var(--surface)] p-6">
          <section aria-label="Command line bot usage" data-reveal="up">
            <div className="flex items-center gap-2 text-[var(--accent)]">
              <Terminal className="h-4 w-4" aria-hidden="true" />
              <h2 className="font-display text-xl font-medium text-[var(--ink)]">
                Run the Same Engine From Your Terminal
              </h2>
            </div>
            <p className="mt-2 max-w-[68ch] text-sm text-[var(--muted)]">
              The CLI bot shares the exact TypeScript engine and Socratic state machine as this web workbench.
            </p>
            <pre className="mt-4 overflow-x-auto rounded-[2px] border border-[var(--line)] bg-[var(--well)] p-4 font-mono-num text-xs leading-relaxed text-[var(--ink)]">
{`# Full live technical dossier for crypto (Binance) or stocks (Yahoo)
npm run bot -- BTC-USD
npm run bot -- NVDA

# Interactive Jane Street Socratic Tutor directly in your terminal
npm run bot -- ETH-USD --teach

# Verify TypeScript quant math against the independent Python stdlib oracle
npm run oracle
npm test`}
            </pre>

            <div className="mt-5 flex flex-wrap gap-3">
              <Link href="/" data-magnetic="0.18" className="btn-primary text-xs">
                <span>Open Operate Workbench</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
              <Link href="/learn" className="btn-instrument text-xs">
                <span>Launch Socratic Studio</span>
              </Link>
            </div>
          </section>
        </SpotlightSurface>
      </main>
    </div>
  );
}
