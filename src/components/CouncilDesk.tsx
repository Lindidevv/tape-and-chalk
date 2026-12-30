"use client";

import Link from "next/link";
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  GitMerge,
  Mail,
  MessageSquare,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Users,
} from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import { TopNav } from "@/components/TopNav";
import { CountUp } from "@/components/react-bits/CountUp";
import { DecryptedText } from "@/components/react-bits/DecryptedText";
import { SpotlightSurface } from "@/components/react-bits/SpotlightSurface";
import { useHourlyRefresh } from "@/lib/useHourlyRefresh";
import type { CouncilReport } from "@/quant/council";
import { formatNum, formatPct, formatPrice } from "@/quant/format";
import type { MarketScanSummary, PairScanItem } from "@/quant/scanner";
import type { AssetClass, Interval } from "@/quant/types";

interface CouncilDeskProps {
  initialScan: MarketScanSummary;
  initialReport: CouncilReport | null;
  initialSlackMarkdown: string | null;
  initialSlackJson: string | null;
  initialEmailText: string | null;
}

type CategoryFilter = "all" | AssetClass;

function directionTone(dir: "LONG" | "SHORT" | "WAIT") {
  if (dir === "LONG") return { color: "var(--positive)", bg: "var(--positive-soft)" };
  if (dir === "SHORT") return { color: "var(--negative)", bg: "var(--negative-soft)" };
  return { color: "var(--caution)", bg: "var(--caution-soft)" };
}

function gradeBadgeStyle(grade: PairScanItem["grade"]) {
  if (grade === "A") return { color: "var(--positive)", bg: "var(--positive-soft)" };
  if (grade === "B") return { color: "var(--accent-cyan)", bg: "var(--cyan-soft)" };
  if (grade === "C") return { color: "var(--caution)", bg: "var(--caution-soft)" };
  return { color: "var(--muted)", bg: "rgba(148,163,184,0.12)" };
}

export function CouncilDesk({
  initialScan,
  initialReport,
  initialSlackMarkdown,
  initialSlackJson,
  initialEmailText,
}: CouncilDeskProps) {
  const [scan, setScan] = useState<MarketScanSummary>(initialScan);
  const [report, setReport] = useState<CouncilReport | null>(initialReport);
  const [slackMarkdown, setSlackMarkdown] = useState<string | null>(initialSlackMarkdown);
  const [slackJson, setSlackJson] = useState<string | null>(initialSlackJson);
  const [emailText, setEmailText] = useState<string | null>(initialEmailText);
  const [interval, setIntervalState] = useState<Interval>(initialScan.interval);
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [query, setQuery] = useState("");
  const [customTickerInput, setCustomTickerInput] = useState("");
  const [extraTickers, setExtraTickers] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showSlackPreview, setShowSlackPreview] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const refreshLive = useCallback(
    async (nextInterval: Interval = interval, nextExtras: string[] = extraTickers) => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setLoading(true);
      setErrorMsg(null);
      try {
        const qs = new URLSearchParams({
          interval: nextInterval,
          refresh: "1",
        });
        if (nextExtras.length > 0) qs.set("extra", nextExtras.join(","));
        const [scanRes, councilRes] = await Promise.all([
          fetch(`/api/scanner?${qs.toString()}`, {
            signal: ctrl.signal,
          }),
          fetch("/api/council", { signal: ctrl.signal }),
        ]);
        if (!scanRes.ok) throw new Error(`Scanner HTTP ${scanRes.status}`);
        const scanData = (await scanRes.json()) as MarketScanSummary;
        if (ctrl.signal.aborted) return;
        setScan(scanData);
        setIntervalState(scanData.interval);

        if (councilRes.ok) {
          const cData = (await councilRes.json()) as {
            report: CouncilReport | null;
            slackPayload: unknown;
            slackMarkdown: string | null;
            emailText: string | null;
          };
          if (!ctrl.signal.aborted && cData.report) {
            setReport(cData.report);
            setSlackMarkdown(cData.slackMarkdown);
            setSlackJson(cData.slackPayload ? JSON.stringify(cData.slackPayload, null, 2) : null);
            setEmailText(cData.emailText);
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setErrorMsg(err instanceof Error ? err.message : "Could not refresh live pairs.");
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    },
    [interval, extraTickers],
  );

  const hourly = useHourlyRefresh(() => refreshLive(interval), true);

  const handleCopy = useCallback(async (key: string, text: string | null) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2200);
    } catch {
      setErrorMsg("Clipboard access unavailable in this browser context.");
    }
  }, []);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scan.items.filter((item) => {
      if (category !== "all" && item.assetClass !== category) return false;
      if (!q) return true;
      return (
        item.symbol.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.regimeLabel.toLowerCase().includes(q)
      );
    });
  }, [scan.items, category, query]);

  const counts = useMemo(
    () => ({
      all: scan.items.length,
      crypto: scan.items.filter((i) => i.assetClass === "crypto").length,
      equity: scan.items.filter((i) => i.assetClass === "equity").length,
      etf: scan.items.filter((i) => i.assetClass === "etf").length,
    }),
    [scan.items],
  );

  const consensus = report?.consensus ?? null;
  const pick = consensus?.recommendedPair ?? null;
  const pickTone = pick ? directionTone(pick.direction) : directionTone("WAIT");

  return (
    <div className="min-h-screen bg-[var(--ground)] text-[var(--ink)]">
      <TopNav
        symbol={pick?.symbol ?? scan.shortlist[0]?.symbol ?? "BTC-USD"}
        interval={interval}
        source={{
          provider: "Binance Vision + Yahoo Finance",
          mode: scan.provenance.live > 0 ? "live" : scan.provenance.cached > 0 ? "cached" : "fixture",
          fetchedAt: scan.scannedAt,
          stale: false,
        }}
        onSelectInterval={(iv) => {
          setIntervalState(iv);
          hourly.resetTimer();
          void refreshLive(iv);
        }}
      />

      <main id="main-content" className="mx-auto max-w-[1400px] px-4 pb-24 pt-6 sm:px-6 lg:px-8">
        {/* Page Header + Hourly Live Refresh Controls */}
        <section className="mb-7 flex flex-wrap items-end justify-between gap-5">
          <div className="max-w-[70ch]">
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--well)] px-3 py-1 font-mono-num text-[11px] uppercase tracking-[0.08em] text-[var(--accent-cyan)]">
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              <span>3-Model Cross-Family AI Council · Live Hourly Market Desk</span>
            </div>
            <h1 className="mt-3 font-display text-3xl font-semibold tracking-[-0.035em] text-[var(--ink)] sm:text-4xl lg:text-5xl">
              AI Council Consensus &amp; 24-Pair Live Scanner
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-[var(--muted)] sm:text-base">
              Gemini, Claude Opus 5.6, and GPT-6.3 Astra independently evaluate live closed-bar data across{" "}
              <strong className="text-[var(--ink)]">{scan.universeCount} crypto, stock &amp; ETF pairs</strong>, debate
              objections and modifications round-by-round until agreement, and emit calibrated individual + combined
              confidence scores ready for Slack &amp; email delivery.
            </p>
          </div>

          <div className="glass-panel flex flex-wrap items-center gap-2.5 p-3">
            <div className="flex items-center gap-2 px-2">
              <Clock className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
              <div className="text-xs">
                <div className="text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">
                  Next Hourly Refresh
                </div>
                <div className="font-mono-num font-semibold text-[var(--ink)]">
                  {hourly.autoRefresh ? hourly.countdownLabel : "Paused"}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => hourly.setAutoRefresh((v) => !v)}
              data-active={hourly.autoRefresh ? "true" : "false"}
              className="btn-instrument text-xs"
            >
              <span>1h Auto: {hourly.autoRefresh ? "ON" : "OFF"}</span>
            </button>

            <button
              type="button"
              onClick={() => void hourly.triggerNow()}
              disabled={loading}
              className="btn-primary px-4 py-2 text-xs disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
              <span>{loading ? "Scanning 24 Pairs…" : "Refresh All 24 Live"}</span>
            </button>
          </div>
        </section>

        {errorMsg && (
          <div className="mb-6 rounded-2xl border border-[var(--negative)]/40 bg-[var(--negative-soft)] px-4 py-3 text-sm text-[var(--ink)]">
            {errorMsg}
          </div>
        )}

        {/* Section 1: 3-Model AI Council Agreement Verdict */}
        {report && consensus && pick ? (
          <section aria-label="3-Model Council Agreement" className="mb-10 space-y-6">
            <SpotlightSurface className="glass-panel p-6 sm:p-8">
              <div className="grid gap-6 lg:grid-cols-[1.35fr_0.9fr]">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] px-3 py-1 font-mono-num text-xs font-semibold"
                      style={{ color: pickTone.color, backgroundColor: pickTone.bg }}
                    >
                      {pick.direction === "LONG" && <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />}
                      {pick.direction === "SHORT" && <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />}
                      <span>RECOMMENDED: {pick.direction}</span>
                    </span>
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--well)] px-3 py-1 font-mono-num text-xs font-medium"
                      style={{ color: consensus.reached ? "var(--positive)" : "var(--caution)" }}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <DecryptedText
                        text={
                          consensus.reached
                            ? `${consensus.agreeingCount}/${consensus.participatingCount} Unanimous Agreement · Round ${consensus.roundsUsed}`
                            : `Split Vote ${consensus.agreeingCount}/${consensus.participatingCount}`
                        }
                      />
                    </span>
                    <span className="font-mono-num text-xs text-[var(--muted)]">
                      {report.interval} closed bars · {report.dataMode.toUpperCase()}
                    </span>
                  </div>

                  <div className="mt-4 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                    <h2 className="font-display text-3xl font-semibold tracking-[-0.03em] text-[var(--ink)] sm:text-4xl">
                      {pick.symbol}
                    </h2>
                    <span className="text-lg text-[var(--muted)]">
                      {pick.name} · {pick.assetClass.toUpperCase()}
                    </span>
                  </div>

                  <p className="mt-3 max-w-[66ch] text-sm leading-relaxed text-[var(--ink)]/90 sm:text-base">
                    {consensus.technicalAnalysisSummary}
                  </p>

                  {/* Key Levels Grid */}
                  <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-[var(--line)] bg-[var(--well)]/80 p-3">
                      <div className="text-[11px] text-[var(--muted)]">Last Closed Price</div>
                      <div className="mt-1 font-mono-num text-base font-semibold text-[var(--ink)]">
                        ${formatPrice(pick.currentPrice)}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[var(--line)] bg-[var(--well)]/80 p-3">
                      <div className="text-[11px] text-[var(--muted)]">Entry Zone</div>
                      <div className="mt-1 font-mono-num text-sm font-semibold text-[var(--accent-cyan)]">
                        {pick.entryZone}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[var(--line)] bg-[var(--well)]/80 p-3">
                      <div className="text-[11px] text-[var(--muted)]">Invalidation / Stop</div>
                      <div className="mt-1 font-mono-num text-sm font-semibold text-[var(--negative)]">
                        {pick.invalidationLevel}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[var(--line)] bg-[var(--well)]/80 p-3">
                      <div className="text-[11px] text-[var(--muted)]">Target Reference</div>
                      <div className="mt-1 font-mono-num text-sm font-semibold text-[var(--positive)]">
                        {pick.targetZone}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[var(--line)] bg-[var(--well)]/80 p-3">
                      <div className="text-[11px] text-[var(--muted)]">Est. Risk : Reward</div>
                      <div className="mt-1 font-mono-num text-sm font-semibold text-[var(--ink)]">
                        {pick.riskRewardEstimate}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[var(--line)] bg-[var(--well)]/80 p-3">
                      <div className="text-[11px] text-[var(--muted)]">Normal 14d Swing</div>
                      <div className="mt-1 font-mono-num text-sm font-semibold text-[var(--caution)]">
                        ±{(pick.expected14dMovePct * 100).toFixed(1)}%
                      </div>
                    </div>
                  </div>
                </div>

                {/* Combined 3-Model Confidence Score Gauge + Export Actions */}
                <div className="flex flex-col justify-between rounded-2xl border border-[var(--line-strong)] bg-[var(--well)]/90 p-5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium uppercase tracking-[0.09em] text-[var(--accent-cyan)]">
                        Combined 3-Model Confidence
                      </span>
                      <span className="font-mono-num text-[11px] text-[var(--muted)]">
                        Ceiling 95%
                      </span>
                    </div>

                    <div className="mt-3 flex items-baseline gap-2">
                      <span className="font-display text-5xl font-semibold tracking-[-0.04em] text-[var(--positive)] sm:text-6xl">
                        <CountUp
                          value={consensus.combinedConfidence}
                          format={(n) => `${Math.round(n)}%`}
                        />
                      </span>
                      <span className="font-mono-num text-xs text-[var(--muted)]">
                        mean {consensus.confidenceBreakdown.meanModelConfidence}% · spread{" "}
                        {consensus.confidenceBreakdown.spread} pts
                      </span>
                    </div>

                    <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[var(--accent)] to-[var(--accent-cyan)]"
                        style={{ width: `${Math.max(4, Math.min(100, consensus.combinedConfidence))}%` }}
                      />
                    </div>

                    <p className="mt-3 font-mono-num text-[11px] leading-relaxed text-[var(--muted)]">
                      {consensus.confidenceBreakdown.formulaExplanation}
                    </p>

                    <div className="mt-4 space-y-2 border-t border-[var(--line)] pt-3.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--muted)]">Position Sizing</span>
                        <span className="text-right text-[var(--ink)]">{pick.timeHorizon}</span>
                      </div>
                      <p className="text-[12px] leading-relaxed text-[var(--muted)]">
                        {pick.positionSizeGuidance}
                      </p>
                    </div>
                  </div>

                  <div className="mt-5 flex flex-wrap gap-2">
                    <Link
                      href={`/?symbol=${encodeURIComponent(pick.symbol)}&interval=${encodeURIComponent(report.interval)}`}
                      prefetch={false}
                      className="btn-primary flex-1 justify-center px-3.5 py-2 text-xs"
                    >
                      <span>Inspect {pick.symbol} Chart</span>
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>

                    <a
                      href="/api/council/pdf"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-instrument text-xs"
                    >
                      <FileText className="h-3.5 w-3.5 text-[var(--positive)]" aria-hidden="true" />
                      <span>Day-Trade PDF</span>
                    </a>

                    <button
                      type="button"
                      onClick={() => void handleCopy("slack-md", slackMarkdown)}
                      className="btn-instrument text-xs"
                    >
                      {copiedKey === "slack-md" ? (
                        <Check className="h-3.5 w-3.5 text-[var(--positive)]" aria-hidden="true" />
                      ) : (
                        <MessageSquare className="h-3.5 w-3.5 text-[var(--accent-cyan)]" aria-hidden="true" />
                      )}
                      <span>{copiedKey === "slack-md" ? "Copied Slack MD" : "Copy Slack MD"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleCopy("slack-json", slackJson)}
                      className="btn-instrument text-xs"
                    >
                      {copiedKey === "slack-json" ? (
                        <Check className="h-3.5 w-3.5 text-[var(--positive)]" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{copiedKey === "slack-json" ? "Copied Block Kit" : "Block Kit JSON"}</span>
                    </button>

                    {emailText && (
                      <button
                        type="button"
                        onClick={() => void handleCopy("email", emailText)}
                        className="btn-instrument text-xs"
                      >
                        {copiedKey === "email" ? (
                          <Check className="h-3.5 w-3.5 text-[var(--positive)]" aria-hidden="true" />
                        ) : (
                          <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>{copiedKey === "email" ? "Copied Email" : "Copy Email"}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </SpotlightSurface>

            {/* Individual Model Confidence Scorecards (All 3 Models) */}
            <div>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-xl font-semibold tracking-[-0.02em] text-[var(--ink)]">
                  Every Model&apos;s Overall Confidence &amp; Analysis
                </h2>
                <span className="font-mono-num text-xs text-[var(--muted)]">
                  Run ID: {report.runId} · {new Date(report.generatedAt).toUTCString()}
                </span>
              </div>

              <div className="grid gap-4 lg:grid-cols-3">
                {report.seats.map((seat) => {
                  const sTone = directionTone(seat.finalPick.direction);
                  const shifted =
                    seat.initialPick.symbol !== seat.finalPick.symbol ||
                    seat.initialPick.direction !== seat.finalPick.direction;
                  return (
                    <article
                      key={seat.seatId}
                      className="glass-panel flex flex-col justify-between p-5"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="font-display text-lg font-semibold text-[var(--ink)]">
                              {seat.family}
                            </div>
                            <div className="font-mono-num text-[11px] text-[var(--accent-cyan)]">
                              {seat.modelReported}
                            </div>
                            <div className="mt-0.5 text-xs text-[var(--muted)]">{seat.role}</div>
                          </div>

                          <div className="text-right">
                            <div className="font-mono-num text-2xl font-semibold text-[var(--ink)]">
                              {seat.confidence}%
                            </div>
                            <span
                              className="mt-1 inline-block rounded-full px-2 py-0.5 font-mono-num text-[10px] font-semibold"
                              style={{ color: sTone.color, backgroundColor: sTone.bg }}
                            >
                              {seat.finalPick.symbol} {seat.finalPick.direction}
                            </span>
                          </div>
                        </div>

                        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#34d399] to-[#38bdf8]"
                            style={{ width: `${Math.max(4, Math.min(100, seat.confidence))}%` }}
                          />
                        </div>

                        {shifted && (
                          <div className="mt-3 rounded-lg border border-[var(--accent-cyan)]/25 bg-[var(--cyan-soft)] px-2.5 py-1.5 font-mono-num text-[11px] text-[var(--ink)]">
                            Debate shift: R1 {seat.initialPick.symbol} {seat.initialPick.direction} (
                            {seat.initialPick.confidence}%) → Final {seat.finalPick.symbol}{" "}
                            {seat.finalPick.direction} ({seat.confidence}%)
                          </div>
                        )}

                        <div className="mt-4 space-y-2.5 text-xs leading-relaxed">
                          <div>
                            <div className="font-semibold text-[var(--ink)]">Technical Analysis</div>
                            <p className="mt-0.5 text-[var(--muted)]">{seat.technicalAnalysis}</p>
                          </div>
                          <div>
                            <div className="font-semibold text-[var(--ink)]">
                              Other Analysis (Risk &amp; Structure)
                            </div>
                            <p className="mt-0.5 text-[var(--muted)]">{seat.otherAnalysis}</p>
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 border-t border-[var(--line)] pt-3 text-[11px]">
                        <div className="flex items-center justify-between text-[var(--muted)]">
                          <span>Status: {seat.status.toUpperCase()}</span>
                          <span
                            className="font-mono-num font-semibold"
                            style={{ color: seat.signedOff ? "var(--positive)" : "var(--caution)" }}
                          >
                            {seat.signedOff ? "SIGNED OFF" : "DISSENTING"}
                          </span>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>

            {/* All Other Analysis + Round-by-Round Modifications Ledger */}
            <div className="grid gap-5 lg:grid-cols-[1fr_1.15fr]">
              <section className="glass-panel p-5 sm:p-6">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-[var(--accent)]">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>All Other Analysis &amp; Risk Guardrails</span>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-[var(--ink)]/90">
                  {consensus.otherAnalysisSummary}
                </p>

                <div className="mt-4 rounded-xl border border-[var(--caution)]/30 bg-[var(--caution-soft)] p-3.5 text-xs leading-relaxed text-[var(--ink)]">
                  <div className="flex items-center gap-1.5 font-semibold text-[var(--caution)]">
                    <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                    <span>Strongest Dissent / Risk Watch</span>
                  </div>
                  <p className="mt-1.5 text-[var(--ink)]/90">{consensus.strongestDissent}</p>
                </div>

                {/* Delivery Channels & Slack Preview */}
                <div className="mt-5 space-y-2.5 border-t border-[var(--line)] pt-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--ink)]">
                      Slack &amp; Email Dispatch Status
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowSlackPreview((v) => !v)}
                      className="font-mono-num text-[11px] text-[var(--accent-cyan)] underline-offset-4 hover:underline"
                    >
                      {showSlackPreview ? "Hide Slack Format Preview" : "Preview Slack Format"}
                    </button>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="rounded-xl border border-[var(--line)] bg-[var(--well)] px-3 py-2.5">
                      <div className="text-[11px] text-[var(--muted)]">Primary: Slack Channel</div>
                      <div className="mt-0.5 font-mono-num font-semibold uppercase text-[var(--ink)]">
                        {report.delivery.slack.status}
                      </div>
                      {report.delivery.slack.error && (
                        <p className="mt-1 text-[11px] text-[var(--muted)]">
                          {report.delivery.slack.error}
                        </p>
                      )}
                    </div>
                    <div className="rounded-xl border border-[var(--line)] bg-[var(--well)] px-3 py-2.5">
                      <div className="text-[11px] text-[var(--muted)]">
                        Secondary Email Digest (Optional)
                      </div>
                      <div className="mt-0.5 font-mono-num font-semibold uppercase text-[var(--ink)]">
                        {report.delivery.email.status}
                      </div>
                    </div>
                  </div>

                  {showSlackPreview && slackMarkdown && (
                    <pre className="mt-3 max-h-72 overflow-auto rounded-xl border border-[var(--line)] bg-[var(--well)] p-3.5 font-mono-num text-[11px] leading-relaxed text-[var(--ink)]/90 whitespace-pre-wrap">
                      {slackMarkdown}
                    </pre>
                  )}
                </div>

                <p className="mt-4 text-[11px] leading-relaxed text-[var(--muted)]">
                  {consensus.disclaimer}
                </p>
              </section>

              {/* Debate Transcript & All Modifications */}
              <section className="glass-panel p-5 sm:p-6">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-[var(--accent-cyan)]">
                    <GitMerge className="h-4 w-4" aria-hidden="true" />
                    <span>Debate Rounds &amp; All Modifications ({consensus.modificationsApplied.length})</span>
                  </div>
                  <span className="font-mono-num text-[11px] text-[var(--muted)]">
                    {report.rounds.length} rounds completed
                  </span>
                </div>

                <div className="mt-4 space-y-4">
                  {report.rounds.map((round) => (
                    <div
                      key={round.roundNumber}
                      className="rounded-xl border border-[var(--line)] bg-[var(--well)]/80 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-display text-sm font-semibold text-[var(--ink)]">
                          {round.title}
                        </h3>
                        <span className="font-mono-num text-[11px] text-[var(--muted)]">
                          Round {round.roundNumber}
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
                        {round.summary}
                      </p>

                      <div className="mt-3 grid gap-2 sm:grid-cols-3">
                        {round.positions.map((pos) => (
                          <div
                            key={`${round.roundNumber}-${pos.seatId}`}
                            className="rounded-lg border border-[var(--line)] bg-[var(--surface-solid)]/80 px-2.5 py-2 text-[11px]"
                          >
                            <div className="flex items-center justify-between font-mono-num font-semibold text-[var(--ink)]">
                              <span className="uppercase">{pos.seatId}</span>
                              <span className="text-[var(--accent)]">{pos.confidence}%</span>
                            </div>
                            <div className="mt-0.5 font-mono-num text-[var(--accent-cyan)]">
                              {pos.symbol} · {pos.direction}
                            </div>
                            <p className="mt-1 line-clamp-2 text-[10px] text-[var(--muted)]">
                              {pos.note}
                            </p>
                          </div>
                        ))}
                      </div>

                      {round.modifications.length > 0 && (
                        <div className="mt-3 space-y-2 border-t border-[var(--line)] pt-3">
                          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink)]">
                            Modifications Made
                          </div>
                          {round.modifications.map((mod) => (
                            <div
                              key={mod.id}
                              className="rounded-lg border border-[var(--line)] bg-[var(--surface-solid)] px-3 py-2 text-xs"
                            >
                              <div className="flex flex-wrap items-center gap-2 font-mono-num text-[10px] uppercase">
                                <span className="rounded bg-[var(--positive-soft)] px-1.5 py-0.5 font-semibold text-[var(--positive)]">
                                  {mod.status}
                                </span>
                                <span className="rounded bg-[var(--cyan-soft)] px-1.5 py-0.5 text-[var(--accent-cyan)]">
                                  {mod.category}
                                </span>
                                <span className="text-[var(--muted)]">by {mod.proposedBy}</span>
                              </div>
                              <p className="mt-1 text-[var(--ink)]">{mod.description}</p>
                              <p className="mt-0.5 text-[11px] text-[var(--muted)]">{mod.rationale}</p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </section>
        ) : (
          <section className="glass-panel mb-10 p-6 text-sm text-[var(--muted)]">
            No 3-model council debate report saved yet. Run{" "}
            <code className="font-mono-num text-[var(--accent)]">npm run council</code> to launch a
            live Gemini + Claude + Codex debate across all 24 pairs.
          </section>
        )}

        {/* Section 2: Live 24-Pair Multi-Asset Scanner */}
        <section aria-label="Live 24-Pair Market Scanner" className="glass-panel p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-semibold tracking-[-0.025em] text-[var(--ink)]">
                Live Multi-Asset Scanner ({scan.universeCount} Pairs)
              </h2>
              <p className="mt-1 text-xs text-[var(--muted)]">
                Live {scan.provenance.live} · Cached {scan.provenance.cached} · Fixture{" "}
                {scan.provenance.fixture} · Breadth: {scan.breadth.bullish} bullish /{" "}
                {scan.breadth.bearish} bearish / {scan.breadth.neutral} sideways · Interval{" "}
                <span className="font-mono-num uppercase text-[var(--ink)]">{scan.interval}</span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Timeframe Switcher */}
              <div
                className="flex items-center rounded-full border border-[var(--line)] bg-[var(--well)] p-0.5"
                role="group"
                aria-label="Scanner timeframe"
              >
                {(["15m", "1h", "1d", "1w"] as Interval[]).map((iv) => (
                  <button
                    key={iv}
                    type="button"
                    onClick={() => {
                      setIntervalState(iv);
                      hourly.resetTimer();
                      void refreshLive(iv);
                    }}
                    data-active={interval === iv ? "true" : "false"}
                    className="min-h-[30px] rounded-full px-2.5 font-mono-num text-xs uppercase text-[var(--muted)] transition-colors hover:text-[var(--ink)] data-[active=true]:bg-[var(--accent)] data-[active=true]:font-semibold data-[active=true]:text-[var(--accent-ink)]"
                  >
                    {iv}
                  </button>
                ))}
              </div>

              {/* Category Filter */}
              <div
                className="flex items-center rounded-full border border-[var(--line)] bg-[var(--well)] p-0.5"
                role="group"
                aria-label="Asset class filter"
              >
                {(
                  [
                    ["all", `All (${counts.all})`],
                    ["crypto", `Crypto (${counts.crypto})`],
                    ["equity", `Stocks (${counts.equity})`],
                    ["etf", `ETFs (${counts.etf})`],
                  ] as Array<[CategoryFilter, string]>
                ).map(([cat, label]) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    data-active={category === cat ? "true" : "false"}
                    className="min-h-[30px] rounded-full px-2.5 text-xs text-[var(--muted)] transition-colors hover:text-[var(--ink)] data-[active=true]:bg-[var(--surface-raised)] data-[active=true]:font-semibold data-[active=true]:text-[var(--ink)]"
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Search */}
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter pair or regime"
                  aria-label="Filter trading pairs"
                  className="h-9 w-44 rounded-full border border-[var(--line)] bg-[var(--well)] pl-8 pr-3 text-xs text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--accent-cyan)] focus:outline-none"
                />
              </div>

              {/* Add Any Custom Ticker to Live Scan */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const cleaned = customTickerInput.trim().toUpperCase();
                  if (!cleaned || !/^[A-Z0-9.-]{1,16}$/.test(cleaned)) return;
                  const next = Array.from(new Set([...extraTickers, cleaned])).slice(0, 8);
                  setExtraTickers(next);
                  setCustomTickerInput("");
                  hourly.resetTimer();
                  void refreshLive(interval, next);
                }}
                className="flex items-center"
              >
                <label htmlFor="scanner-custom-ticker" className="sr-only">
                  Add custom ticker to live scan
                </label>
                <input
                  id="scanner-custom-ticker"
                  type="text"
                  value={customTickerInput}
                  onChange={(e) => setCustomTickerInput(e.target.value)}
                  placeholder="+ Add ticker (ARB-USD)"
                  className="h-9 w-40 rounded-l-full border border-[var(--line)] bg-[var(--well)] px-3 font-mono-num text-xs text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--accent-cyan)] focus:outline-none"
                />
                <button
                  type="submit"
                  className="btn-instrument h-9 rounded-l-none rounded-r-full border-l-0 px-3 text-xs"
                >
                  Scan
                </button>
              </form>
            </div>
          </div>

          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--line)] text-[11px] uppercase tracking-[0.06em] text-[var(--muted)]">
                  <th className="py-2.5 pr-3">Pair</th>
                  <th className="py-2.5 px-2">Score / Grade</th>
                  <th className="py-2.5 px-2">Bias</th>
                  <th className="py-2.5 px-2">Last Close</th>
                  <th className="py-2.5 px-2">20-Bar</th>
                  <th className="py-2.5 px-2">Trend R²</th>
                  <th className="py-2.5 px-2">RSI(14)</th>
                  <th className="py-2.5 px-2">14d Swing</th>
                  <th className="py-2.5 px-2">Regime</th>
                  <th className="py-2.5 pl-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {filteredItems.map((item) => {
                  const bTone = directionTone(item.bias);
                  const gTone = gradeBadgeStyle(item.grade);
                  const isRecommended = pick?.symbol === item.symbol;
                  return (
                    <tr
                      key={item.symbol}
                      className={`transition-colors hover:bg-white/[0.03] ${
                        isRecommended ? "bg-[var(--positive-soft)]/30" : ""
                      }`}
                    >
                      <td className="py-3 pr-3">
                        <div className="flex items-center gap-2">
                          <span className="font-mono-num font-semibold text-[var(--ink)]">
                            {item.symbol}
                          </span>
                          {isRecommended && (
                            <span className="rounded-full bg-[var(--positive-soft)] px-2 py-0.5 font-mono-num text-[10px] font-semibold text-[var(--positive)]">
                              COUNCIL PICK
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[var(--muted)]">
                          {item.name} · {item.assetClass.toUpperCase()} · {item.mode.toUpperCase()}
                        </div>
                      </td>
                      <td className="py-3 px-2 font-mono-num">
                        <span className="font-semibold text-[var(--ink)]">
                          {item.opportunityScore}
                        </span>
                        <span
                          className="ml-2 inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold"
                          style={{ color: gTone.color, backgroundColor: gTone.bg }}
                        >
                          {item.grade}
                        </span>
                      </td>
                      <td className="py-3 px-2">
                        <span
                          className="inline-block rounded-full px-2 py-0.5 font-mono-num text-[10px] font-semibold"
                          style={{ color: bTone.color, backgroundColor: bTone.bg }}
                        >
                          {item.bias}
                        </span>
                      </td>
                      <td className="py-3 px-2 font-mono-num text-[var(--ink)]">
                        ${formatPrice(item.lastClose)}
                      </td>
                      <td
                        className="py-3 px-2 font-mono-num"
                        style={{
                          color:
                            (item.roc20 ?? 0) >= 0 ? "var(--positive)" : "var(--negative)",
                        }}
                      >
                        {formatPct(item.roc20)}
                      </td>
                      <td className="py-3 px-2 font-mono-num text-[var(--ink)]">
                        {formatNum(item.rsqr20, 2)}
                      </td>
                      <td className="py-3 px-2 font-mono-num text-[var(--ink)]">
                        {formatNum(item.rsi14, 1)}
                      </td>
                      <td className="py-3 px-2 font-mono-num text-[var(--muted)]">
                        ±{(item.expected14dMovePct * 100).toFixed(1)}%
                      </td>
                      <td className="py-3 px-2 text-[var(--muted)]">{item.regimeLabel}</td>
                      <td className="py-3 pl-2 text-right">
                        <Link
                          href={`/?symbol=${encodeURIComponent(item.symbol)}`}
                          prefetch={false}
                          className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--well)] px-3 py-1.5 font-mono-num text-[11px] text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                        >
                          <span>Chart</span>
                          <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
