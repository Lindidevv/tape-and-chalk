# Tape & Chalk

**Stock & Crypto Quantitative Technical Analysis Bot + Jane Street Socratic Learning Workbench**

Tape & Chalk unites the highest-signal ideas from four institutional repositories into one deterministic TypeScript quantitative engine, a CLI bot, and a Next.js 16 web studio:

| Reference Repository | What Tape & Chalk Synthesizes | Upstream Pitfalls Fixed |
| --- | --- | --- |
| [`microsoft/qlib`](https://github.com/microsoft/qlib) | Alpha158 K-bar geometry (`KMID/KLEN/KUP/KLOW/KSFT`), rolling OLS trend slope/fit/residual (`BETA`, `RSQR`, `RESI`), `RSV`, `IMAX/IMIN`, `CORR/CORD`, dual arithmetic vs. compounded return curves | Inverted `ROC`/`MA` conventions surfaced explicitly; causal warmup (`min_periods` enforced); relative variance guard for sub-cent crypto; 252/365 annualization instead of China A-share 238 |
| [`goldmansachs/gs-quant`](https://github.com/goldmansachs/gs-quant) | SMA, SMA-seeded EMA, Wilder SMMA & RSI(14), Bollinger Bands (`ddof=1`, `%B`, causal bandwidth percentile), MACD(12/26/9), ATR(14), realized & EWMA vol, drawdown recovery burden, Sharpe, Sortino, benchmark beta | Explicit 252 (equities) vs. 365 (crypto) annualization; flat zero-range RSI returns `50` with disclosure flag; strictly causal rolling winsorize & z-score (no full-sample lookahead) |
| [`jpmorganchase/python-training`](https://github.com/jpmorganchase/python-training) | Closed-form GBM lognormal volatility cone (`P05`–`P95`) + seeded Monte Carlo paths, ATM straddle expected absolute move (`√(2/π)σ√T`) & expiration breakevens, 1995 book-equity Altman `Z''` credit check | Clear distinction between expected absolute move (`~0.80σ√T`) and `1σ`; point-in-time filing guard (`filedDate <= asOfDate`); `not_applicable` gating for crypto, ETFs, and financials |
| [`janestreet/agent_skills/socratic-tutor`](https://github.com/janestreet/agent_skills/tree/master/socratic-tutor) | 4-question diagnostic placement, 7-subskill 0–5 mastery map, one-question-at-a-time chart-masked probing, 10-bar replay curtain, devil's advocate challenges, delayed unprompted recall, `save state` / `resume from` | Anchored to immutable `AnalysisSnapshot`s so chart, CLI, and tutor never drift; auto-cap at 4/5 without independent synthesis; guaranteed variant rotation on recall checks |

## Quickstart

```bash
npm install
npm run typecheck
npm test
npm run dev
```

Open `http://localhost:3038` (or `npm run build && npm run start` for production).

### CLI Bot, Four-Pair Scanner & 3-Model AI Council

```bash
# Analyze live crypto (Binance) or stocks (Yahoo Finance)
npm run bot -- BTC-USD
npm run bot -- NVDA

# Interactive Socratic coaching loop on the current chart
npm run bot -- BTC-USD --teach

# Scan BTC, ETH, SOL and LINK on closed bars
npm run scan
npm run scan -- --interval=1h

# Run a live multi-round 3-Model AI Council debate (Gemini + Claude Opus 5.6 + GPT-6.3 Astra)
# Produces data/council/latest.json, Slack Block Kit JSON, Markdown & optional email digest
npm run council
npm run council -- --interval=1h --max-rounds=3

# Deterministic offline mode or machine-readable JSON
npm run bot -- ETH-USD --fixture
npm run bot -- AAPL --json
```

For PDF delivery, use the Slack CLI configuration in .env.local.example or a bot token with channel and file permissions. A webhook alone cannot attach the PDF. A new alert requires all three original votes, matching market direction, valid overlapping levels and a fresh live scan. The council sends paper research only.

### Paper performance

The council updates the tracker after each normal run. Run `npm run track` to replay pending alerts independently. On Windows, `cli/install-tracker.ps1` schedules a refresh every 15 minutes while signed in. It never posts to Slack. Keep the local history and ledger private. The tracker reads the local Slack delivery archive and uses a private Vercel Blob store to share results with the dashboard. Configure BLOB_READ_WRITE_TOKEN in production and in the local process or .vercel/.env.performance.local.

Each qualifying alert is an independent simulation on Binance USDT candles starting at the next whole minute after Slack delivery. The entry midpoint expires after 120 minutes. Exit at first target, stop touch (including adverse gaps) or 360 minutes after fill. Deduct 5 bps fees plus 2 bps slippage on each side. Unresolved timing, missing data, cancellations and expired entries stay outside realized statistics. This standardized benchmark does not model discretionary triggers, position sizing or broker fills. Historical replays are separate from the new cohort.

### Routes

- `/` — **Studio Workbench**: live 24-pair + custom-ticker chart canvas (`1h`, `1d`, `1w`), hourly live auto-refresh, Beginner Guide default + 1-click Quant Details toggle, 4-Step Guided Chart Tour, and latest 3-Model Council consensus strip.
- `/council` — BTC, ETH, SOL and LINK scanner and paper performance. The research workbench remains separate.
- `/learn` — **Socratic Studio**: diagnostic placement, 7-subskill mastery map, indicator masking, 10-bar replay curtain, devil's advocate checks, save/resume state.
- `/research` — **Research Lab**: causal next-open (`close[t] -> open[t+1]`) walk-forward backtester with fee/slippage friction, `product` vs. `sum` curves, Time-Series IC & Spearman Rank IC.
- `/method` — **Method Fieldbook**: transparent equations, conventions, and documented upstream pitfall audit.

## Verification & Numerical Oracle

The pure TypeScript engine is checked against an independent Python 3 stdlib oracle (`oracle/generate_golden.py` → `oracle/golden.json`) to `1e-9` relative tolerance alongside prefix-invariance (zero lookahead), sub-cent scale-invariance, and Socratic state-machine regression suites:

```bash
npm run oracle
npm run typecheck
npm test
npm run build
```

> **Educational & analytical software only.** Tape & Chalk produces structured evidence, counter-evidence, and invalidation triggers — never black-box buy/sell recommendations or financial advice.
