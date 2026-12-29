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

### CLI Bot, Live 24-Pair Scanner & 3-Model AI Council

```bash
# Analyze live crypto (Binance) or stocks (Yahoo Finance)
npm run bot -- BTC-USD
npm run bot -- NVDA

# Interactive Socratic coaching loop on the current chart
npm run bot -- BTC-USD --teach

# Scan all 24 curated crypto, stock & ETF pairs live (1d or 1h closed bars)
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

Copy `.env.local.example` to `.env.local` and set `SLACK_WEBHOOK_URL` (or `SLACK_BOT_TOKEN` + `SLACK_CHANNEL_ID`) to auto-post every hourly council agreement directly to your Slack channel, and optionally `RESEND_API_KEY` + `COUNCIL_EMAIL_TO` for email digests.

### Routes

- `/` — **Studio Workbench**: live 24-pair + custom-ticker chart canvas (`1h`, `1d`, `1w`), hourly live auto-refresh, Beginner Guide default + 1-click Quant Details toggle, 4-Step Guided Chart Tour, and latest 3-Model Council consensus strip.
- `/council` — **AI Council & 24-Pair Scanner**: 3-model consensus verdict, individual + calibrated combined confidence scores, full technical + risk/macro analysis, round-by-round modifications ledger, Slack Block Kit / Markdown copy tools, and hourly-refreshing 24-pair + custom-ticker scanner.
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
