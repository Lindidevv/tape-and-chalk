# TAPE & CHALK — Implementation Plan (`PLAN.md`)

> Synthesized from independent Round-1 Architecture Council reviews by **Claude Opus 5.6** (`claude`), **GPT-6.3-Astra** (`codex`), and **Gemini** (Host), grounded in verified upstream source code from `microsoft/qlib`, `goldmansachs/gs-quant`, `jpmorganchase/python-training`, and `janestreet/agent_skills/socratic-tutor`.

## 1. Goal & Observable Acceptance Criteria

Build a standalone, local-first **Stock & Crypto Technical Analysis Bot and Socratic Learning Workbench** (`trading-bot/`) that:
1. Fetches live daily/intraday OHLCV market data for stocks (Yahoo Finance v8 chart API) and crypto (Binance public `data-api.binance.vision` klines), with request deduplication, caching, incomplete-bar handling (no repainting), and deterministic offline fixture fallback — **always showing explicit provenance (`LIVE`, `CACHED`, or `FIXTURE`)**.
2. Runs a pure, deterministic **TypeScript quantitative engine** (verified numerically against an independent **Python NumPy/SciPy golden oracle**) implementing the highest-value components from all 4 repositories while fixing verified upstream pitfalls.
3. Generates an **immutable `AnalysisSnapshot`** per asset/timeframe containing structured market readings (*Observation → Meaning → Supporting Evidence → Counter-Evidence → Invalidation Trigger*) with zero black-box "BUY/SELL" hype and full **claim-to-evidence linking** to exact chart bars and formulas.
4. Embeds a deterministic **Jane Street Socratic Tutor** state machine anchored to frozen `AnalysisSnapshot`s: diagnostic placement (4 questions), 7-subskill 0–5 mastery map (with ASCII renderer), one-question-at-a-time live-chart probing, chart indicator masking + replay prediction mode, strict 2-demonstration promotion (including unprompted recall), narrowing follow-up hints (reveal after 2–3 failed attempts + immediate re-test), devil's advocate checks, spaced review, and all session commands (`show progress`, `harder`, `easier`, `just tell me`, `save state`, `resume from`).
5. Ships BOTH a high-craft **Next.js 16 App Router web platform** (`/`, `/learn`, `/research`, `/method`, `/not-found`) AND a **CLI Trading & Tutoring Bot** (`npm run bot -- <SYMBOL> [--teach]`) consuming the exact same engine.

### Observable Acceptance Criteria
- All unit tests, golden-oracle tests (TypeScript vs Python NumPy/SciPy within `1e-9` relative tolerance), prefix-invariance (zero lookahead) tests, scale-invariance (`1e-6` sub-cent crypto) tests, and Socratic state-machine tests pass via `npm test`.
- `npm run build` succeeds cleanly with zero TypeScript or Next.js errors.
- CLI bot executes cleanly against both stocks (`NVDA`, `AAPL`) and crypto (`BTC-USD`, `ETH-USD`).
- Visual & functional QA via Playwright on production build (`next start`) passes with 0 console errors, 0 failed network requests, 0 horizontal overflow on 1440px desktop and 390px mobile, visible keyboard focus, reduced-motion compliance, working live chart + claim-to-evidence linking + Socratic flow, and an Awwwards QA Critic score >= 8 across categories.
- Fresh cross-model code inspection by Claude Opus 5.6 and/or GPT-6.3-Astra reviews the finished implementation with all material findings resolved.

## 2. Architecture & Isolation

```text
C:\Users\PC1\Desktop\claude\383\trading-bot\
├── package.json              # Standalone deps, scripts (dev, build, start, test, oracle, bot)
├── tsconfig.json             # Strict TS, isolated root
├── next.config.ts            # turbopack.root = __dirname
├── DESIGN.md                 # Visual system, Concept Card, wireframes
├── PLAN.md                   # This file
├── oracle/
│   ├── generate_golden.py    # Independent Python NumPy/SciPy numerical ground truth generator
│   └── golden.json           # Committed golden test expectations
├── fixtures/
│   └── market-fixtures.json  # Multi-regime deterministic stock & crypto OHLCV fixtures
├── src/
│   ├── quant/
│   │   ├── types.ts          # Bar, Conventions, IndicatorSeries, FactorSeries, AnalysisSnapshot
│   │   ├── normalize.ts      # Seam 1: Bar sanitization, sort, dedup, incomplete-bar guard
│   │   ├── gs-indicators.ts  # Seam 2: SMA, EMA, Wilder SMMA, RSI, MACD, Bollinger, ATR, Vol, EWMA Vol, ZScore, Winsorize
│   │   ├── qlib-alpha.ts     # Seam 2b: Alpha158 K-bar, ROC, MA, STD, BETA, RSQR, RESI, RSV, IMAX, IMIN, CORR, CORD, causal norm
│   │   ├── risk.ts           # Seam 3a: Drawdown, recovery %, Sharpe, Sortino, Beta, Correlation, annualization (252/365)
│   │   ├── jpm-models.ts     # Seam 3b: Realized/Implied Vol GBM cone, seeded Monte Carlo, Straddle move/breakevens, Altman Z''
│   │   ├── backtest.ts       # Seam 4: Walk-forward & event-study engine (t -> t+1 open fill, costs, sum vs product, time-series IC)
│   │   └── engine.ts         # Seam 5: Immutable AnalysisSnapshot + Regime + Claim-to-Evidence generator
│   ├── data/
│   │   ├── providers.ts      # Binance (`data-api.binance.vision`) + Yahoo v8 chart + TTL cache + fixture fallback
│   │   └── fixtures.ts       # Built-in deterministic multi-regime OHLCV + sample Altman fundamentals
│   ├── tutor/
│   │   ├── types.ts          # SkillMap, TutorState, TutorQuestion, TutorEvent
│   │   ├── questions.ts      # Live-telemetry question synthesizer (binds to frozen AnalysisSnapshot)
│   │   └── engine.ts         # Seam 6: Deterministic Jane Street Socratic reducer + ASCII map + save/resume
│   ├── components/           # Modular UI: ChartCanvas, MarketReading, FactorMatrix, RiskDeck, ScenarioLab, SocraticPanel, MethodStory
│   └── app/                  # Next.js App Router: `/`, `/learn`, `/research`, `/method`, `/api/analyze`, `/api/fundamentals`, `not-found.tsx`
├── cli/
│   └── bot.mjs               # Executable CLI bot sharing src/quant & src/tutor
└── tests/                    # `node --test` suite covering all 6 seams + prefix/scale invariance + oracle parity
```

**Isolation from `383ks.com`**:
- `/trading-bot/` added to `383/.git/info/exclude` (local-only, zero git status pollution).
- `"trading-bot"` added to `383/tsconfig.json` `exclude` so `383`'s typecheck never scans `trading-bot`.
- Zero edits to any `383ks.com` app/lib/component files; never push to `383`'s `origin/main`.

## 3. Explicit Calculation Contracts & Upstream Deviations

| Area | Contract | Upstream Deviation / Fix |
|---|---|---|
| **Warmup** | Return `null` until full window `w` is populated (never `0` or partial) | Fixes Qlib `min_periods=1` early-window distortion |
| **Annualization** | Required explicit argument: `252` (daily equities), `365` (daily crypto); scaled for intraday | Fixes GS-Quant date-spacing heuristic (252 on crypto) and Qlib `238` A-share default |
| **Wilder RSI** | SMMA of gains/losses; `avgLoss === 0 && avgGain > 0 => 100`; `avgGain === 0 && avgLoss > 0 => 0`; both `0 => 50` (`flat: true`) | Fixes GS-Quant returning `100` on completely flat series |
| **Bollinger Bands** | `SMA(w) ± k * std(w, ddof=1)` (matching GS-Quant `ddof=1`, documented in UI) + Bandwidth + %B (`null` if `std === 0`) | Explicit `ddof=1` contract |
| **Qlib ROC & MA** | Store both exact Qlib ratio AND display conventional signed `% return` (`C_t/C_{t-n} - 1`) & `MA_dist` (`C_t/MA - 1`) | Prevents inverted-sign confusion (`ROC_qlib < 1` = price rose!) |
| **Relative Variance Tolerance** | Relative threshold (`std <= 1e-12 * meanAbs`) for `RSQR`, `CORR`, `ZScore` | Fixes Qlib's absolute `2e-5` mask breaking sub-cent crypto tokens |
| **Causal Normalization** | Trailing-window z-score & robust MAD z-score (`1.4826 * MAD`) and rolling winsorize ONLY | Fixes GS-Quant full-sample `winsorize` lookahead leakage |
| **Incomplete Bar Guard** | Live provider adapter flags or drops the currently-open candle so daily signals never repaint | Fixes Yahoo/Binance live candle repainting |
| **Backtest Execution** | Signal computed at close `t` → filled at open `t+1` with explicit fee + slippage bps; equity includes initial capital peak | Prevents same-bar execution lookahead; reports both `product` (compounded) and `sum` (Qlib arithmetic) |
| **Time-Series IC** | Explicitly labeled **Time-Series IC** (Pearson & Spearman Rank IC) with effective sample size warning (`N_eff`) | Prevents confusing single-asset IC with Qlib cross-sectional IC |
| **Volatility Cone & Straddle** | Analytical lognormal GBM quantiles (`P5/P25/P50/P75/P95`, default `μ=0`) + seeded Monte Carlo overlay + ATM Straddle expected absolute move (`sqrt(2/pi) * sigma * sqrt(T)`) + exact breakevens (`K ± (C+P)`). Labeled **Realized-Volatility Cone** unless manual IV entered | Fixes conflating straddle expected absolute move with 1σ range or calling realized vol "implied" |
| **Altman Z''-Score** | Book-equity non-manufacturer model: `Z'' = 6.56x1 + 3.26x2 + 6.72x3 + 1.05x4` (`> 2.6` Safe, `1.1–2.6` Grey, `< 1.1` Distress), preserving `filed` date. Tagged union: `available` / `not_applicable` (crypto, ETFs, financials) / `missing_inputs` | Fixes JPM notebook mixing market-equity x4 and avoids nonsense scores on crypto |
| **Socratic Tutor** | Deterministic state machine bound to frozen `snapshotId`; 7 skills (0–5, auto-graded up to 4/5, level 5 via defense + teaching check); diagnostic (4 Qs) before teaching; 1 Q at a time; 2+ independent checks including 1 unprompted recall to promote; reveal only after 2–3 fails + re-test | Faithfully enforces Jane Street `SKILL.md` rules without requiring paid LLM keys |

## 4. Six TDD Seams (Strict Red → Green Vertical Slices)

1. **Seam 1 (`normalizeBars`)**: Monotonic timestamp sorting, deduplication, OHLC integrity validation (`H >= max(O,C)`, `L <= min(O,C)`, `C > 0`), incomplete-bar exclusion/flagging.
2. **Seam 2 (`computeIndicators` & `computeQlibFactors`)**: Exact hand-computed + Python NumPy/SciPy golden parity, zero-loss/flat RSI, exact OLS slope/`RSQR`/`RESI`, **prefix invariance** (`compute(bars[0..t])[t] === compute(all)[t]`), **scale invariance** (`price * 1e-6`).
3. **Seam 3 (`computeRiskMetrics`, `computeVolatilityCone`, `computeAltmanZDoublePrime`)**: Max drawdown (`[100,120,90,110] => -25%`), recovery (`-20% => +25%`), `252` vs `365` annualization, aligned beta/correlation, analytical GBM quantiles vs seeded Monte Carlo, straddle expected move (`σ=0.2, T=1 => 0.1595769`), Altman Z'' (`[0.1,0.2,0.1,1.0] => 3.03`, `filedDate <= asOf` guard, crypto `not_applicable`).
4. **Seam 4 (`runWalkForwardBacktest`)**: Hand-audited 6-bar trade ledger, strict `t -> t+1` execution lag (mutating `t+1` cannot alter decision at `t`), fee/slippage monotonicity (higher costs never improve return), `sum` vs `product` modes, fold isolation & effective sample size.
5. **Seam 5 (`analyzeMarket`)**: Immutable `AnalysisSnapshot`, regime detection (negative slope + high `R²` MUST report downtrend, never bullish!), structured `Observation / Meaning / Supporting / Counter / Invalidation` claims with concrete `evidenceRefs` (bar indices & factor keys).
6. **Seam 6 (`transitionTutor`)**: 4-question diagnostic before teaching, frozen snapshot immutability, single active question invariant, 2-demo + unprompted recall promotion gate, `just tell me` assisted-no-promotion rule, 2-3 fail narrowing hint -> reveal -> re-test loop, `save state` / `resume from` exact round-trip, ASCII skill map format.

## 5. Non-Goals (Explicitly Excluded in v1)
- Automated live order execution / brokerage API keys / wallet connections.
- Paid institutional data feeds (Goldman Marquee, Bloomberg, Polygon).
- Black-box neural-network / LightGBM single-stock "price predictors" or opaque bullish/bearish confidence percentages.

## 6. Verification Commands
- `python oracle/generate_golden.py` — regenerates/verifies independent Python NumPy/SciPy numerical oracle.
- `npm test` — executes full Node test runner suite across all 6 seams + invariants.
- `npm run bot -- BTC-USD` & `npm run bot -- NVDA` — verifies CLI analysis bot end-to-end.
- `npm run build` — production Next.js build & strict TypeScript check.
- Production server (`npx next start -p 4410`) + `awwwards` Playwright `shoot.mjs` & `audit.mjs` + fresh Awwwards Critic subagent + fresh Cross-Model Code Inspection (`claude` & `codex`).

## 7. Scope Amendments (Verified Against Shipped Code)
- **Numerical Oracle**: Implemented using pure Python 3 standard library (`math`, `statistics`, `random`) instead of NumPy/SciPy C-extensions so `npm run oracle` executes reliably on any Python 3.10+ environment without native ABI issues.
- **Fixtures & Fundamentals**: Deterministic multi-regime fixtures and illustrative historical Form 10-K Altman Z'' sandbox baselines are served via `src/data/fixtures.ts` and `/api/analyze` (no separate `/api/fundamentals` route or static `fixtures/market-fixtures.json` needed).
- **Socratic Auto-Grading Cap**: Automatic structured grading is capped at level `4/5` (independent mastery); level `5/5` (teaching others) is intentionally reserved for live human/LLM dialogue outside deterministic option grading.
