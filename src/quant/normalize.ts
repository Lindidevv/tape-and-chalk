import type { Bar, Interval, NormalizeResult, RawBar } from "./types";

const INTERVAL_MS: Record<Interval, number> = {
  "15m": 900_000,
  "1h": 3_600_000,
  "4h": 4 * 3_600_000,
  "1d": 86_400_000,
  "1w": 7 * 86_400_000,
};

export interface NormalizeOptions {
  nowMs: number;
  interval: Interval;
  /** If true, drops candles whose close time (timestamp + intervalMs) exceeds nowMs or where isComplete === false */
  dropIncomplete?: boolean;
}

function isFinitePositive(v: number): boolean {
  return Number.isFinite(v) && v > 0;
}

function isValidBar(raw: RawBar): boolean {
  if (!Number.isFinite(raw.timestamp)) return false;
  if (
    !isFinitePositive(raw.open) ||
    !isFinitePositive(raw.high) ||
    !isFinitePositive(raw.low) ||
    !isFinitePositive(raw.close)
  ) {
    return false;
  }
  if (!Number.isFinite(raw.volume) || raw.volume < 0) return false;
  const maxOC = Math.max(raw.open, raw.close);
  const minOC = Math.min(raw.open, raw.close);
  if (raw.high + 1e-12 * maxOC < maxOC) return false;
  if (raw.low - 1e-12 * minOC > minOC) return false;
  if (raw.high < raw.low) return false;
  return true;
}

/**
 * Seam 1: Pure bar normalizer.
 * - Rejects malformed OHLCV bars
 * - Deduplicates timestamps (last valid record wins)
 * - Sorts monotonically ascending by UTC timestamp
 * - Guards against in-progress candle repainting
 */
export function normalizeBars(rawBars: RawBar[], options: NormalizeOptions): NormalizeResult {
  const intervalMs = INTERVAL_MS[options.interval];
  const dropIncomplete = options.dropIncomplete ?? true;

  let rejectedInvalid = 0;
  let deduplicated = 0;
  let droppedIncomplete = 0;
  const warnings: string[] = [];

  const byTimestamp = new Map<number, RawBar>();

  for (const raw of rawBars) {
    if (!isValidBar(raw)) {
      rejectedInvalid++;
      continue;
    }
    if (byTimestamp.has(raw.timestamp)) {
      deduplicated++;
    }
    byTimestamp.set(raw.timestamp, raw);
  }

  const sorted = Array.from(byTimestamp.values()).sort((a, b) => a.timestamp - b.timestamp);
  const bars: Bar[] = [];

  for (const raw of sorted) {
    const barEndMs = raw.timestamp + intervalMs;
    const isIncomplete = raw.isComplete === false || (raw.isComplete !== true && barEndMs > options.nowMs);
    if (dropIncomplete && isIncomplete) {
      droppedIncomplete++;
      continue;
    }
    bars.push({
      timestamp: raw.timestamp,
      open: raw.open,
      high: raw.high,
      low: raw.low,
      close: raw.close,
      volume: raw.volume,
    });
  }

  if (droppedIncomplete > 0) {
    warnings.push(
      `Excluded ${droppedIncomplete} in-progress candle${droppedIncomplete === 1 ? "" : "s"} so indicators evaluate strictly on closed bars (no repainting).`,
    );
  }
  if (rejectedInvalid > 0) {
    warnings.push(`Rejected ${rejectedInvalid} malformed OHLCV bar${rejectedInvalid === 1 ? "" : "s"} failing integrity checks.`);
  }
  if (deduplicated > 0) {
    warnings.push(`Deduplicated ${deduplicated} overlapping timestamp record${deduplicated === 1 ? "" : "s"}.`);
  }

  return {
    bars,
    droppedIncomplete,
    deduplicated,
    rejectedInvalid,
    warnings,
  };
}
