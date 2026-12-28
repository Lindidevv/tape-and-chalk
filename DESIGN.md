# DESIGN.md — Tape & Chalk 2.0 (Luminous Emerald & Ice-Cyan Kinetic Studio)

> Replacement visual world per `/impeccable` ("Redesign replaces; never split the difference into polish on the discarded look"), `/awwwards`, `/cinematic-scroll-websites`, `/motionsites-web-builder`, and `/react-bits`.

## Concept Card
- **Idea:** Markets feel like static noise until light splits them into trend, momentum, and risk — a living obsidian-glass trading studio that translates institutional math into crystal-clear visual intuition.
- **Metaphor:** Optical prism & glass instrument bay (inspired by Linear, Stripe, Framer, and Ambrel's luminous light-fibre choreography).
- **Signature:** A full-bleed emerald-and-cyan scroll-choreographed light-fibre stage on `/` that sweeps through three dramatic visual beats (Raw Noise → Signal Separation → Risk Horizon) and unfolds into a floating 3D-tilted dark-glass live chart studio, paired with interactive on-chart plain-English explainer pills and a 4-Step Guided Chart Tour.
- **Emotion:** Modern, alive, crystal-clear, welcoming to a beginner, unmistakably high-craft within the first 2 seconds.
- **Motion verb:** *Glide and illuminate* (`cubic-bezier(0.16, 1, 0.3, 1)` / GSAP `expo.out`).
- **Screenshot:** Full-bleed dark-glass opening with luminous emerald/cyan light strands sweeping behind crisp Space Grotesk display typography, scrolling seamlessly into the glowing candlestick & volatility-cone chart framed by plain-English visual gauges.

## Art Direction & Tokens
- **Palette (Deep Obsidian Glass + Luminous Emerald & Ice-Cyan):**
  - `--ground`: `#05070b` (pitch-deep obsidian stage)
  - `--surface`: `rgba(13, 18, 28, 0.78)` (translucent dark-glass cards, `backdrop-filter: blur(18px)`)
  - `--surface-solid`: `#0d121c` (high-legibility opaque fallback)
  - `--surface-raised`: `rgba(21, 30, 46, 0.88)` (elevated glass hover/active layer)
  - `--well`: `#030508` (recessed chart & code canvas)
  - `--ink`: `#f3f7fb` (crisp high-contrast primary ink)
  - `--muted`: `#94a3b8` (cool slate secondary ink, >= 4.8:1 AA on `#0d121c`)
  - `--line`: `rgba(226, 240, 255, 0.10)` (razor-thin glass hairline)
  - `--line-strong`: `rgba(226, 240, 255, 0.22)` (active glass edge)
  - `--accent`: `#34d399` (luminous emerald primary signal)
  - `--accent-cyan`: `#38bdf8` (ice-cyan secondary kinetic light / trend & focus beam)
  - `--accent-ink`: `#031510` (dark ink on solid emerald primary pills)
  - `--positive`: `#34d399` (bullish / healthy emerald)
  - `--negative`: `#fb7185` (bearish / alert rose-coral)
  - `--caution`: `#fbbf24` (neutral / volatility caution amber)
  - `--curtain`: `#030508` (page transition obsidian iris)
- **Typography:**
  - Display: `Space Grotesk` (400, 500, 600; fluid `clamp(2.5rem, 6vw, 5.25rem)` hero, tracking `-0.04em`, line-height `0.98`)
  - Body & UI: `Plus Jakarta Sans` (400, 500, 600; 16px base, `1.55` leading, `65ch` measure)
  - Numeric / Telemetry: `JetBrains Mono` (`tabular-nums` strictly on prices, percentages, formulas, and dates)
- **Shape & Material:**
  - Floating glass panels: `16px` radius (`rounded-2xl`) with hairline `1px` specular top-edge border and subtle ambient shadow (`0 18px 50px rgba(0, 0, 0, 0.45)`).
  - Primary interactive actions & mode switches: `9999px` full pill radius (`rounded-full`).
  - Inner data wells & chart frames: `12px` radius (`rounded-xl`).
- **Motion Language:**
  - Single clock: GSAP ticker drives Lenis smooth scroll, ScrollTrigger reveals, Ambrel luminous light-fibre canvas, and React Bits `CountUp` / `DecryptedText`.
  - Page transition: Luminous emerald-cyan optical beam + obsidian curtain wipe (`0.45s` leave / `0.52s` enter; `0.14s` fade under `prefers-reduced-motion`).
  - Primary hover states: Pill buttons lift (`translateY(-2px)`), illuminate border/glow, and slide arrows (`translateX(3px)`). Cards respond via React Bits `SpotlightCard` radial emerald/cyan cursor glow.
  - Reduced motion: Zero smooth scroll, static poster frame on fibre canvases, immediate visibility for all `BlurText` / `data-reveal` elements.
