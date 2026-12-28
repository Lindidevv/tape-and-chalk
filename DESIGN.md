# TAPE & CHALK — Design System (`DESIGN.md`)

## Concept Card

```text
Idea:        The market is the ticker tape; understanding is the chalkboard proof.
             Every technical claim links directly to the candles and formulas behind it,
             and in Socratic mode the numbers mask into chalk blanks until you prove your reasoning.
Metaphor:    Institutional quantitative research desk paired with a Jane Street Socratic blackboard.
Signature:   Claim-to-Evidence Highlighting (hovering/focusing any analytical sentence illuminates
             the exact candle range, regression window, and formula on the live chart) + Masked Socratic Replay.
Emotion:     Intellectual seriousness, precision, and calm focus — zero crypto-casino noise.
Motion verb: "Tick and settle" — instrument-grade deceleration (cubic-bezier(0.16, 1, 0.3, 1)),
             hairline rules drawing into place, zero bouncy gimmicks.
Screenshot:  The Operate Workbench: dominant obsidian-slate candlestick chart with copper regression
             channel & volatility cone on the left, structured Market Reading with active Claim-to-Evidence
             band highlighting on the right.
```

### Genericness Test & Rejections
- Rejected: purple-blue AI gradients, acid-green-on-black crypto-bro neon, glassmorphic floating blobs, uniform 3-card SaaS icon grids, decorative eyebrows above every heading, Inter/Fraunces/Instrument Serif reflex pairing, scroll-jacking on the trading workbench.
- Committed: Warm obsidian-ink desk (`#0C0F14`) + warm chalk parchment ink (`#F1EDE4`) + Drafting Copper-Amber accent (`#E59A3C`) + optical-size editorial serif (**Newsreader**) paired with **Schibsted Grotesk** and **JetBrains Mono** (strictly for numerical telemetry & ASCII skill maps).

## Palette Tokens

| Role | Token | Hex / Value | Contrast / Usage |
|---|---|---|---|
| Ground | `--ground` | `#0C0F14` | Primary canvas (ambient trading desk) |
| Surface | `--surface` | `#131820` | Elevated rails, panels, controls |
| Well | `--well` | `#080A0E` | Chart well, code/formula insets, ASCII map |
| Ink | `--ink` | `#F1EDE4` | Warm chalk parchment primary text (>14:1 on ground) |
| Muted | `--muted` | `#96A1AF` | Secondary labels & metadata (~6.5:1 on ground, AA+) |
| Line | `--line` | `rgba(241, 237, 228, 0.12)` | Precision 1px structural rules |
| Accent | `--accent` | `#E59A3C` | Drafting Copper-Amber — active focus, chalk highlight, primary CTA (8.4:1 on ground) |
| Positive | `--positive` | `#34C38F` | Muted Verdigris Teal — always paired with `+` or `▲` |
| Negative | `--negative` | `#E45D52` | Muted Vermilion — always paired with `−` or `▼` |
| Curtain | `--curtain` | `#07090C` | Transition backdrop |

## Typography System

- **Display / Editorial (`--f-display`)**: `Newsreader` (Google Fonts via `next/font/google`, weights 400, 500, 600, italic) — headlines, market theorem statements, Method essays. Tracking `-0.03em` at display scale, leading `0.98–1.08`.
- **UI & Reading Sans (`--f-sans`)**: `Schibsted Grotesk` (weights 400, 500, 600, 700) — controls, navigation, structured claims, Socratic questions. Body `16px`, leading `1.55`, max measure `65ch`.
- **Data / Telemetry Mono (`--f-mono`)**: `JetBrains Mono` (weights 400, 500, 600) — prices, percentages, Alpha158 values, formulas, ASCII skill bars. Always `font-variant-numeric: tabular-nums`.

## Grid, Rhythm & Surface Wireframes

### 1. Operate Workbench (`/`) — Mode: Operate
```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ TAPE & CHALK    Operate   Learn   Research   Method     [BTC-USD ▾] [1D] LIVE│
├──────────────────────────────────────────────────────────────────────────────┤
│ Bitcoin · BTC-USD     $49,345.75  ▲ +2.14%   Regime: Persistent Uptrend      │
├─────────────────────────────────────────────────┬────────────────────────────┤
│                                                 │ MARKET READING             │
│  [Chart: Candles + EMA 20/50 + BB + Reg Channel]│ ● Observation (hover->bars)│
│  [Overlay toggles: BB | Reg | Cone | Mask]      │ ● Meaning & Context        │
│                                                 │ ● Supporting Evidence      │
│─────────────────────────────────────────────────│ ● Counter-Evidence         │
│  [Sub-pane: Volume | Wilder RSI(14) | MACD]     │ ● Invalidation Trigger     │
│                                                 │ [Drill This Setup →]       │
├─────────────────────────────────────────────────┴────────────────────────────┤
│ [Alpha158 Factor Matrix]  [GS-Quant Risk & Vol]  [JPM Vol Cone & Altman Z''] │
└──────────────────────────────────────────────────────────────────────────────┘
```

### 2. Socratic Learning Studio (`/learn`) — Mode: Operate + Learn
- Left 60%: Frozen-snapshot Chart Canvas with **Indicator Masking** (hides RSI/RSQR/BB values while a question is live) and **Candle Replay** toggle (hides trailing 10 bars so user predicts before revealing).
- Right 40%: Jane Street Socratic Terminal — Live ASCII 0–5 Skill Map (`████████░░ 4/5`), ONE active question bound to frozen snapshot, answer choices + reasoning input, strict Socratic feedback (narrowing probe / devil's advocate / 2-3 fail reveal), and command strip (`show progress`, `harder`, `easier`, `just tell me`, `save state`, `resume from`).

### 3. Research Lab (`/research`) — Mode: Operate + Read
- Top control strip: Strategy selector (4 preregistered rules), fee/slippage bps sliders, `Product` (compounded) vs `Sum` (Qlib arithmetic) toggle.
- Left: Compounded Equity Curve vs Buy-and-Hold + Underwater Drawdown chart.
- Right: Out-of-sample Walk-Forward fold table, Time-Series IC / Rank IC with `N_eff` sample-size disclosure, trade ledger.

### 4. Method Fieldbook (`/method`) — Mode: Experience + Read
- Editorial scrollytelling synthesis of all 4 repos (`microsoft/qlib`, `goldmansachs/gs-quant`, `jpmorganchase/python-training`, `janestreet/socratic-tutor`), featuring an Ambrel-inspired interactive generative canvas showing regression linearity ($R^2$), volatility cone dispersion, and Wilder smoothing responding continuously to scroll progress (paused off-screen, static fallback under `prefers-reduced-motion`).

## Motion & Interaction Contract
- **Primary targets** (buttons, nav links, ticker pills, reading claims): answer in the *"tick and settle"* verb — sliding text/indicator underlines, directional arrow translation, full-surface copper fill flood on primary CTAs, and live canvas highlight band on claim hover/focus.
- **Idle state**: Subtle living telemetry pulse on the data-source indicator and slow drift on the Method generative volatility-strand canvas (paused off-screen, completely stopped under `prefers-reduced-motion`).
- **Reduced motion**: Native scroll, static editorial canvas frame, zero animations, 100% content visible immediately.
- **Accessibility**: Single `<h1>` per route, skip link first in tab order, visible copper focus ring (`2px solid #E59A3C`), AA+ contrast everywhere, 44px touch targets on mobile (`390px`), tabular figures, explicit sign + glyph (`▲`/`▼`) on every directional metric.
