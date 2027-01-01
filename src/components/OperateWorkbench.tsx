"use client";

import Link from "next/link";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Calculator,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  FlaskConical,
  HelpCircle,
  RefreshCw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChartCanvas } from "@/components/ChartCanvas";
import { CinematicHeroStage } from "@/components/CinematicHeroStage";
import { TopNav } from "@/components/TopNav";
import { WatchlistOptions } from "@/components/WatchlistOptions";
import { CountUp } from "@/components/react-bits/CountUp";
import { DecryptedText } from "@/components/react-bits/DecryptedText";
import { SpotlightSurface } from "@/components/react-bits/SpotlightSurface";
import { WATCHLIST } from "@/data/fixtures";
import { scrollToTarget } from "@/engine";
import { prefersReducedMotion } from "@/engine/env";
import { GUIDE_SWATCH_COLOR, getMeterVisuals, getMoodColor } from "@/lib/tone";
import { useHourlyRefresh } from "@/lib/useHourlyRefresh";
import { buildBeginnerBrief, type ChartGuideId } from "@/quant/beginner";
import type { CouncilReport } from "@/quant/council";
import {
  formatNum as fmtNum,
  formatPct as fmtPct,
  formatPrice as fmtPrice,
  formatPriceInput,
} from "@/quant/format";
import { computeStraddleBreakevens } from "@/quant/jpm-models";
import type { AnalysisSnapshot, AssetClass, EvidenceClaim, Interval } from "@/quant/types";

gsap.registerPlugin(ScrollTrigger);

interface OperateWorkbenchProps {
  initialSnapshot: AnalysisSnapshot;
  initialCouncil?: CouncilReport | null;
}

const GUIDE_TO_OVERLAY_FOCUS: Record<
  ChartGuideId,
  "regression" | "bollinger" | "rsi" | "volume" | "drawdown" | "cone" | undefined
> = {
  candles: undefined,
  averages: undefined,
  trend: "regression",
  bollinger: "bollinger",
  cone: "cone",
  rsi: undefined, // do not lock sub-pane when user switches MACD/Volume/Drop %
};

export function OperateWorkbench({ initialSnapshot, initialCouncil = null }: OperateWorkbenchProps) {
  const [snapshot, setSnapshot] = useState<AnalysisSnapshot>(initialSnapshot);
  const [council, setCouncil] = useState<CouncilReport | null>(initialCouncil);
  const [symbol, setSymbol] = useState(initialSnapshot.instrument.symbol);
  const [interval, setInterval] = useState<Interval>(initialSnapshot.interval);
  const [pairCategory, setPairCategory] = useState<"all" | AssetClass>("all");
  const [mobileTicker, setMobileTicker] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Beginner-first default with 1-click Quant Details toggle
  const [viewMode, setViewMode] = useState<"beginner" | "quant">("beginner");
  const [selectedGuideId, setSelectedGuideId] = useState<ChartGuideId>("trend");
  const [tourStepIdx, setTourStepIdx] = useState<number | null>(null);

  // Quant Details Claim-to-Evidence state (separate hover preview from pinned click)
  const [hoveredClaim, setHoveredClaim] = useState<EvidenceClaim | null>(null);
  const [pinnedClaim, setPinnedClaim] = useState<EvidenceClaim | null>(null);
  const activeClaim = hoveredClaim ?? pinnedClaim;
  const abortRef = useRef<AbortController | null>(null);
  const studioStageRef = useRef<HTMLDivElement>(null);

  // Chart overlay controls
  const [showBollinger, setShowBollinger] = useState(true);
  const [showRegression, setShowRegression] = useState(true);
  const [showCone, setShowCone] = useState(true);
  const [subPane, setSubPane] = useState<"rsi" | "macd" | "volume" | "drawdown">("rsi");

  // Institutional analytical deck tab
  const [deckTab, setDeckTab] = useState<"alpha158" | "risk" | "scenarios">("alpha158");

  // JPMorgan manual IV + straddle calculator state
  const [manualIvPct, setManualIvPct] = useState<string>("");
  const lastClose = snapshot.bars[snapshot.bars.length - 1]?.close ?? 100;
  const [straddleStrike, setStraddleStrike] = useState<string>(formatPriceInput(lastClose));
  const [callPrem, setCallPrem] = useState<string>(formatPriceInput(lastClose * 0.035));
  const [putPrem, setPutPrem] = useState<string>(formatPriceInput(lastClose * 0.032));

  const brief = useMemo(() => buildBeginnerBrief(snapshot), [snapshot]);

  // Subtle Ambrel-inspired 3D perspective studio rise on scroll (desktop only, skipped under reduced motion)
  useEffect(() => {
    const el = studioStageRef.current;
    if (!el || prefersReducedMotion()) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        el,
        {
          y: 36,
          rotateX: 7,
          scale: 0.985,
          transformPerspective: 1400,
          transformOrigin: "center top",
        },
        {
          y: 0,
          rotateX: 0,
          scale: 1,
          ease: "power2.out",
          clearProps: "transform",
          scrollTrigger: {
            trigger: el,
            start: "top 92%",
            end: "top 42%",
            scrub: 0.6,
          },
        },
      );
    }, el);
    return () => ctx.revert();
  }, []);

  useEffect(() => {
    const c = snapshot.bars[snapshot.bars.length - 1]?.close ?? 100;
    setStraddleStrike(formatPriceInput(c));
    setCallPrem(formatPriceInput(c * 0.035));
    setPutPrem(formatPriceInput(c * 0.032));
  }, [snapshot.id, snapshot.bars]);

  const fetchSnapshot = useCallback(
    async (
      nextSymbol: string,
      nextInterval: Interval,
      ivDecimal?: number | null,
      forceFresh = false,
    ) => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setLoading(true);
      setErrorMsg(null);
      try {
        const qs = new URLSearchParams({
          symbol: nextSymbol,
          interval: nextInterval,
        });
        if (ivDecimal && ivDecimal > 0) qs.set("iv", String(ivDecimal));
        if (forceFresh) qs.set("refresh", "1");
        const res = await fetch(`/api/analyze?${qs.toString()}`, { signal: ctrl.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as AnalysisSnapshot;
        if (ctrl.signal.aborted) return;
        setSnapshot(data);
        setSymbol(data.instrument.symbol);
        setInterval(data.interval);
        setHoveredClaim(null);
        setPinnedClaim(null);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setErrorMsg(err instanceof Error ? err.message : "Could not load market data.");
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    },
    [],
  );

  const hourly = useHourlyRefresh(async () => {
    const parsedIv = manualIvPct ? Number(manualIvPct) / 100 : null;
    await fetchSnapshot(symbol, interval, parsedIv, true);
    try {
      const cRes = await fetch("/api/council");
      if (cRes.ok) {
        const cData = (await cRes.json()) as { report: CouncilReport | null };
        if (cData.report) setCouncil(cData.report);
      }
    } catch {
      // keep existing council state if refresh fails transiently
    }
  }, true);

  const visibleWatchlist = useMemo(() => {
    if (pairCategory === "all") return WATCHLIST;
    return WATCHLIST.filter((w) => w.assetClass === pairCategory);
  }, [pairCategory]);

  const lastIdx = snapshot.bars.length - 1;
  const prevClose = snapshot.bars[Math.max(0, lastIdx - 1)]?.close ?? lastClose;
  const oneBarRet = prevClose > 0 ? lastClose / prevClose - 1 : 0;
  const roc20 = snapshot.factors.roc20[lastIdx];

  const activeTourStep = tourStepIdx !== null ? brief.tourSteps[tourStepIdx] ?? null : null;
  const activeGuide =
    brief.chartGuides.find((g) => g.id === (activeTourStep?.guideId ?? selectedGuideId)) ??
    brief.chartGuides[0];

  // Compute live highlight range for the canvas from either Quant Claim, Guided Tour, or Selected Line Guide
  const computedHighlightRange = useMemo(() => {
    if (viewMode === "quant" && activeClaim?.highlightRange) return undefined; // handled by activeClaim prop
    if (activeTourStep) {
      return {
        startIndex: activeTourStep.highlightRange[0],
        endIndex: activeTourStep.highlightRange[1],
        overlayFocus: GUIDE_TO_OVERLAY_FOCUS[activeTourStep.guideId],
      };
    }
    if (viewMode === "beginner" && activeGuide) {
      return {
        startIndex: activeGuide.highlightRange[0],
        endIndex: activeGuide.highlightRange[1],
        overlayFocus: GUIDE_TO_OVERLAY_FOCUS[activeGuide.id],
      };
    }
    return undefined;
  }, [viewMode, activeClaim, activeTourStep, activeGuide]);

  const effectiveSubPane = activeTourStep?.recommendedSubPane ?? subPane;

  const straddleCalc = computeStraddleBreakevens(
    Number(straddleStrike) || lastClose,
    Math.max(0, Number(callPrem) || 0),
    Math.max(0, Number(putPrem) || 0),
  );

  const regimeColor = getMoodColor(brief.mood);
  const isTourActive = tourStepIdx !== null;

  const startGuidedTour = useCallback(() => {
    setViewMode("beginner");
    setTourStepIdx(0);
    requestAnimationFrame(() => scrollToTarget("#chart-desk"));
  }, []);

  return (
    <div className="min-h-screen flex flex-col">
      <TopNav
        symbol={symbol}
        interval={interval}
        source={snapshot.source}
        onSelectSymbol={(s) => fetchSnapshot(s, interval)}
        onSelectInterval={(iv) => fetchSnapshot(symbol, iv)}
      />

      <main id="main-content" className="flex-1">
        {/* 1. Full-Bleed Cinematic Scroll Hero */}
        <CinematicHeroStage
          snapshot={snapshot}
          brief={brief}
          oneBarRet={oneBarRet}
          onStartTour={startGuidedTour}
        />

        {/* 2. Live Beginner-First Interactive Chart Studio */}
        <div
          id="live-studio"
          ref={studioStageRef}
          className="mx-auto w-full max-w-[1400px] scroll-mt-24 px-4 py-10 sm:px-6 lg:py-14"
        >
          {/* Mobile-only Asset Dropdown, Custom Ticker Search, 1D/1W & Provenance Strip */}
          <section
            aria-label="Mobile asset controls"
            className="glass-panel mb-5 flex flex-col gap-2.5 p-3.5 md:hidden"
          >
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="mobile-symbol-select" className="sr-only">
                Select asset
              </label>
              <select
                id="mobile-symbol-select"
                value={WATCHLIST.some((w) => w.symbol === symbol) ? symbol : "CUSTOM"}
                onChange={(e) => {
                  if (e.target.value !== "CUSTOM") fetchSnapshot(e.target.value, interval);
                }}
                className="btn-instrument font-mono-num min-w-0 flex-1 text-xs"
              >
                <WatchlistOptions currentSymbol={symbol} />
              </select>

              <div className="flex items-center rounded-full border border-[var(--line)] bg-[var(--well)] p-0.5">
                {(["15m", "1h", "1d", "1w"] as Interval[]).map((iv) => (
                  <button
                    key={iv}
                    type="button"
                    onClick={() => fetchSnapshot(symbol, iv)}
                    data-active={interval === iv ? "true" : "false"}
                    className="min-h-[32px] rounded-full px-2.5 font-mono-num text-xs uppercase text-[var(--muted)] data-[active=true]:bg-[var(--accent)] data-[active=true]:font-semibold data-[active=true]:text-[var(--accent-ink)]"
                  >
                    {iv}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const cleaned = mobileTicker.trim().toUpperCase();
                  if (!cleaned) return;
                  fetchSnapshot(cleaned, interval);
                  setMobileTicker("");
                }}
                className="flex flex-1 items-center"
              >
                <label htmlFor="mobile-custom-ticker" className="sr-only">
                  Enter any stock or crypto ticker
                </label>
                <div className="relative flex flex-1 items-center">
                  <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--muted)]" />
                  <input
                    id="mobile-custom-ticker"
                    type="text"
                    value={mobileTicker}
                    onChange={(e) => setMobileTicker(e.target.value)}
                    placeholder="Any ticker (SPY, AMD, DOGE)"
                    className="h-9 w-full rounded-l-full border border-[var(--line)] bg-[var(--well)] pl-8 pr-2 font-mono-num text-xs text-[var(--ink)] placeholder:text-[var(--muted)]"
                  />
                  <button
                    type="submit"
                    className="btn-instrument h-9 rounded-l-none rounded-r-full border-l-0 px-3 text-xs"
                  >
                    Go
                  </button>
                </div>
              </form>
              <span className="shrink-0 rounded-full border border-[var(--line)] bg-[var(--well)] px-2.5 py-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--accent)]">
                {snapshot.source.mode}
              </span>
            </div>
          </section>

          {/* Live 3-Model AI Council Consensus Strip */}
          {council && (
            <section
              aria-label="Latest 3-Model AI Council pick"
              className="glass-panel mb-5 flex flex-wrap items-center justify-between gap-4 border-[var(--accent)]/25 px-4 py-3.5 sm:px-5"
            >
              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--positive-soft)] px-3 py-1 font-mono-num text-[11px] font-semibold text-[var(--positive)]">
                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    3-MODEL COUNCIL:{" "}
                    {council.consensus.recommendedPair.symbol}{" "}
                    {council.consensus.recommendedPair.direction} ·{" "}
                    {council.consensus.combinedConfidence}%
                  </span>
                </span>
                <span className="font-mono-num text-xs text-[var(--muted)]">
                  {council.seats
                    .map((s) => `${s.seatId.toUpperCase()} ${s.confidence}%`)
                    .join(" · ")}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    fetchSnapshot(council.consensus.recommendedPair.symbol, interval)
                  }
                  className="btn-instrument text-xs"
                >
                  <span>Chart {council.consensus.recommendedPair.symbol}</span>
                </button>
                <Link
                  href="/council"
                  prefetch={false}
                  className="btn-primary px-3.5 py-2 text-xs"
                >
                  <span>Full Debate &amp; Four-Pair Scanner</span>
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </section>
          )}

          {/* Quick-Pick Asset Pills + Hourly Auto-Refresh + Mode Toggle Bar */}
          <section className="mb-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                className="flex flex-wrap items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--well)] p-1"
                role="group"
                aria-label="Trading pair category"
              >
                {(
                  [
                    ["all", `All (${WATCHLIST.length})`],
                    ["crypto", `Crypto (${WATCHLIST.filter((w) => w.assetClass === "crypto").length})`],
                    ["equity", `Stocks (${WATCHLIST.filter((w) => w.assetClass === "equity").length})`],
                    ["etf", `ETFs (${WATCHLIST.filter((w) => w.assetClass === "etf").length})`],
                  ] as Array<["all" | AssetClass, string]>
                ).map(([cat, label]) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setPairCategory(cat)}
                    data-active={pairCategory === cat ? "true" : "false"}
                    className="min-h-[30px] rounded-full px-3 text-xs text-[var(--muted)] transition-colors hover:text-[var(--ink)] data-[active=true]:bg-[var(--surface-raised)] data-[active=true]:font-semibold data-[active=true]:text-[var(--ink)]"
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => hourly.setAutoRefresh((v) => !v)}
                  data-active={hourly.autoRefresh ? "true" : "false"}
                  className="btn-instrument font-mono-num text-xs"
                  title="Automatically refreshes live market data every 60 minutes"
                >
                  <Clock className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                  <span>
                    1h Refresh {hourly.autoRefresh ? hourly.countdownLabel : "Paused"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void hourly.triggerNow()}
                  disabled={loading}
                  aria-label="Refresh live market data now"
                  className="btn-instrument text-xs disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 text-[var(--accent-cyan)] ${loading ? "animate-spin" : ""}`}
                    aria-hidden="true"
                  />
                  <span>Refresh</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4">
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="Trading pairs"
              >
                {visibleWatchlist.map((item) => {
                  const active = item.symbol === symbol;
                  return (
                    <button
                      key={item.symbol}
                      type="button"
                      onClick={() => {
                        hourly.resetTimer();
                        fetchSnapshot(item.symbol, interval);
                      }}
                      data-active={active ? "true" : "false"}
                      title={`${item.symbol} · ${item.name}`}
                      className="btn-instrument font-mono-num px-3 py-1.5 text-xs"
                    >
                      <span>{item.symbol}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {/* Beginner Guide vs Quant Details Segmented Pill */}
                <div
                  className="inline-flex items-center rounded-full border border-[var(--line)] bg-[var(--well)] p-1"
                  role="group"
                  aria-label="Explanation depth"
                >
                  <button
                    type="button"
                    onClick={() => setViewMode("beginner")}
                    data-active={viewMode === "beginner" ? "true" : "false"}
                    className="inline-flex min-h-[32px] items-center gap-1.5 rounded-full px-3.5 text-xs font-medium text-[var(--muted)] transition-all data-[active=true]:bg-[var(--accent)] data-[active=true]:font-semibold data-[active=true]:text-[var(--accent-ink)]"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Beginner Guide</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setViewMode("quant");
                      setTourStepIdx(null);
                    }}
                    data-active={viewMode === "quant" ? "true" : "false"}
                    className="inline-flex min-h-[32px] items-center gap-1.5 rounded-full px-3.5 text-xs font-medium text-[var(--muted)] transition-all data-[active=true]:bg-[var(--surface-raised)] data-[active=true]:text-[var(--ink)]"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Quant Details</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (tourStepIdx !== null) {
                      setTourStepIdx(null);
                    } else {
                      startGuidedTour();
                    }
                  }}
                  data-active={tourStepIdx !== null ? "true" : "false"}
                  className="btn-instrument text-xs"
                >
                  <Compass className="h-3.5 w-3.5 text-[var(--accent-cyan)]" aria-hidden="true" />
                  <span>{tourStepIdx !== null ? "Exit Chart Tour" : "4-Step Guided Tour"}</span>
                </button>
              </div>
            </div>
          </section>

          {/* Plain-English 3-Second Verdict Banner (collapses cleanly while Guided Tour is docked so chart stays above the fold!) */}
          {!isTourActive && (
            <SpotlightSurface className="glass-panel mb-6 p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-5">
                <div className="max-w-[68ch]">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--line)] bg-[var(--well)] px-3 py-1 text-xs font-semibold"
                      style={{ color: regimeColor }}
                    >
                      {brief.mood === "bullish" && <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />}
                      {brief.mood === "bearish" && <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />}
                      <DecryptedText text={snapshot.regime.label} />
                    </span>
                    <span className="font-mono-num text-xs text-[var(--muted)]">
                      {snapshot.instrument.symbol} · {snapshot.instrument.assetClass.toUpperCase()} ·{" "}
                      {snapshot.conventions.annualizationFactor}d basis
                    </span>
                  </div>

                  <h2 className="mt-3 font-display text-2xl font-medium tracking-[-0.03em] text-[var(--ink)] sm:text-3xl">
                    {brief.headline}
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--muted)] sm:text-base">
                    {brief.summary}
                  </p>
                  <p className="mt-3 text-xs leading-relaxed text-[var(--ink)]/90 sm:text-sm">
                    <strong className="text-[var(--accent)]">What to watch next:</strong>{" "}
                    {brief.whatToWatchNext}
                  </p>
                </div>

                {/* Price & Key Beginner Levels */}
                <div className="grid w-full grid-cols-2 gap-2.5 sm:w-auto sm:min-w-[330px]">
                  <div className="rounded-xl border border-[var(--line)] bg-[var(--well)]/80 px-3.5 py-3">
                    <div className="text-[11px] text-[var(--muted)]">Current Price</div>
                    <div className="mt-1 font-mono-num text-lg font-semibold text-[var(--ink)]">
                      $<CountUp value={lastClose} format={fmtPrice} />
                    </div>
                    <div
                      className="mt-0.5 font-mono-num text-[11px]"
                      style={{ color: oneBarRet >= 0 ? "var(--positive)" : "var(--negative)" }}
                    >
                      {oneBarRet >= 0 ? "▲" : "▼"} {fmtPct(oneBarRet)} 1B · 20B {fmtPct(roc20)}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--line)] bg-[var(--well)]/80 px-3.5 py-3">
                    <div className="text-[11px] text-[var(--muted)]">Typical 14-Day Swing</div>
                    <div className="mt-1 font-mono-num text-base font-semibold text-[var(--accent)]">
                      {brief.keyLevels.expected14dMovePctLabel}
                    </div>
                    <div className="mt-0.5 font-mono-num text-[11px] text-[var(--muted)]">
                      {brief.keyLevels.expected14dMoveDollarsLabel}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--line)] bg-[var(--well)]/80 px-3.5 py-2.5">
                    <div className="text-[11px] text-[var(--muted)]">20-Candle Floor</div>
                    <div className="mt-0.5 font-mono-num text-sm font-medium text-[var(--ink)]">
                      {brief.keyLevels.recentFloorLabel}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--line)] bg-[var(--well)]/80 px-3.5 py-2.5">
                    <div className="text-[11px] text-[var(--muted)]">20-Candle Ceiling</div>
                    <div className="mt-0.5 font-mono-num text-sm font-medium text-[var(--ink)]">
                      {brief.keyLevels.recentCeilingLabel}
                    </div>
                  </div>
                </div>
              </div>
            </SpotlightSurface>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="mb-5 rounded-xl border border-[var(--negative)] bg-[var(--negative-soft)] px-4 py-3 text-sm text-[var(--ink)]"
            >
              {errorMsg}
            </div>
          )}

          {snapshot.warnings.length > 0 && (
            <div className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-2.5 text-xs text-[var(--muted)]">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[var(--accent-cyan)]" aria-hidden="true" />
              <span>{snapshot.warnings[0]}</span>
              <span className="ml-auto font-mono-num text-[11px]">
                Feed: {snapshot.source.provider}
              </span>
            </div>
          )}

          {/* Compact Active 4-Step Guided Chart Tour Spotlight Bar (keeps live candlesticks visible in viewport!) */}
          <div id="chart-desk" className="scroll-mt-24">
          {activeTourStep && (
            <div
              role="region"
              aria-label="Interactive guided chart tour"
              className="glass-panel mb-4 border-[var(--accent-cyan)]/45 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="rounded-full bg-[var(--cyan-soft)] px-3 py-1 font-mono-num text-xs font-semibold text-[var(--accent-cyan)]">
                    Step {activeTourStep.stepNumber} of {brief.tourSteps.length}
                  </span>
                  <h3 className="font-display text-base font-medium text-[var(--ink)] sm:text-lg">
                    {activeTourStep.title}
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={tourStepIdx === 0}
                    onClick={() => setTourStepIdx((i) => Math.max(0, (i ?? 0) - 1))}
                    className="btn-instrument px-3 py-1 text-xs disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Prev</span>
                  </button>
                  {tourStepIdx !== null && tourStepIdx < brief.tourSteps.length - 1 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setTourStepIdx((i) => Math.min(brief.tourSteps.length - 1, (i ?? 0) + 1))
                      }
                      className="btn-primary px-4 py-1 text-xs"
                    >
                      <span>Next Step</span>
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  ) : (
                    <Link
                      href={`/learn?symbol=${encodeURIComponent(symbol)}`}
                      className="btn-primary px-4 py-1 text-xs"
                    >
                      <span>Practice Quiz</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => setTourStepIdx(null)}
                    className="btn-instrument px-2.5 py-1 text-xs"
                    aria-label="Close guided tour"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-2 text-xs sm:text-sm">
                <p className="max-w-[78ch] leading-relaxed text-[var(--ink)]/90">
                  {activeTourStep.body}{" "}
                  <strong className="text-[var(--accent)]">{activeTourStep.takeaway}</strong>
                </p>
              </div>
            </div>
          )}

          {/* Primary Asymmetric Studio: 66% Live Chart + Line Guides | 34% Beginner Meters or Quant Claims */}
          <section
            aria-label="Live technical chart and market explanation"
            className="grid grid-cols-1 gap-6 lg:grid-cols-12"
          >
            {/* Left 8 Cols: Interactive Chart + Clickable Chart-Line Explainers */}
            <div className="flex flex-col gap-3.5 lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Chart overlays">
                  <button
                    type="button"
                    onClick={() => setShowBollinger((v) => !v)}
                    data-active={showBollinger ? "true" : "false"}
                    className="btn-instrument text-xs"
                  >
                    {viewMode === "beginner" ? "Price Envelope" : "Bollinger(20,2)"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowRegression((v) => !v)}
                    data-active={showRegression ? "true" : "false"}
                    className="btn-instrument text-xs"
                  >
                    {viewMode === "beginner" ? "Trend Line" : "OLS Trend(20)"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCone((v) => !v)}
                    data-active={showCone ? "true" : "false"}
                    className="btn-instrument text-xs"
                  >
                    {viewMode === "beginner"
                      ? snapshot.volatilityCone.volSource === "manual-iv"
                        ? "14D Implied-Vol Cone"
                        : "14D Realized-Vol Cone"
                      : snapshot.volatilityCone.volSource === "manual-iv"
                        ? "Implied-Vol Cone"
                        : "Realized-Vol Cone"}
                  </button>
                </div>

                <div
                  className="flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--well)] p-0.5"
                  role="group"
                  aria-label="Sub-pane indicator"
                >
                  {(
                    [
                      { id: "rsi", label: viewMode === "beginner" ? "Speed (RSI)" : "RSI(14)" },
                      { id: "macd", label: "MACD" },
                      { id: "volume", label: "Volume" },
                      { id: "drawdown", label: "Drop %" },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSubPane(tab.id)}
                      data-active={effectiveSubPane === tab.id ? "true" : "false"}
                      className="min-h-[30px] rounded-full px-3 font-mono-num text-[11px] text-[var(--muted)] transition-colors hover:text-[var(--ink)] data-[active=true]:bg-[var(--surface-raised)] data-[active=true]:text-[var(--accent)]"
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
                <ChartCanvas
                  snapshot={snapshot}
                  activeClaim={viewMode === "quant" ? activeClaim : null}
                  highlightRange={computedHighlightRange}
                  showBollinger={showBollinger}
                  showRegression={showRegression}
                  showCone={showCone}
                  subPane={effectiveSubPane}
                />
              </div>

              {/* Interactive Chart-Line Legend & Plain-English Explainer Card */}
              <SpotlightSurface className="glass-panel p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-[var(--ink)]">
                    <HelpCircle className="h-4 w-4 text-[var(--accent-cyan)]" aria-hidden="true" />
                    <span>Tap any chart layer to see what it means right now:</span>
                  </div>
                  <span className="font-mono-num text-[11px] text-[var(--muted)]">
                    {activeGuide.quantAlias}
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Chart line explainers">
                  {brief.chartGuides.map((g) => {
                    const active = g.id === activeGuide.id;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => {
                          setSelectedGuideId(g.id);
                          setTourStepIdx(null);
                          if (g.id === "rsi") setSubPane("rsi");
                        }}
                        data-active={active ? "true" : "false"}
                        className="btn-instrument text-xs"
                      >
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: GUIDE_SWATCH_COLOR[g.id] }}
                          aria-hidden="true"
                        />
                        <span>{g.plainName}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 border-t border-[var(--line)] pt-4 sm:grid-cols-3">
                  <div className="rounded-xl border border-[var(--line)] bg-[var(--well)]/75 p-3">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--accent)]">
                      Right Now on {symbol}
                    </div>
                    <p className="mt-1 text-xs font-medium leading-relaxed text-[var(--ink)]">
                      {activeGuide.liveReadout}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[var(--line)] bg-[var(--well)]/75 p-3">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--accent-cyan)]">
                      How to Read It
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
                      {activeGuide.howToRead}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[var(--line)] bg-[var(--well)]/75 p-3">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink)]">
                      Why It Matters
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
                      {activeGuide.whyItMatters}
                    </p>
                  </div>
                </div>
              </SpotlightSurface>

              {/* Practice Reading Card balanced cleanly beneath the left explainer in Beginner Mode */}
              <SpotlightSurface className="glass-panel p-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <BookOpen className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                    <div>
                      <h3 className="font-display text-base font-medium text-[var(--ink)]">
                        Practice Reading This Exact {symbol} Chart
                      </h3>
                      <p className="mt-1 max-w-[54ch] text-xs leading-relaxed text-[var(--muted)]">
                        Lock this live chart into the Jane Street Socratic Quiz, mask the indicator values, and build intuition one question at a time.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Link
                      href={`/learn?symbol=${encodeURIComponent(symbol)}`}
                      prefetch={false}
                      data-magnetic="0.14"
                      className="btn-primary text-xs"
                    >
                      <span>Start Practice Quiz</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                    <Link
                      href={`/research?symbol=${encodeURIComponent(symbol)}`}
                      prefetch={false}
                      className="btn-instrument text-xs"
                    >
                      <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Backtest</span>
                    </Link>
                  </div>
                </div>
              </SpotlightSurface>
            </div>

            {/* Right 4 Cols: Beginner Visual Signal Meters (Default) OR Quant Claim-to-Evidence List */}
            <div className="flex flex-col gap-3 lg:col-span-4">
              {viewMode === "beginner" ? (
                <>
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-xl font-medium tracking-[-0.02em] text-[var(--ink)]">
                      4 Vital Signs Explained
                    </h2>
                    <span className="font-mono-num text-xs text-[var(--muted)]">
                      Plain English
                    </span>
                  </div>

                  <div className="flex flex-col gap-3">
                    {brief.meters.map((m) => {
                      const { barBg, badgeColor } = getMeterVisuals(m.tone);

                      return (
                        <SpotlightSurface
                          key={m.id}
                          className="glass-panel p-4"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-display text-sm font-medium text-[var(--ink)]">
                              {m.label}
                            </span>
                            <span
                              className="rounded-full border border-[var(--line)] bg-[var(--well)] px-2.5 py-0.5 font-mono-num text-[11px] font-semibold"
                              style={{ color: badgeColor }}
                            >
                              {m.zoneLabel}
                            </span>
                          </div>

                          <div className="mt-2.5 flex items-center gap-3">
                            <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/10">
                              <div
                                className="meter-fill h-full rounded-full"
                                style={{ width: `${Math.max(4, m.score)}%`, background: barBg }}
                              />
                            </div>
                            <span className="font-mono-num text-xs font-semibold text-[var(--ink)]">
                              {m.score}/100
                            </span>
                          </div>

                          <p className="mt-2.5 text-xs leading-relaxed text-[var(--ink)]/90">
                            {m.whatItSaysNow}
                          </p>
                          <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--muted)]">
                            <strong className="text-[var(--ink)]">What it is:</strong> {m.whatItIs}
                          </p>
                          <p className="mt-1 text-[11px] leading-relaxed text-[var(--muted)]">
                            <strong className="text-[var(--accent)]">Why it matters:</strong> {m.whyItMatters}
                          </p>
                        </SpotlightSurface>
                      );
                    })}
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-xl font-medium tracking-[-0.02em] text-[var(--ink)]">
                      Market Reading
                    </h2>
                    <span className="font-mono-num text-xs text-[var(--muted)]">
                      {snapshot.bars.length} closed bars
                    </span>
                  </div>

                  <div className="flex flex-col gap-2.5">
                    {snapshot.claims.map((claim) => {
                      const isActive = activeClaim?.id === claim.id;
                      const catColor =
                        claim.category === "supporting"
                          ? "var(--positive)"
                          : claim.category === "counter" || claim.category === "invalidation"
                            ? "var(--negative)"
                            : "var(--accent-cyan)";

                      return (
                        <button
                          key={claim.id}
                          type="button"
                          className="claim-row"
                          data-active={isActive ? "true" : "false"}
                          onMouseEnter={() => setHoveredClaim(claim)}
                          onMouseLeave={() => setHoveredClaim(null)}
                          onFocus={() => setHoveredClaim(claim)}
                          onBlur={() => setHoveredClaim(null)}
                          onClick={() =>
                            setPinnedClaim((prev) => (prev?.id === claim.id ? null : claim))
                          }
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className="font-mono-num text-[11px] font-semibold uppercase tracking-[0.06em]"
                              style={{ color: catColor }}
                            >
                              {claim.title}
                            </span>
                            <span className="font-mono-num text-[11px] text-[var(--ink)]">
                              {claim.metricLabel}
                            </span>
                          </div>
                          <p className="mt-1.5 text-sm leading-relaxed text-[var(--ink)]/90">
                            {claim.text}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </section>
          </div>

          {/* 3. Deep-Dive Institutional Quant Deck (collapsed to clean invite in Beginner Mode; expanded in Quant Details Mode) */}
          {viewMode === "beginner" ? (
            <section
              aria-label="Institutional math preview"
              className="glass-panel mt-8 flex flex-wrap items-center justify-between gap-4 p-5"
            >
              <div>
                <h2 className="font-display text-lg font-medium text-[var(--ink)]">
                  Want to inspect the raw institutional math behind these gauges?
                </h2>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  Switch to Quant Details for Qlib Alpha158 factors, GS-Quant drawdown &amp; beta tables, JPMorgan volatility cones, straddle breakevens, and Altman Z&apos;&apos; checks.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewMode("quant")}
                className="btn-instrument text-xs"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                <span>Open Quant Details</span>
              </button>
            </section>
          ) : (
          <section
            aria-label="Quantitative factor, risk, and scenario deck"
            className="glass-panel mt-10 p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-4">
              <div>
                <h2 className="font-display text-xl font-medium tracking-[-0.02em] text-[var(--ink)]">
                  Under the Hood: Institutional Quant Deck
                </h2>
                <p className="mt-0.5 text-xs text-[var(--muted)]">
                  Every plain-English meter above is backed by live verifiable math from Microsoft Qlib, Goldman Sachs GS-Quant, and JPMorgan Python Training.
                </p>
              </div>
              <Link href="/method" className="nav-link text-xs">
                <span>Full formula audit</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2" role="tablist" aria-label="Analytical decks">
              {[
                { id: "alpha158", label: "Qlib Alpha158 Factors" },
                { id: "risk", label: "GS-Quant Risk & Beta" },
                { id: "scenarios", label: "JPMorgan Vol Cone & Z''" },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={deckTab === t.id}
                  data-active={deckTab === t.id ? "true" : "false"}
                  onClick={() => setDeckTab(t.id as typeof deckTab)}
                  className="btn-instrument text-xs"
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="mt-5">
              {deckTab === "alpha158" && (
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--well)]/75 p-4">
                    <h3 className="font-mono-num text-xs font-semibold uppercase tracking-[0.06em] text-[var(--accent)]">
                      Candle Geometry (K-Bar) &amp; Trend Regression
                    </h3>
                    <dl className="mt-3 divide-y divide-[var(--line)] text-sm">
                      {[
                        ["Candle Body Ratio (KMID)", fmtPct(snapshot.factors.kbar.kmid[lastIdx]), "(close - open) / open · body thrust"],
                        ["Candle Range (KLEN)", fmtPct(snapshot.factors.kbar.klen[lastIdx], false), "(high - low) / open · total bar span"],
                        ["Upper Wick Pressure (KUP2)", fmtNum(snapshot.factors.kbar.kup2[lastIdx]), "Upper rejection relative to bar range"],
                        ["Lower Wick Defense (KLOW2)", fmtNum(snapshot.factors.kbar.klow2[lastIdx]), "Lower buying tail relative to bar range"],
                        ["20-Bar Trend Slope (BETA)", fmtPct(snapshot.factors.ols20.beta[lastIdx]), "Daily slope normalized by close"],
                        ["20-Bar Trend Smoothness (R²)", fmtNum(snapshot.factors.ols20.rsqr[lastIdx]), "0 = chop · 1 = straight line trend"],
                        ["20-Bar Stretch (RESI)", fmtPct(snapshot.factors.ols20.resi[lastIdx]), "Distance from OLS best-fit line"],
                      ].map(([k, v, note]) => (
                        <div key={k} className="flex items-baseline justify-between gap-4 py-2">
                          <div>
                            <dt className="font-medium text-[var(--ink)]">{k}</dt>
                            <dd className="text-xs text-[var(--muted)]">{note}</dd>
                          </div>
                          <dd className="font-mono-num font-semibold text-[var(--ink)]">{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>

                  <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--well)]/75 p-4">
                    <h3 className="font-mono-num text-xs font-semibold uppercase tracking-[0.06em] text-[var(--accent-cyan)]">
                      Range Position, Recency &amp; Volume Confirmation
                    </h3>
                    <dl className="mt-3 divide-y divide-[var(--line)] text-sm">
                      {[
                        ["20-Bar Return (Signed ROC)", fmtPct(snapshot.factors.roc20[lastIdx]), "Standard signed return over 20 bars"],
                        ["Raw Qlib ROC Ratio", fmtNum(snapshot.factors.qlibRoc20[lastIdx], 4), "C(t-20)/C(t) · below 1.00 = rally"],
                        ["Range Position (RSV20)", fmtNum(snapshot.factors.rsv20[lastIdx]), "0 = at 20-bar low · 1 = at 20-bar high"],
                        ["High Recency (IMAX20)", fmtNum(snapshot.factors.imax20[lastIdx]), "Fraction of window since 20-bar peak"],
                        ["Low Recency (IMIN20)", fmtNum(snapshot.factors.imin20[lastIdx]), "Fraction of window since 20-bar trough"],
                        ["Price-Volume Corr (CORR20)", fmtNum(snapshot.factors.corr20[lastIdx]), "Correlation of price & log volume"],
                        ["Return-Vol Delta (CORD20)", fmtNum(snapshot.factors.cord20[lastIdx]), "Volume expansion on up vs down days"],
                      ].map(([k, v, note]) => (
                        <div key={k} className="flex items-baseline justify-between gap-4 py-2">
                          <div>
                            <dt className="font-medium text-[var(--ink)]">{k}</dt>
                            <dd className="text-xs text-[var(--muted)]">{note}</dd>
                          </div>
                          <dd className="font-mono-num font-semibold text-[var(--ink)]">{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                </div>
              )}

              {deckTab === "risk" && (
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  <div className="rounded-xl border border-[var(--line)] bg-[var(--well)]/75 p-4">
                    <h3 className="font-mono-num text-xs font-semibold uppercase tracking-[0.06em] text-[var(--accent)]">
                      Drawdown Burden &amp; Risk-Adjusted Return
                    </h3>
                    <dl className="mt-3 divide-y divide-[var(--line)] text-sm">
                      {[
                        ["Max Drawdown", fmtPct(snapshot.risk.maxDrawdown), "Worst historical peak-to-trough drop in sample"],
                        ["Gain Needed to Recover", fmtPct(snapshot.risk.requiredRecovery, false), "Convex math: -50% requires +100% to break even"],
                        ["Current Drawdown", fmtPct(snapshot.risk.currentDrawdown), "Current distance below sample high"],
                        ["Annualized Volatility", fmtPct(snapshot.risk.annualizedVolatility, false), `Basis: ${snapshot.conventions.annualizationFactor} periods/yr`],
                        ["EWMA Volatility (λ=0.94)", fmtPct(snapshot.risk.ewmaVolatility, false), "Fast-reacting recent risk measure"],
                        ["Sharpe Ratio (rf = 4.0%)", fmtNum(snapshot.risk.sharpeRatio), "Excess return per unit of total volatility"],
                        ["Sortino Ratio", fmtNum(snapshot.risk.sortinoRatio), "Excess return per unit of downside volatility"],
                      ].map(([k, v, note]) => (
                        <div key={k} className="flex items-baseline justify-between gap-4 py-2">
                          <div>
                            <dt className="font-medium text-[var(--ink)]">{k}</dt>
                            <dd className="text-xs text-[var(--muted)]">{note}</dd>
                          </div>
                          <dd className="font-mono-num font-semibold text-[var(--ink)]">{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>

                  <div className="rounded-xl border border-[var(--line)] bg-[var(--well)]/75 p-4">
                    <h3 className="font-mono-num text-xs font-semibold uppercase tracking-[0.06em] text-[var(--accent-cyan)]">
                      Benchmark Sensitivity &amp; Technicals
                    </h3>
                    <dl className="mt-3 divide-y divide-[var(--line)] text-sm">
                      {[
                        [`Beta vs ${snapshot.risk.benchmarkSymbol}`, fmtNum(snapshot.risk.betaVsBenchmark), snapshot.risk.benchmarkNote || "Aligned timestamp regression slope"],
                        [`Correlation vs ${snapshot.risk.benchmarkSymbol}`, fmtNum(snapshot.risk.correlationVsBenchmark), "How closely this asset moves with its benchmark"],
                        ["Wilder RSI (14)", fmtNum(snapshot.indicators.rsi14.values[lastIdx], 1), "0 to 100 momentum balance"],
                        ["Bollinger %B (20, 2σ)", fmtNum(snapshot.indicators.bollinger20.percentB[lastIdx]), "0 = lower band · 1 = upper band"],
                        [
                          "Bandwidth Percentile",
                          snapshot.indicators.bollinger20.bandwidthPercentile[lastIdx] !== null
                            ? `${Math.round(snapshot.indicators.bollinger20.bandwidthPercentile[lastIdx]!)}th pct`
                            : "--",
                          "How squeezed or wide volatility is vs history (0 to 100)",
                        ],
                        ["MACD Histogram", fmtNum(snapshot.indicators.macd.histogram[lastIdx], 4), "Short-term vs medium-term trend acceleration"],
                        ["ATR (14)", snapshot.indicators.atr14[lastIdx] !== null ? `$${fmtPrice(snapshot.indicators.atr14[lastIdx]!)}` : "--", "Average true daily price swing in dollars"],
                      ].map(([k, v, note]) => (
                        <div key={k} className="flex items-baseline justify-between gap-4 py-2">
                          <div>
                            <dt className="font-medium text-[var(--ink)]">{k}</dt>
                            <dd className="text-xs text-[var(--muted)]">{note}</dd>
                          </div>
                          <dd className="font-mono-num font-semibold text-[var(--ink)]">{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                </div>
              )}

              {deckTab === "scenarios" && (
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                  {/* GBM Cone & Manual IV */}
                  <div className="rounded-xl border border-[var(--line)] bg-[var(--well)]/75 p-4">
                    <h3 className="font-mono-num text-xs font-semibold uppercase tracking-[0.06em] text-[var(--accent)]">
                      GBM Volatility Cone (Zero-Drift)
                    </h3>
                    <p className="mt-1.5 text-xs text-[var(--muted)]">
                      Currently using{" "}
                      <strong className="text-[var(--ink)]">
                        {snapshot.volatilityCone.volSource === "manual-iv"
                          ? "your manual implied volatility"
                          : "20-day realized volatility"}
                      </strong>{" "}
                      ({fmtPct(snapshot.volatilityCone.sigmaAnnual, false)}).
                    </p>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const parsed = Number(manualIvPct);
                        if (Number.isFinite(parsed) && parsed > 0) {
                          fetchSnapshot(symbol, interval, parsed / 100);
                        } else {
                          fetchSnapshot(symbol, interval, null);
                        }
                      }}
                      className="mt-3 flex gap-2"
                    >
                      <label htmlFor="manual-iv" className="sr-only">
                        Optional Implied Volatility Percent
                      </label>
                      <input
                        id="manual-iv"
                        type="number"
                        step="1"
                        min="1"
                        max="300"
                        value={manualIvPct}
                        onChange={(e) => setManualIvPct(e.target.value)}
                        placeholder="Custom IV % (e.g. 55)"
                        className="h-9 flex-1 rounded-full border border-[var(--line)] bg-[var(--surface-solid)] px-3.5 font-mono-num text-xs text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--accent-cyan)] focus:outline-none"
                      />
                      <button type="submit" className="btn-instrument h-9 px-3.5 text-xs">
                        Apply IV
                      </button>
                    </form>

                    <div className="mt-4 space-y-2.5 text-xs">
                      {snapshot.volatilityCone.horizons.map((h) => (
                        <div
                          key={h.days}
                          className="rounded-lg border border-[var(--line)] bg-[var(--surface-solid)] p-2.5"
                        >
                          <div className="flex items-center justify-between font-mono-num">
                            <span className="font-semibold text-[var(--ink)]">{h.days}D Horizon</span>
                            <span className="text-[var(--accent)]">
                              ±{(h.straddleExpectedMovePct * 100).toFixed(1)}% expected
                            </span>
                          </div>
                          <div className="mt-1 flex justify-between font-mono-num text-[11px] text-[var(--muted)]">
                            <span>P05: ${fmtPrice(h.quantiles.p05)}</span>
                            <span>P50: ${fmtPrice(h.quantiles.p50)}</span>
                            <span>P95: ${fmtPrice(h.quantiles.p95)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* ATM Straddle Breakeven Calculator */}
                  <div className="rounded-xl border border-[var(--line)] bg-[var(--well)]/75 p-4">
                    <div className="flex items-center gap-2 text-[var(--accent-cyan)]">
                      <Calculator className="h-4 w-4" aria-hidden="true" />
                      <h3 className="font-mono-num text-xs font-semibold uppercase tracking-[0.06em]">
                        ATM Straddle Breakeven Sandbox
                      </h3>
                    </div>
                    <p className="mt-1.5 text-xs text-[var(--muted)]">
                      See how far price must move by expiration to cover buying both a call and a put (K ± total premium).
                    </p>
                    <div className="mt-3 grid grid-cols-3 gap-2">
                      <label className="text-[11px] text-[var(--muted)]">
                        Strike K
                        <input
                          type="number"
                          step="any"
                          value={straddleStrike}
                          onChange={(e) => setStraddleStrike(e.target.value)}
                          className="mt-1 h-8 w-full rounded-lg border border-[var(--line)] bg-[var(--surface-solid)] px-2 font-mono-num text-xs text-[var(--ink)]"
                        />
                      </label>
                      <label className="text-[11px] text-[var(--muted)]">
                        Call ($)
                        <input
                          type="number"
                          step="any"
                          value={callPrem}
                          onChange={(e) => setCallPrem(e.target.value)}
                          className="mt-1 h-8 w-full rounded-lg border border-[var(--line)] bg-[var(--surface-solid)] px-2 font-mono-num text-xs text-[var(--ink)]"
                        />
                      </label>
                      <label className="text-[11px] text-[var(--muted)]">
                        Put ($)
                        <input
                          type="number"
                          step="any"
                          value={putPrem}
                          onChange={(e) => setPutPrem(e.target.value)}
                          className="mt-1 h-8 w-full rounded-lg border border-[var(--line)] bg-[var(--surface-solid)] px-2 font-mono-num text-xs text-[var(--ink)]"
                        />
                      </label>
                    </div>
                    <dl className="mt-4 divide-y divide-[var(--line)] text-xs">
                      <div className="flex justify-between py-2">
                        <dt className="text-[var(--muted)]">Total Premium</dt>
                        <dd className="font-mono-num font-semibold text-[var(--ink)]">
                          ${fmtPrice(straddleCalc.totalPremium)}
                        </dd>
                      </div>
                      <div className="flex justify-between py-2">
                        <dt className="text-[var(--muted)]">Lower Breakeven</dt>
                        <dd className="font-mono-num font-semibold text-[var(--negative)]">
                          ${fmtPrice(straddleCalc.lowerBreakeven)}
                        </dd>
                      </div>
                      <div className="flex justify-between py-2">
                        <dt className="text-[var(--muted)]">Upper Breakeven</dt>
                        <dd className="font-mono-num font-semibold text-[var(--positive)]">
                          ${fmtPrice(straddleCalc.upperBreakeven)}
                        </dd>
                      </div>
                      <div className="flex justify-between py-2">
                        <dt className="text-[var(--muted)]">Move Required</dt>
                        <dd className="font-mono-num font-semibold text-[var(--accent)]">
                          ±{(straddleCalc.moveRequiredPct * 100).toFixed(2)}%
                        </dd>
                      </div>
                    </dl>
                  </div>

                  {/* Book-Equity Altman Z'' Solvency Check */}
                  <div className="rounded-xl border border-[var(--line)] bg-[var(--well)]/75 p-4">
                    <h3 className="font-mono-num text-xs font-semibold uppercase tracking-[0.06em] text-[var(--accent)]">
                      Book-Equity Z&apos;&apos; Solvency Check
                    </h3>
                    {snapshot.creditHealth.status === "available" ? (
                      <div className="mt-3 space-y-3 text-xs">
                        <div className="flex items-baseline justify-between">
                          <span className="font-mono-num text-2xl font-semibold text-[var(--ink)]">
                            {snapshot.creditHealth.score.toFixed(2)}
                          </span>
                          <span
                            className="rounded-full px-2.5 py-0.5 font-mono-num text-[11px] font-semibold uppercase"
                            style={{
                              backgroundColor:
                                snapshot.creditHealth.zone === "safe"
                                  ? "var(--positive-soft)"
                                  : snapshot.creditHealth.zone === "grey"
                                    ? "var(--caution-soft)"
                                    : "var(--negative-soft)",
                              color:
                                snapshot.creditHealth.zone === "safe"
                                  ? "var(--positive)"
                                  : snapshot.creditHealth.zone === "grey"
                                    ? "var(--caution)"
                                    : "var(--negative)",
                            }}
                          >
                            {snapshot.creditHealth.zone} Zone ({snapshot.creditHealth.indicativeRating})
                          </span>
                        </div>
                        <p className="leading-relaxed text-[var(--muted)]">
                          Altman 1995 book-equity solvency model checks whether a company&apos;s balance sheet has healthy cushion against distress (above 2.60 is Safe Zone).
                        </p>
                        <div className="rounded-lg border border-[var(--line)] bg-[var(--surface-solid)] p-2.5 font-mono-num text-[11px] text-[var(--muted)]">
                          <div>Source: {snapshot.creditHealth.sourceLabel}</div>
                          <div>Filed: {snapshot.creditHealth.filedDate} · Period: {snapshot.creditHealth.periodEnd}</div>
                        </div>
                      </div>
                    ) : snapshot.creditHealth.status === "not_applicable" ? (
                      <div className="mt-3 space-y-2 text-xs text-[var(--muted)]">
                        <div className="inline-block rounded-full border border-[var(--line)] bg-[var(--surface-solid)] px-2.5 py-0.5 font-mono-num text-[11px] text-[var(--ink)]">
                          Not Applicable
                        </div>
                        <p className="leading-relaxed">{snapshot.creditHealth.reason}</p>
                        <p className="leading-relaxed text-[var(--ink)]/80">
                          {snapshot.creditHealth.educationalNote}
                        </p>
                      </div>
                    ) : (
                      <div className="mt-3 space-y-2 text-xs text-[var(--muted)]">
                        <div className="inline-block rounded-full border border-[var(--line)] bg-[var(--surface-solid)] px-2.5 py-0.5 font-mono-num text-[11px] text-[var(--ink)]">
                          Balance Sheet Filing Needed
                        </div>
                        <p className="leading-relaxed">{snapshot.creditHealth.reason}</p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>
          )}
        </div>
      </main>
    </div>
  );
}
