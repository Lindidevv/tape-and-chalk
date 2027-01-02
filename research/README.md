# Four-pair futures study

Run from the repository root with Python 3.12, curl and NumPy 2.3.5.

```
python research/download.py
python research/test_study.py
python research/study.py
python research/summary.py
```

The cache holds public [Binance USD-M archives](https://github.com/binance/binance-public-data) and checksums. Results include a dashboard JSON file, a summary CSV and a local zipped trade ledger. Rebuild the dashboard after regenerating. The sample covers January 2022 through December 2026 UTC. Keep any new period separate for forward evaluation since these results have already been inspected.

Each pair and strategy starts with independent capital. The 2025–26 comparison follows a 2022–24 development period. Signals require closed hourly and four-hour EMA 20/50 agreement. Six rules use 15-minute candles and two use four-hour candles. The latter enter on a close beyond the preceding 20 bars or a sign change in the seven-day return. Entry occurs at the next 15-minute open after a signal. Skip initial warmup, overlapping trades and entries whose maximum holding period would cross calendar years.

Risk up to 0.5% of current equity with notional capped at equity. Stops sit two ATRs away, targets twice the stop distance. A candle touching both exits takes the stop. Adverse gaps through stops use the open. Time exits use the close after six hours for intraday trades or five days for four-hour trades. Fees of 5 bps and slippage of 2 bps apply on each side. Stress doubles both. Funding uses historical rates with contract prices as a proxy for mark prices. Actual fills and account-specific costs can differ.

Returns compound within each series. Drawdowns measure closed trades and omit intratrade excursions. Monthly ranges use the 2.5th and 97.5th percentiles of 10,000 resamples of 24 months with replacement, grouped by entry month. These ranges ignore dependence across months and selection across 32 tests. They are sensitivity checks, not forecasts.

The mechanical study is separate from spot-based Slack simulations. Model comparisons use recorded directional picks only. There is no synthetic reconstruction of historical AI decisions.
