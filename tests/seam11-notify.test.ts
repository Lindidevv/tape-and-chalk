import test from "node:test";
import assert from "node:assert/strict";
import { buildCouncilReport, type CouncilModelSeat, type CouncilReport } from "../src/quant/council.ts";
import {
  buildEmailDigest,
  buildSlackMarkdownCopy,
  buildSlackPayload,
} from "../src/notify/formatters.ts";
import { dispatchCouncilNotifications } from "../src/notify/dispatch.ts";

function makeSampleReport(): CouncilReport {
  const seats: CouncilModelSeat[] = [
    {
      seatId: "gemini",
      family: "Google Gemini",
      modelReported: "Gemini Neon (XHigh)",
      role: "Lead Quant Architect & Host",
      status: "participated",
      initialPick: { symbol: "SOL-USD", direction: "LONG", confidence: 79 },
      finalPick: { symbol: "SOL-USD", direction: "LONG", confidence: 82 },
      confidence: 82,
      technicalAnalysis: "Clean R² 0.81 uptrend holding above SMA20 and SMA50.",
      otherAnalysis: "Positive Sharpe 1.9, strongest relative strength vs BTC-USD.",
      keyObjections: ["Require hard stop below 20-bar floor"],
      proposedModifications: ["Size at 0.5x given 68% annual vol"],
      signedOff: true,
    },
    {
      seatId: "claude",
      family: "Anthropic Claude",
      modelReported: "claude-opus-5-6",
      role: "Risk & Structure Skeptic",
      status: "participated",
      initialPick: { symbol: "NVDA", direction: "LONG", confidence: 74 },
      finalPick: { symbol: "SOL-USD", direction: "LONG", confidence: 78 },
      confidence: 78,
      technicalAnalysis: "Orderly breakout structure with non-extreme RSI 63.",
      otherAnalysis: "Higher volatility demands tighter position sizing and defined stop.",
      keyObjections: ["Crypto weekend gap risk requires half-size allocation"],
      proposedModifications: ["Cap position risk at 0.5% equity and set invalidation at $172.00"],
      signedOff: true,
    },
    {
      seatId: "codex",
      family: "OpenAI Codex",
      modelReported: "gpt-6.3-astra",
      role: "Momentum & Execution Strategist",
      status: "participated",
      initialPick: { symbol: "SOL-USD", direction: "LONG", confidence: 80 },
      finalPick: { symbol: "SOL-USD", direction: "LONG", confidence: 80 },
      confidence: 80,
      technicalAnalysis: "MACD expanding positive with rising volume confirmation.",
      otherAnalysis: "Leading crypto L1 breadth; watch BTC dominance headwind.",
      keyObjections: ["Wait for minor pullback rather than chasing breakout bar"],
      proposedModifications: ["Stagger limit entries between $184.00 and $188.50"],
      signedOff: true,
    },
  ];

  return buildCouncilReport({
    runId: "council-notify-test",
    generatedAt: "2026-12-29T18:00:00.000Z",
    interval: "1d",
    universeCount: 24,
    shortlistSymbols: ["SOL-USD", "NVDA", "BTC-USD", "META", "LINK-USD", "AMD"],
    dataMode: "live",
    annualizedVol: 0.68,
    seats,
    rounds: [
      {
        roundNumber: 1,
        title: "Blind Independent Analysis",
        summary: "Gemini and Codex chose SOL-USD LONG; Claude initially chose NVDA LONG.",
        positions: [
          { seatId: "gemini", symbol: "SOL-USD", direction: "LONG", confidence: 79, note: "Top trend clarity" },
          { seatId: "claude", symbol: "NVDA", direction: "LONG", confidence: 74, note: "Lower vol" },
          { seatId: "codex", symbol: "SOL-USD", direction: "LONG", confidence: 80, note: "Momentum lead" },
        ],
        modifications: [],
      },
      {
        roundNumber: 2,
        title: "Cross-Examination & Consensus Modifications",
        summary: "Claude joined SOL-USD LONG after size cap and strict invalidation were adopted.",
        positions: [
          { seatId: "gemini", symbol: "SOL-USD", direction: "LONG", confidence: 82, note: "Signed off" },
          { seatId: "claude", symbol: "SOL-USD", direction: "LONG", confidence: 78, note: "Signed off" },
          { seatId: "codex", symbol: "SOL-USD", direction: "LONG", confidence: 80, note: "Signed off" },
        ],
        modifications: [
          {
            id: "mod-1",
            round: 2,
            proposedBy: "claude",
            category: "position-sizing",
            description: "Cap position risk at 0.5% and set hard invalidation at $172.00.",
            status: "adopted",
            rationale: "Respects 68% realized crypto volatility.",
          },
          {
            id: "mod-2",
            round: 2,
            proposedBy: "codex",
            category: "entry-level",
            description: "Stagger limit entries between $184.00 and $188.50.",
            status: "adopted",
            rationale: "Avoids chasing stretched candles.",
          },
        ],
      },
    ],
    recommendedPair: {
      symbol: "SOL-USD",
      name: "Solana",
      assetClass: "crypto",
      direction: "LONG",
      currentPrice: 187.4,
      entryZone: "$184.00 - $188.50",
      invalidationLevel: "$172.00",
      targetZone: "$212.00 - $224.00",
      expected14dMovePct: 0.145,
      riskRewardEstimate: "2.1 : 1",
      positionSizeGuidance: "Half-size risk budget (0.5% max account risk to invalidation).",
      timeHorizon: "5-14 days",
    },
    technicalAnalysisSummary: "Clean R² 0.81 uptrend above SMA20/SMA50, healthy RSI 63, MACD expanding.",
    otherAnalysisSummary: "Strong Sharpe 1.9, outperforming BTC-USD benchmark, elevated 68% annual vol.",
    strongestDissent: "Crypto weekend liquidity swings can trigger wicks if stop is too tight.",
  });
}

test("Seam 11: buildSlackPayload creates valid Block Kit structure within Slack limits containing all 3 model scores, combined score, and modifications", () => {
  const report = makeSampleReport();
  const payload = buildSlackPayload(report, "https://tape-and-chalk.vercel.app");

  assert.ok(payload.text.includes("SOL-USD"), "top-level text fallback must name recommended pair");
  assert.ok(payload.text.includes("82%"), "top-level text must include combined confidence");
  assert.ok(Array.isArray(payload.blocks) && payload.blocks.length > 0 && payload.blocks.length <= 50);

  const header = payload.blocks[0] as { type: string; text: { type: string; text: string } };
  assert.equal(header.type, "header");
  assert.equal(header.text.type, "plain_text");
  assert.ok(header.text.text.length <= 150, `header text exceeded 150 chars: ${header.text.text.length}`);

  const serialized = JSON.stringify(payload.blocks);
  assert.ok(serialized.includes("Gemini Neon (XHigh)"));
  assert.ok(serialized.includes("claude-opus-5-6"));
  assert.ok(serialized.includes("gpt-6.3-astra"));
  assert.ok(serialized.includes("82%"), "combined confidence must appear in blocks");
  assert.ok(serialized.includes("78%"), "Claude individual confidence must appear");
  assert.ok(serialized.includes("80%"), "Codex individual confidence must appear");
  assert.ok(serialized.includes("$172.00"), "adopted modification must appear");
  // Ensure no invalid `"type":"text"` composition object slipped in
  assert.ok(!serialized.includes('"type":"text"'), "Block Kit must never use invalid type: text");
  // Ensure dedicated blocks preserve newline formatting and include Other Analysis without truncation
  const sectionTexts = payload.blocks
    .filter((b) => b.type === "section" && typeof (b.text as { text?: string } | undefined)?.text === "string")
    .map((b) => String((b.text as { text: string }).text));
  assert.ok(sectionTexts.some((t) => t.includes("*All Other Analysis")), "Slack payload must have dedicated Other Analysis block");
  assert.ok(sectionTexts.some((t) => t.includes("\n")), "Slack mrkdwn must preserve newline formatting");

  const md = buildSlackMarkdownCopy(report, "https://tape-and-chalk.vercel.app");
  assert.ok(md.includes("SOL-USD") && md.includes("Combined Consensus Confidence"));
});

test("Seam 11: buildEmailDigest includes explicit recipient, escaped HTML, all model scores, and modifications", () => {
  const report = makeSampleReport();
  const digest = buildEmailDigest(report, {
    to: "trader@example.com",
    siteUrl: "https://tape-and-chalk.vercel.app",
  });

  assert.equal(digest.to, "trader@example.com");
  assert.ok(digest.subject.includes("SOL-USD") && digest.subject.includes("82%"));
  assert.ok(digest.html.includes("<!DOCTYPE html>") && digest.html.includes("claude-opus-5-6"));
  assert.ok(digest.text.includes("Combined 3-Model Confidence: 82%"));
  assert.ok(digest.text.includes("Cap position risk at 0.5%"));
});

test("Seam 11: dispatchCouncilNotifications reports unconfigured honestly when no env vars exist and posts cleanly when webhook is mocked", async () => {
  const report = makeSampleReport();

  // Case 1: No credentials -> strictly unconfigured (never fakes sent or defaults personal PII!)
  const unconfigured = await dispatchCouncilNotifications(report, {
    env: {},
    siteUrl: "https://tape-and-chalk.vercel.app",
  });
  assert.equal(unconfigured.slack.status, "unconfigured");
  assert.equal(unconfigured.email.status, "unconfigured");
  assert.equal(unconfigured.email.target, "");

  // Case 2: Slack webhook configured -> sends exact Block Kit JSON and checks HTTP 200
  const calls: Array<{ url: string; body: string }> = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), body: String(init?.body ?? "") });
    return new Response("ok", { status: 200 });
  };

  const sent = await dispatchCouncilNotifications(report, {
    env: { SLACK_WEBHOOK_URL: "https://hooks.slack.com/services/T00/B00/XXX" },
    siteUrl: "https://tape-and-chalk.vercel.app",
    fetchImpl: fakeFetch,
  });
  assert.equal(sent.slack.status, "sent");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://hooks.slack.com/services/T00/B00/XXX");
  assert.ok(calls[0].body.includes("SOL-USD"));

  // Case 3: Local Slack CLI App configured -> posts Block Kit via Slack CLI and records channel + ts
  const cliCalls: Array<{ appId: string; channelId: string; blockCount: number }> = [];
  const cliSent = await dispatchCouncilNotifications(report, {
    env: {
      SLACK_CLI_APP_ID: "A0TESTAPP",
      SLACK_CLI_TEAM_ID: "T0TESTTEAM",
      SLACK_CLI_PROJECT_DIR: "/tmp/slack-agent",
      SLACK_CHANNEL_ID: "C0TESTCHAN",
    },
    siteUrl: "https://tape-and-chalk.vercel.app",
    slackCliPostImpl: async (p) => {
      cliCalls.push({ appId: p.appId, channelId: p.channelId, blockCount: p.blocks.length });
      return { ok: true, channel: p.channelId, ts: "1798593700.000100" };
    },
  });
  assert.equal(cliSent.slack.status, "sent");
  assert.equal(cliSent.slack.channel, "C0TESTCHAN");
  assert.equal(cliSent.slack.messageId, "1798593700.000100");
  assert.equal(cliCalls.length, 1);
  assert.ok(cliCalls[0].blockCount >= 8);
});
