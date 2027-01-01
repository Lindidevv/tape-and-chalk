import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { generateDeterministicFixtureBars } from "../src/data/fixtures.ts";
import { isYahooBarComplete } from "../src/data/providers.ts";
import { dispatchCouncilNotifications } from "../src/notify/dispatch.ts";
import { buildSlackPayload } from "../src/notify/formatters.ts";
import {
  buildCouncilConfidenceAndPayoffSvg,
  buildCouncilPdfHtml,
  buildHeroCandlestickSvg,
  buildHeroChartCardHtml,
  buildIndicatorStackSvg,
  buildScannerComparisonSvg,
} from "../src/notify/pdf-report.ts";
import { buildCouncilReport, type CouncilModelSeat } from "../src/quant/council.ts";
import { analyzeMarket } from "../src/quant/engine.ts";
import { computeIntradaySeries } from "../src/quant/intraday.ts";
import { rankMarketUniverse, scoreCandidate } from "../src/quant/scanner.ts";

function makeIntradayFixtureSnapshot(symbol: string, assetClass: "crypto" | "equity") {
  const bars = generateDeterministicFixtureBars(symbol, 140, "15m");
  return analyzeMarket({
    instrument: {
      symbol,
      name: symbol === "SOL-USD" ? "Solana" : "NVIDIA Corp.",
      assetClass,
      benchmarkSymbol: assetClass === "crypto" ? "BTC-USD" : "SPY",
      currency: "USD",
    },
    interval: "15m",
    bars,
    source: {
      provider: "Test Intraday Feed",
      mode: "live",
      fetchedAt: "2026-12-30T15:00:00.000Z",
      stale: false,
    },
  });
}

test("Seam 12: 15m intraday support computes EMA9/21, Session VWAP, RVOL, and realistic same-day stops/targets", () => {
  const bars = generateDeterministicFixtureBars("SOL-USD", 100, "15m");
  assert.equal(bars.length, 100);
  assert.equal(bars[1].timestamp - bars[0].timestamp, 900_000);

  const intraday = computeIntradaySeries(bars, "15m");
  const last = bars.length - 1;
  assert.ok(intraday.ema9[last] !== null && Number.isFinite(intraday.ema9[last]!));
  assert.ok(intraday.ema21[last] !== null && Number.isFinite(intraday.ema21[last]!));
  assert.ok(intraday.sessionVwap !== null && Number.isFinite(intraday.sessionVwap));
  assert.ok(intraday.rvol20[last] !== null && intraday.rvol20[last]! > 0);
  assert.ok(intraday.sessionHigh >= intraday.sessionLow);

  const snap = makeIntradayFixtureSnapshot("SOL-USD", "crypto");
  const item = scoreCandidate(snap);
  assert.equal(item.interval, "15m");
  assert.ok(item.ema9 !== null && item.ema21 !== null && item.vwap !== null);
  assert.ok(item.intradayExpectedMovePct > 0 && item.intradayExpectedMovePct < 0.25);

  // Yahoo 15m bar completeness respects 15-minute window and regular session close
  const regStartMs = Date.UTC(2026, 11, 30, 14, 30);
  const regEndMs = Date.UTC(2026, 11, 30, 21, 0);
  assert.equal(
    isYahooBarComplete({
      barTsMs: Date.UTC(2026, 11, 30, 20, 45),
      interval: "15m",
      nowMs: Date.UTC(2026, 11, 30, 20, 58),
      regStartMs,
      regEndMs,
    }),
    false,
  );
  assert.equal(
    isYahooBarComplete({
      barTsMs: Date.UTC(2026, 11, 30, 20, 45),
      interval: "15m",
      nowMs: Date.UTC(2026, 11, 30, 21, 0),
      regStartMs,
      regEndMs,
    }),
    true,
  );
});

test("Seam 12: Visual PDF HTML & inline SVG graphs render cleanly with zero NaN/Infinity and complete day-trading telemetry", () => {
  const solSnap = makeIntradayFixtureSnapshot("SOL-USD", "crypto");
  const nvdaSnap = makeIntradayFixtureSnapshot("NVDA", "equity");
  const scanSummary = rankMarketUniverse([solSnap, nvdaSnap], {
    shortlistSize: 2,
    scannedAt: "2026-12-30T15:00:00.000Z",
  });
  const item = scoreCandidate(solSnap);

  const seats: CouncilModelSeat[] = [
    {
      seatId: "gemini",
      family: "Google Gemini",
      modelReported: "gemini-4-neon-xhigh",
      role: "Lead Day-Trading Quant & Regime Architect",
      status: "participated",
      initialPick: { symbol: "SOL-USD", direction: "LONG", confidence: 79 },
      finalPick: { symbol: "SOL-USD", direction: "LONG", confidence: 77 },
      confidence: 77,
      technicalAnalysis: "Clean 15m EMA9 > EMA21 alignment holding above Session VWAP.",
      otherAnalysis: "Targets sit comfortably inside normal 1-day range with active RVOL.",
      keyObjections: ["Require pullback into VWAP band rather than market chase."],
      proposedModifications: ["Limit entry strictly in VWAP/EMA9 zone."],
      signedOff: true,
    },
    {
      seatId: "claude",
      family: "Anthropic Claude",
      modelReported: "claude-opus-5-6",
      role: "Intraday Risk, Structure & Skeptic Reviewer",
      status: "participated",
      initialPick: { symbol: "SOL-USD", direction: "LONG", confidence: 72 },
      finalPick: { symbol: "SOL-USD", direction: "LONG", confidence: 75 },
      confidence: 75,
      technicalAnalysis: "RSI unexhausted and MACD positive on closed 15m bars.",
      otherAnalysis: "Hard 6h intraday time-stop bounds overnight volatility exposure.",
      keyObjections: ["Cap risk at 0.50% equity with hard closed-bar invalidation."],
      proposedModifications: ["Enforce 0.50% max risk and 6-hour hard intraday time-stop."],
      signedOff: true,
    },
    {
      seatId: "codex",
      family: "OpenAI Codex",
      modelReported: "gpt-6.3-astra",
      role: "Intraday Execution, Momentum & Payoff Strategist",
      status: "participated",
      initialPick: { symbol: "SOL-USD", direction: "LONG", confidence: 78 },
      finalPick: { symbol: "SOL-USD", direction: "LONG", confidence: 76 },
      confidence: 76,
      technicalAnalysis: "Higher-low intraday structure with >2R path to session ceiling.",
      otherAnalysis: "Clear partial take-profit ladder at TP1 and TP2.",
      keyObjections: ["Cancel resting limit orders if price hits TP1 first."],
      proposedModifications: ["Scale 50% at TP1 and move stop to breakeven."],
      signedOff: true,
    },
  ];

  const entryLow = Number((item.lastClose * 0.996).toFixed(2));
  const entryHigh = Number((item.lastClose * 0.999).toFixed(2));
  const stop = Number((item.lastClose * 0.988).toFixed(2));
  const tp1 = Number((item.lastClose * 1.012).toFixed(2));
  const tp2 = Number((item.lastClose * 1.022).toFixed(2));

  const report = buildCouncilReport({
    runId: "council-daytrade-pdf-test",
    generatedAt: "2026-12-30T15:00:00.000Z",
    interval: "15m",
    universeCount: 24,
    shortlistSymbols: ["SOL-USD", "NVDA"],
    dataMode: "live",
    annualizedVol: item.annualizedVol,
    seats,
    rounds: [
      {
        roundNumber: 1,
        title: "Round 1 · Blind Intraday Scan",
        summary: "All 3 models independently chose SOL-USD LONG.",
        positions: seats.map((s) => ({
          seatId: s.seatId,
          symbol: s.finalPick.symbol,
          direction: s.finalPick.direction,
          confidence: s.confidence,
          note: "Aligned",
        })),
        modifications: [
          {
            id: "mod-1",
            round: 1,
            proposedBy: "claude",
            category: "timeframe",
            description: "Enforce 0.50% max risk and 6-hour hard intraday time-stop.",
            status: "adopted",
            rationale: "Strict day-trading discipline",
          },
        ],
      },
    ],
    recommendedPair: {
      symbol: "SOL-USD",
      name: "Solana",
      assetClass: "crypto",
      direction: "LONG",
      setupStyle: "Intraday VWAP Pullback Continuation",
      executionTrigger: `Limit entry inside $${entryLow} - $${entryHigh} while 15m close holds above $${stop}.`,
      currentPrice: item.lastClose,
      entryZone: `$${entryLow} - $${entryHigh}`,
      invalidationLevel: `$${stop} (closed bar)`,
      targetZone: `$${tp1} - $${tp2}`,
      takeProfit1: `$${tp1}`,
      takeProfit2: `$${tp2}`,
      expected14dMovePct: item.expected14dMovePct,
      intradayExpectedMovePct: item.intradayExpectedMovePct,
      riskRewardEstimate: "2.15 : 1 (blended from entry midpoint)",
      positionSizeGuidance: "Council-agreed 0.50% maximum equity risk to closed-bar invalidation.",
      timeHorizon: "1-6 hours (same-day intraday)",
      timeStopRule: "Hard 6-hour intraday time-stop.",
      beginnerTakeaway: "All three AI models agreed SOL-USD offers today's cleanest intraday pullback setup.",
      technicalMetrics: {
        ema9: item.ema9,
        ema21: item.ema21,
        sma20: item.sma20,
        sma50: item.sma50,
        vwap: item.vwap,
        priceVsVwapPct: item.priceVsVwapPct,
        rsi14: item.rsi14,
        macdHistogram: item.macdHistogram,
        atr14: item.atr14,
        atrPct: item.atrPct,
        rvol: item.rvol,
        rsqr20: item.rsqr20,
        beta20: item.beta20,
        bollingerPctB: item.bollingerPctB,
        bandwidthPercentile: item.bandwidthPercentile,
        sessionHigh: item.sessionHigh,
        sessionLow: item.sessionLow,
        recentFloor: item.recentFloor,
        recentCeiling: item.recentCeiling,
        annualizedVol: item.annualizedVol,
        sharpeRatio: item.sharpeRatio,
        maxDrawdown: item.maxDrawdown,
        regimeLabel: item.regimeLabel,
        opportunityScore: item.opportunityScore,
        grade: item.grade,
      },
    },
    technicalAnalysisSummary: "15m EMA9 > EMA21 above Session VWAP with healthy RSI.",
    otherAnalysisSummary: "Same-day TP1/TP2 targets sit well within normal 1-day range.",
    strongestDissent: "Intraday crypto wicks can sweep tight stops during US open.",
  });

  const heroSvg = buildHeroCandlestickSvg(solSnap, report);
  const indSvg = buildIndicatorStackSvg(solSnap);
  const scanSvg = buildScannerComparisonSvg(scanSummary, "SOL-USD");
  const councilSvg = buildCouncilConfidenceAndPayoffSvg(report);

  for (const [label, svg] of [
    ["hero", heroSvg],
    ["indicators", indSvg],
    ["scanner", scanSvg],
    ["council", councilSvg],
  ] as const) {
    assert.ok(svg.startsWith("<svg") && svg.endsWith("</svg>"), `${label} must emit complete SVG`);
    assert.ok(!svg.includes("NaN") && !svg.includes("Infinity"), `${label} SVG must contain zero NaN/Infinity`);
  }

  assert.ok(heroSvg.includes("Session VWAP") && heroSvg.includes("ENTRY ZONE"));
  assert.ok(indSvg.includes("WILDER RSI (14)") && indSvg.includes("MACD (12, 26, 9)"));
  assert.ok(scanSvg.includes("SOL-USD ★"));
  assert.ok(
    councilSvg.includes("gemini-4-neon-xhigh") &&
      councilSvg.includes(`${report.consensus.combinedConfidence}%`),
  );

  const html = buildCouncilPdfHtml({ report, snapshot: solSnap, scanSummary });
  assert.ok(html.includes("Decision review") && html.includes("Section 2 of 5") && html.includes("Final Section · Execution Playbook"));
  assert.ok(html.includes("gemini-4-neon-xhigh") && html.includes("Intraday VWAP Pullback Continuation"));

  const cardHtml = buildHeroChartCardHtml({ report, snapshot: solSnap });
  assert.ok(cardHtml.includes("DAY TRADE LONG") && cardHtml.includes("SOL-USD"));

  // Structured Day-Trade Slack payload contains DAY TRADE header, TP1/TP2, Gemini Neon XHigh, and PDF note
  const slackPayload = buildSlackPayload(report, "https://tape-and-chalk.vercel.app");
  const serialized = JSON.stringify(slackPayload);
  assert.ok(serialized.includes("DAY TRADE") && serialized.includes("gemini-4-neon-xhigh"));
  assert.ok(serialized.includes("Visual PDF Dossier"));
});

test("Seam 12: dispatchCouncilNotifications uploads both Hero Chart PNG and PDF Dossier via Slack CLI external upload", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tc-pdf-upload-"));
  const fakePdf = path.join(tmpDir, "latest.pdf");
  const fakePng = path.join(tmpDir, "latest-chart.png");
  fs.writeFileSync(fakePdf, "%PDF-1.4\n%fake-pdf-bytes\n");
  fs.writeFileSync(fakePng, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));

  try {
    const snap = makeIntradayFixtureSnapshot("SOL-USD", "crypto");
    const item = scoreCandidate(snap);
    const report = buildCouncilReport({
      runId: "council-upload-test",
      generatedAt: "2026-12-30T15:00:00.000Z",
      interval: "15m",
      universeCount: 24,
      shortlistSymbols: ["SOL-USD"],
      dataMode: "live",
      annualizedVol: item.annualizedVol,
      seats: [
        {
          seatId: "gemini",
          family: "Google Gemini",
          modelReported: "gemini-4-neon-xhigh",
          role: "Lead",
          status: "participated",
          initialPick: { symbol: "SOL-USD", direction: "LONG", confidence: 76 },
          finalPick: { symbol: "SOL-USD", direction: "LONG", confidence: 76 },
          confidence: 76,
          technicalAnalysis: "Clean intraday setup.",
          otherAnalysis: "Tight risk.",
          keyObjections: [],
          proposedModifications: ["Use limit order."],
          signedOff: true,
        },
        {
          seatId: "claude",
          family: "Anthropic Claude",
          modelReported: "claude-opus-5-6",
          role: "Risk",
          status: "participated",
          initialPick: { symbol: "SOL-USD", direction: "LONG", confidence: 74 },
          finalPick: { symbol: "SOL-USD", direction: "LONG", confidence: 74 },
          confidence: 74,
          technicalAnalysis: "Clean intraday setup.",
          otherAnalysis: "Tight risk.",
          keyObjections: [],
          proposedModifications: ["Cap risk at 0.50%."],
          signedOff: true,
        },
        {
          seatId: "codex",
          family: "OpenAI Codex",
          modelReported: "gpt-6.3-astra",
          role: "Execution",
          status: "participated",
          initialPick: { symbol: "SOL-USD", direction: "LONG", confidence: 75 },
          finalPick: { symbol: "SOL-USD", direction: "LONG", confidence: 75 },
          confidence: 75,
          technicalAnalysis: "Clean intraday setup.",
          otherAnalysis: "Tight risk.",
          keyObjections: [],
          proposedModifications: ["Take 50% at TP1."],
          signedOff: true,
        },
      ],
      rounds: [],
      recommendedPair: {
        symbol: "SOL-USD",
        name: "Solana",
        assetClass: "crypto",
        direction: "LONG",
        currentPrice: item.lastClose,
        entryZone: "$59.60 - $59.80",
        invalidationLevel: "$59.10 (closed bar)",
        targetZone: "$60.80 - $61.40",
        expected14dMovePct: item.expected14dMovePct,
        intradayExpectedMovePct: item.intradayExpectedMovePct,
        riskRewardEstimate: "2.1 : 1",
        positionSizeGuidance: "0.50% max equity risk.",
        timeHorizon: "1-6 hours",
      },
      technicalAnalysisSummary: "Clean intraday setup.",
      otherAnalysisSummary: "Tight risk.",
      strongestDissent: "Watch BTC correlation.",
    });

    const uploadedFiles: string[] = [];
    const delivery = await dispatchCouncilNotifications(report, {
      env: {
        SLACK_CLI_APP_ID: "A0TESTAPP",
        SLACK_CLI_TEAM_ID: "T0TESTTEAM",
        SLACK_CLI_PROJECT_DIR: tmpDir,
        SLACK_CHANNEL_ID: "C0TESTCHAN",
      },
      pdfPath: fakePdf,
      chartImagePath: fakePng,
      slackCliPostImpl: async () => ({ ok: true, channel: "C0TESTCHAN", ts: "1798600000.000100" }),
      slackCliUploadImpl: async (p) => {
        uploadedFiles.push(...p.files.map((f) => f.contentType));
        return { ok: true, fileIds: ["F0CHART", "F0PDF"] };
      },
    });

    assert.equal(delivery.slack.status, "sent");
    assert.equal(delivery.slack.pdfUploaded, true);
    assert.equal(delivery.slack.chartFileId, "F0CHART");
    assert.equal(delivery.slack.pdfFileId, "F0PDF");
    assert.deepEqual(uploadedFiles, ["image/png", "application/pdf"]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
