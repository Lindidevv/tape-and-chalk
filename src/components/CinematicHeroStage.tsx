"use client";

import { ArrowDown, TrendingDown, TrendingUp } from "lucide-react";
import { TapeFibresCanvas } from "@/components/TapeFibresCanvas";
import { BlurText } from "@/components/react-bits/BlurText";
import { CountUp } from "@/components/react-bits/CountUp";
import { DecryptedText } from "@/components/react-bits/DecryptedText";
import { ShinyText } from "@/components/react-bits/ShinyText";
import { SpotlightSurface } from "@/components/react-bits/SpotlightSurface";
import { scrollToTarget } from "@/engine";
import { getMeterVisuals, getMoodColor } from "@/lib/tone";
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
    index: "01",
    tag: "Direction",
    title: "Separate real trend from daily noise",
    body: "A 20-bar regression spine cuts through jagged candles so you see immediately whether price is actually trending or rotating sideways.",
  },
  {
    index: "02",
    tag: "Risk Range",
    title: "Measure 14-day swing risk before upside",
    body: "The zero-drift realized-volatility cone maps a realistic 14-day dollar dispersion band so surprises never catch a beginner off guard.",
  },
  {
    index: "03",
    tag: "Clarity",
    title: "Tap any chart layer for plain English",
    body: "Every candle, average, band, and speedometer explains what it says right now and why it matters, with raw Quant Details one click away.",
  },
];

export function CinematicHeroStage({
  snapshot,
  brief,
  oneBarRet,
  onStartTour,
}: CinematicHeroStageProps) {
  const lastClose = snapshot.bars[snapshot.bars.length - 1]?.close ?? 0;
  const moodColor = getMoodColor(brief.mood);
  const provenanceWord = snapshot.source.mode.toUpperCase();

  return (
    <section
      aria-label="Tape and Chalk cinematic overview"
      className="relative overflow-hidden border-b border-[var(--line)]"
    >
      {/* Full-bleed Ambrel-inspired Luminous Emerald & Cyan Fibre Stage (3 scroll beats) */}
      <div className="pointer-events-none absolute inset-0">
        <TapeFibresCanvas mode="hero" className="h-full w-full" />
      </div>

      {/* Bottom fade into the obsidian ground */}
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-[var(--ground)] via-[var(--ground)]/80 to-transparent"
        aria-hidden="true"
      />

      <div className="relative z-10 mx-auto flex min-h-[calc(100svh-86px)] max-w-[1400px] flex-col justify-between px-4 pt-10 pb-12 sm:px-6 lg:pt-14 lg:pb-14">
        {/* Main Hero Split: Bold Display Left + High-Contrast Obsidian-Glass Live Card Right */}
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <div className="inline-flex items-center gap-2.5 rounded-full border border-[var(--line)] bg-[#080c14]/92 px-3.5 py-1.5 backdrop-blur-md">
              <span className="telemetry-dot bg-[var(--accent)]" />
              <ShinyText
                text={`${provenanceWord} ${snapshot.instrument.symbol} · PLAIN-ENGLISH BEGINNER STUDIO`}
                className="text-[11px] font-medium tracking-[0.08em]"
              />
            </div>

            <BlurText
              text="Read Any Market Without Guessing."
              className="mt-5 font-display text-[clamp(2.55rem,6.2vw,5.1rem)] font-medium leading-[0.96] tracking-[-0.04em] text-[var(--ink)]"
            />

            <p className="mt-5 max-w-[54ch] text-base leading-relaxed text-[var(--muted)] sm:text-lg">
              Live stock and crypto charts that translate institutional quantitative math into clear, plain-English guides so you always know what you are reading, what it says right now, and why it matters.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              <button
                type="button"
                data-magnetic="0.18"
                onClick={onStartTour}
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

          {/* High-contrast dark-glass live snapshot card (opaque backdrop so fibres frame around it) */}
          <div className="lg:col-span-5">
            <SpotlightSurface className="rounded-2xl border border-[var(--line-strong)] bg-[#090d16]/96 p-6 shadow-[0_24px_64px_rgba(0,0,0,0.68)] backdrop-blur-xl">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-mono-num text-xs text-[var(--muted)]">
                    {snapshot.instrument.symbol} · {snapshot.source.provider}
                  </div>
                  <div className="mt-1 font-display text-2xl font-medium tracking-[-0.02em] text-[var(--ink)]">
                    {snapshot.instrument.name}
                  </div>
                </div>
                <span
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--line)] bg-[var(--well)] px-3 py-1 text-xs font-semibold"
                  style={{ color: moodColor }}
                >
                  {brief.mood === "bullish" && <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />}
                  {brief.mood === "bearish" && <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />}
                  <DecryptedText
                    text={
                      brief.mood === "bullish"
                        ? "Upward Trend"
                        : brief.mood === "bearish"
                          ? "Downward Pressure"
                          : "Sideways Range"
                    }
                  />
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
                Four live vital signs distilled from closed daily candles, trend smoothness, momentum speed, and 14-day realized-volatility dispersion.
              </p>

              {/* Compact 4-meter live preview bars */}
              <div className="mt-5 grid grid-cols-2 gap-2.5 border-t border-[var(--line)] pt-4">
                {brief.meters.map((m) => {
                  const { barBg } = getMeterVisuals(m.tone);
                  return (
                    <div
                      key={m.id}
                      className="rounded-xl border border-[var(--line)] bg-[var(--well)] px-3 py-2.5"
                    >
                      <div className="flex items-center justify-between gap-1 text-[11px]">
                        <span className="truncate text-[var(--muted)]">{m.label}</span>
                        <span className="font-mono-num font-semibold text-[var(--ink)]">{m.score}</span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="meter-fill h-full rounded-full"
                          style={{ width: `${Math.max(4, m.score)}%`, background: barBg }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </SpotlightSurface>
          </div>
        </div>

        {/* Asymmetric Editorial Index Strip (replaces generic 3-icon SaaS card grid) */}
        <div className="mt-12 grid grid-cols-1 divide-y divide-[var(--line)] rounded-2xl border border-[var(--line)] bg-[#070b12]/90 backdrop-blur-md md:grid-cols-12 md:divide-x md:divide-y-0">
          {STORY_BEATS.map((beat, idx) => (
            <div
              key={beat.index}
              data-reveal="up"
              data-delay={String(idx * 0.08)}
              className={`p-5 ${idx === 0 ? "md:col-span-5" : idx === 1 ? "md:col-span-4" : "md:col-span-3"}`}
            >
              <div className="flex items-center gap-2.5 font-mono-num text-[11px] tracking-[0.08em] text-[var(--accent)]">
                <span>{beat.index}</span>
                <span className="h-[1px] w-5 bg-[var(--line-strong)]" aria-hidden="true" />
                <span className="uppercase text-[var(--muted)]">{beat.tag}</span>
              </div>
              <h2 className="mt-2 font-display text-base font-medium tracking-[-0.015em] text-[var(--ink)]">
                {beat.title}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--muted)]">{beat.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
