"use client";

import Link from "next/link";
import { ArrowRight, Terminal } from "lucide-react";
import { useEffect, useRef } from "react";
import { TopNav } from "@/components/TopNav";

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
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const heroRef = useRef<HTMLDivElement>(null);

  // Ambrel-inspired living generative volatility-strand canvas driven by scroll + idle motion
  // Pauses off-screen and stays completely still under prefers-reduced-motion.
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = heroRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let rafId = 0;
    let visible = true;
    let phase = 0;

    const drawFrame = (t: number) => {
      const rect = container.getBoundingClientRect();
      const W = Math.max(300, Math.floor(rect.width));
      const H = 260;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== W * dpr || canvas.height !== H * dpr) {
        canvas.width = W * dpr;
        canvas.height = H * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const scrollProg = Math.max(0, Math.min(1, window.scrollY / 900));

      ctx.fillStyle = "#080a0e";
      ctx.fillRect(0, 0, W, H);

      // Subtle coordinate grid
      ctx.strokeStyle = "rgba(241, 237, 228, 0.05)";
      ctx.lineWidth = 1;
      for (let y = 40; y < H; y += 45) {
        ctx.beginPath();
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(W, y + 0.5);
        ctx.stroke();
      }

      // Strands morphing from noisy chop into high-R^2 OLS trend + GBM cone envelope
      const strands = 9;
      const midY = H * 0.52;
      for (let s = 0; s < strands; s++) {
        const norm = (s / (strands - 1)) * 2 - 1; // -1 .. +1
        const isCenter = s === Math.floor(strands / 2);
        ctx.beginPath();
        for (let x = 0; x <= W; x += 6) {
          const u = x / W;
          const coneSpread = Math.sqrt(u) * (46 + scrollProg * 34) * norm;
          const drift = -u * (34 + scrollProg * 28);
          const wave =
            Math.sin(u * 7.5 + t * 0.8 + s * 0.65) * (8 * (1 - Math.abs(norm) * 0.45));
          const y = midY + drift + coneSpread + wave;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = isCenter
          ? "#e59a3c"
          : Math.abs(norm) > 0.75
            ? "rgba(229, 154, 60, 0.42)"
            : "rgba(241, 237, 228, 0.16)";
        ctx.lineWidth = isCenter ? 2 : 1;
        ctx.stroke();
      }

      ctx.fillStyle = "#98a4b3";
      ctx.font = "11px 'JetBrains Mono', monospace";
      ctx.fillText("OLS LINEARITY + GBM DISPERSION CONE (LIVE SCROLL FIELD)", 16, 24);
      ctx.fillStyle = "#e59a3c";
      ctx.fillText(`SCROLL PHASE ${(scrollProg * 100).toFixed(0)}%`, W - 135, 24);
    };

    drawFrame(0);
    if (prefersReduced) return;

    const io = new IntersectionObserver(
      (entries) => {
        visible = entries[0]?.isIntersecting ?? false;
      },
      { threshold: 0.05 },
    );
    io.observe(container);

    const tick = () => {
      if (visible) {
        phase += 0.012;
        drawFrame(phase);
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      io.disconnect();
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div className="min-h-screen flex flex-col">
      <TopNav />

      <main id="main-content" className="mx-auto w-full max-w-[1120px] flex-1 px-4 py-10 sm:px-6">
        <header className="border-b border-[var(--line)] pb-8">
          <h1 className="font-display text-4xl font-medium tracking-[-0.03em] text-[var(--ink)] sm:text-5xl">
            Four Institutional Repositories, Synthesized Without Illusions
          </h1>
          <p className="mt-4 max-w-[66ch] text-base leading-relaxed text-[var(--muted)]">
            Tape &amp; Chalk combines factor engineering from Microsoft Qlib, time-series numerical discipline from Goldman Sachs GS-Quant, scenario cones and solvency checks from JPMorgan Python Training, and maieutic pedagogy from Jane Street&apos;s Socratic Tutor. Every calculation runs deterministically in TypeScript and is verified against an independent Python standard-library numerical oracle.
          </p>
        </header>

        {/* Generative Volatility & Linearity Strand Canvas */}
        <section aria-label="Interactive volatility dispersion visualization" className="mt-8">
          <div
            ref={heroRef}
            className="overflow-hidden rounded-[3px] border border-[var(--line)] bg-[var(--well)]"
          >
            <canvas
              ref={canvasRef}
              className="block h-[260px] w-full"
              role="img"
              aria-label="Generative visualization of linear trend and geometric Brownian motion dispersion cone"
            />
          </div>
        </section>

        {/* Four-Repository Synthesis Chapters */}
        <section aria-label="Repository analysis chapters" className="mt-12 space-y-6">
          <h2 className="font-display text-2xl font-medium tracking-[-0.02em] text-[var(--ink)]">
            What We Adopted and What We Repaired
          </h2>
          <div className="divide-y divide-[var(--line)] rounded-[3px] border border-[var(--line)] bg-[var(--surface)]">
            {REPO_CHAPTERS.map((ch) => (
              <article key={ch.repo} className="grid grid-cols-1 gap-4 p-6 md:grid-cols-12">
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
                    <strong className="text-[var(--accent)]">Audited &amp; Repaired:</strong> {ch.fixed}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* Audited Upstream Pitfalls Table */}
        <section aria-label="Upstream deviation audit" className="mt-12">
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
        <section aria-label="Command line bot usage" className="mt-12 rounded-[3px] border border-[var(--line)] bg-[var(--surface)] p-6">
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
            <Link href="/" className="btn-primary text-xs">
              <span>Open Operate Workbench</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
            <Link href="/learn" className="btn-instrument text-xs">
              <span>Launch Socratic Studio</span>
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
