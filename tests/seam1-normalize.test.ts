import test from "node:test";
import assert from "node:assert/strict";
import { normalizeBars } from "../src/quant/normalize.ts";
import type { RawBar } from "../src/quant/types.ts";

const DAY = 86_400_000;
const BASE = Date.UTC(2026, 0, 1);

test("Seam 1: sorts out-of-order bars, deduplicates timestamps keeping last valid, and rejects invalid OHLC", () => {
  const raw: RawBar[] = [
    { timestamp: BASE + 2 * DAY, open: 102, high: 106, low: 101, close: 105, volume: 1200 },
    { timestamp: BASE, open: 100, high: 103, low: 98, close: 101, volume: 900 },
    // Duplicate of day 0 with corrected close
    { timestamp: BASE, open: 100, high: 104, low: 98, close: 102, volume: 950 },
    // Invalid bar: high < close
    { timestamp: BASE + DAY, open: 101, high: 100, low: 99, close: 105, volume: 1000 },
    // Invalid bar: zero/negative close
    { timestamp: BASE + 3 * DAY, open: 10, high: 12, low: 0, close: 0, volume: 500 },
  ];

  const res = normalizeBars(raw, { nowMs: BASE + 10 * DAY, interval: "1d" });
  assert.equal(res.bars.length, 2);
  assert.equal(res.bars[0].timestamp, BASE);
  assert.equal(res.bars[0].close, 102);
  assert.equal(res.bars[1].timestamp, BASE + 2 * DAY);
  assert.equal(res.deduplicated, 1);
  assert.equal(res.rejectedInvalid, 2);
});

test("Seam 1: drops in-progress candles so daily/intraday signals never repaint", () => {
  const nowMs = BASE + 2 * DAY + 6 * 3_600_000; // 6 hours into day 2
  const raw: RawBar[] = [
    { timestamp: BASE, open: 100, high: 105, low: 99, close: 104, volume: 1000 },
    { timestamp: BASE + DAY, open: 104, high: 108, low: 103, close: 107, volume: 1100 },
    // Day 2 candle is still open (timestamp + 1 day > nowMs)
    { timestamp: BASE + 2 * DAY, open: 107, high: 109, low: 106, close: 108, volume: 400 },
  ];

  const res = normalizeBars(raw, { nowMs, interval: "1d" });
  assert.equal(res.bars.length, 2);
  assert.equal(res.droppedIncomplete, 1);
  assert.equal(res.bars[res.bars.length - 1].timestamp, BASE + DAY);
  assert.ok(res.warnings.some((w) => /in-progress|incomplete/i.test(w)));
});

test("Seam 1: respects explicit isComplete=false flag even when timestamp looks old", () => {
  const raw: RawBar[] = [
    { timestamp: BASE, open: 50, high: 55, low: 49, close: 54, volume: 500, isComplete: true },
    { timestamp: BASE + DAY, open: 54, high: 56, low: 52, close: 55, volume: 200, isComplete: false },
  ];

  const res = normalizeBars(raw, { nowMs: BASE + 10 * DAY, interval: "1d" });
  assert.equal(res.bars.length, 1);
  assert.equal(res.droppedIncomplete, 1);
});
