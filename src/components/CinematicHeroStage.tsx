"use client";

import { ArrowDown, Compass, ShieldCheck, Sparkles, TrendingDown, TrendingUp } from "lucide-react";
import { TapeFibresCanvas } from "@/components/TapeFibresCanvas";
import { BlurText } from "@/components/react-bits/BlurText";
import { CountUp } from "@/components/react-bits/CountUp";
import { DecryptedText } from "@/components/react-bits/DecryptedText";
import { ShinyText } from "@/components/react-bits/ShinyText";
import { SpotlightSurface } from "@/components/react-bits/SpotlightSurface";
import { scrollToTarget } from "@/engine";
import type { BeginnerBrief } from "@/quant/beginner";
import { formatPct, formatPrice } from "@/quant/format";
import type { AnalysisSnapshot } from "@/quant/types";

interface CinematicHeroStageProps {
  snapshot: AnalysisSnapshot;
  brief: BeginnerBrief;
  oneBarRet: number;
  onStartTour: () => void;
}

const STORY_BEATS = [
  {
    icon: Compass,
    title: "See the real direction",
    body: "Noise makes beginners chase random green candles. Our trend line cuts through 20 closes so you see immediately whether price is actually trending or just chopping sideways.",
  },
  {
    icon: ShieldCheck,
    title: "Measure risk before upside",
    body: "Before thinking about profit, the 14-day forecast cone shows the normal dollar swing based on real volatility so surprises never catch you off guard.",
  },
  {
    icon: Sparkles,
    title: "Learn what every line means",
    body: "Tap any colored line on the chart to see what it is, what it says right now, and why it matters in plain English, or flip to Quant Details for the raw formulas.",
  },
];

export function CinematicHeroStage({
  snapshot,
  brief,
  oneBarRet,
  onStartTour,
}: CinematicHeroStageProps) {
  const lastClose = snapshot.bars[snapshot.bars.length - 1]?.close ?? 0;

  const moodColor =
    brief.mood === "bullish"
      ? "var(--positive)"
      : brief.mood === "bearish"
        ? "var(--negative)"
        : "var(--accent-cyan)";

  return (
    <section
      aria-label="Tape and Chalk cinematic overview"
      className="relative overflow-hidden border-b border-[var(--line)]"
    >
      {/* Full-bleed Ambrel-inspired Luminous Emerald & Cyan Fibre Stage */}
      <div className="pointer-events-none absolute inset-0">
        <TapeFibresCanvas mode="hero" className="h-full w-full" />
      </div>

      {/* Bottom fade into the obsidian ground so the Live Studio rises seamlessly */}
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-[var(--ground)] via-[var(--ground)]/75 to-transparent"
        aria-hidden="true"
      />

      <div className="relative z-10 mx-auto flex min-h-[calc(100svh-86px)] max-w-[1400px] flex-col justify-between px-4 pt-12 pb-12 sm:px-6 lg:pt-16 lg:pb-16">
        {/* Main Hero Split: Bold Editorial Left + Floating Live Snapshot Glass Card Right */}
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <div className="inline-flex items-center gap-2.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 py-1.5 backdrop-blur-md">
              <span className="telemetry-dot bg-[var(--accent)]" />
              <ShinyText
                text={`LIVE ${snapshot.instrument.symbol} · PLAIN-ENGLISH BEGINNER STUDIO`}
                className="font-mono-num text-[11px] font-medium tracking-[0.08em]"
              />
            </div>

            <BlurText
              as="h1"
              text="Read Any Market Without Guessing."
              className="mt-5 font-display text-[clamp(2.65rem,6.4vw,5.1rem)] font-medium leading-[0.96] tracking-[-0.04em] text-[var(--ink)]"
            />

            <p className="mt-5 max-w-[54ch] text-base leading-relaxed text-[var(--muted)] sm:text-lg">
              Live stock and crypto charts that translate institutional quantitative math into clear, plain-English guides so you always know what you are reading, what it says right now, and why it matters.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              <button
                type="button"
                data-magnetic="0.18"
                onClick={() => {
                  onStartTour();
                  scrollToTarget("#live-studio");
                }}
                className="btn-primary px-6 py-3 text-sm"
              >
                <span>Start 4-Step Chart Tour</span>
                <ArrowDown className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => scrollToTarget("#live-studio")}
                className="btn-instrument px-5 py-3 text-sm"
              >
                <span>Jump to Live Chart</span>
                <ArrowDown className="h-4 w-4 text-[var(--accent-cyan)]" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Floating Glass Live Telemetry Preview Card */}
          <div className="lg:col-span-5">
            <SpotlightSurface className="glass-panel p-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="font-mono-num text-xs text-[var(--muted)]">
                    {snapshot.instrument.symbol} · {snapshot.source.provider}
                  </div>
                  <div className="mt-1 font-display text-2xl font-medium tracking-[-0.02em] text-[var(--ink)]">
                    {snapshot.instrument.name}
                  </div>
                </div>
                <span
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--well)] px-3 py-1 text-xs font-semibold"
                  style={{ color: moodColor }}
                >
                  {brief.mood === "bullish" && <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />}
                  {brief.mood === "bearish" && <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />}
                  <DecryptedText text={brief.mood === "bullish" ? "Upward Trend" : brief.mood === "bearish" ? "Downward Pressure" : "Sideways Range"} />
                </span>
              </div>

              <div className="mt-5 flex items-baseline gap-3">
                <div className="font-mono-num text-4xl font-semibold tracking-[-0.03em] text-[var(--ink)]">
                  $<CountUp value={lastClose} format={formatPrice} />
                </div>
                <span
                  className="font-mono-num text-sm font-medium"
                  style={{ color: oneBarRet >= 0 ? "var(--positive)" : "var(--negative)" }}
                >
                  {oneBarRet >= 0 ? "▲" : "▼"} {formatPct(oneBarRet)}
                </span>
              </div>

              <p className="mt-4 text-sm leading-relaxed text-[var(--muted)]">
                Four live vital signs distilled from closed daily candles, trend smoothness, momentum speed, and 14-day volatility range.
              </p>

              {/* Compact 4-meter live preview bars */}
              <div className="mt-5 grid grid-cols-2 gap-2.5 border-t border-[var(--line)] pt-4">
                {brief.meters.map((m) => (
                  <div key={m.id} className="rounded-xl border border-[var(--line)] bg-[var(--well)]/80 px-3 py-2.5">
                    <div className="flex items-center justify-between gap-1 text-[11px]">
                      <span className="text-[var(--muted)]">{m.label}</span>
                      <span className="font-mono-num font-semibold text-[var(--ink)]">{m.score}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="meter-fill h-full rounded-full"
                        style={{
                          width: `${Math.max(4, m.score)}%`,
                          background:
                            m.tone === "positive"
                              ? "linear-gradient(90deg, #34d399, #38bdf8)"
                              : m.tone === "negative"
                                ? "#fb7185"
                                : m.tone === "caution"
                                  ? "#fbbf24"
                                  : "#38bdf8",
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </SpotlightSurface>
          </div>
        </div>

        {/* Bottom 3-Beat Scroll Bridge */}
        <div className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-3">
          {STORY_BEATS.map((beat) => {
            const Icon = beat.icon;
            return (
              <SpotlightSurface
                key={beat.title}
                className="glass-panel flex flex-col gap-2.5 p-5"
              >
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--accent-soft)] text-[var(--accent)]">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <h2 className="font-display text-base font-medium tracking-[-0.01em] text-[var(--ink)]">
                    {beat.title}
                  </h2>
                </div>
                <p className="text-sm leading-relaxed text-[var(--muted)]">{beat.body}</p>
              </SpotlightSurface>
            );
          })}
        </div>
      </div>
    </section>
  );
}
