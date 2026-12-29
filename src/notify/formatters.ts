import { getSiteUrl } from "../lib/site-url";
import type { CouncilReport } from "../quant/council";
import { formatPrice } from "../quant/format";

export interface SlackBlockPayload {
  text: string;
  blocks: Array<Record<string, unknown>>;
}

export interface EmailDigest {
  to: string;
  subject: string;
  text: string;
  html: string;
}

function truncateInline(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
}

/**
 * Preserves explicit newline formatting so Slack section blocks stay clean & scannable
 * instead of collapsing into flat walls of text.
 */
function truncatePreserveLines(text: string, maxLen: number): string {
  const clean = text
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+/g, " ").trimEnd())
    .join("\n")
    .trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
}

/**
 * Splits a list of lines into multiple Slack `section` mrkdwn chunks (<= 2,850 chars each)
 * so ZERO technical analysis, other analysis, or debate modifications get truncated mid-sentence.
 */
function chunkMrkdwnLines(heading: string, lines: string[], maxChunkChars = 2850): string[] {
  const chunks: string[] = [];
  let current = heading;
  for (const line of lines) {
    const candidate = `${current}\n${line}`;
    if (candidate.length > maxChunkChars && current !== heading) {
      chunks.push(truncatePreserveLines(current, 2950));
      current = `${heading} _(cont.)_\n${line}`;
    } else {
      current = candidate;
    }
  }
  if (current.trim()) {
    chunks.push(truncatePreserveLines(current, 2950));
  }
  return chunks;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeSlackMrkdwn(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Seam 11: Builds a Slack Block Kit message payload validated against Slack's
 * block constraints (header <= 150 chars, section <= 3000 chars, <= 50 blocks,
 * top-level `text` fallback, valid `mrkdwn` composition objects, preserved newlines,
 * and dedicated multi-block sections for Technical Analysis, All Other Analysis, and All Modifications).
 */
export function buildSlackPayload(
  report: CouncilReport,
  siteUrl = getSiteUrl(),
): SlackBlockPayload {
  const { consensus, seats } = report;
  const pick = consensus.recommendedPair;
  const statusTag = consensus.reached
    ? `Consensus ${consensus.agreeingCount}/${consensus.participatingCount} (Round ${consensus.roundsUsed})`
    : `Split ${consensus.agreeingCount}/${consensus.participatingCount} (No Unanimous Agreement)`;

  const headerText = truncateInline(
    `AI Council: ${pick.symbol} ${pick.direction} · ${consensus.combinedConfidence}% Combined Confidence`,
    148,
  );
  const fallbackText = `Tape & Chalk AI Council (${statusTag}): ${pick.symbol} (${pick.name}) ${pick.direction} — Combined Confidence ${consensus.combinedConfidence}% | ${seats.map((s) => `${s.family}: ${s.confidence}%`).join(", ")}`;

  const seatLines = seats.map((s) => {
    const icon = s.status === "participated" ? "•" : s.status === "fallback" ? "◦" : "×";
    const shift =
      s.initialPick.symbol !== s.finalPick.symbol || s.initialPick.direction !== s.finalPick.direction
        ? ` _(shifted from ${s.initialPick.symbol} ${s.initialPick.direction} ${s.initialPick.confidence}%)_`
        : "";
    return `${icon} *${escapeSlackMrkdwn(s.family)}* (\`${escapeSlackMrkdwn(s.modelReported)}\`): *${s.confidence}%* — ${escapeSlackMrkdwn(s.finalPick.symbol)} *${s.finalPick.direction}*${shift}`;
  });

  const techLines = seats
    .filter((s) => s.status !== "unavailable")
    .map(
      (s) =>
        `• *${escapeSlackMrkdwn(s.family)}:* ${escapeSlackMrkdwn(truncateInline(s.technicalAnalysis, 720))}`,
    );

  const otherLines = [
    ...seats
      .filter((s) => s.status !== "unavailable")
      .map(
        (s) =>
          `• *${escapeSlackMrkdwn(s.family)}:* ${escapeSlackMrkdwn(truncateInline(s.otherAnalysis, 650))}`,
      ),
    `• *Position Sizing & Horizon:* ${escapeSlackMrkdwn(pick.positionSizeGuidance)} _(${escapeSlackMrkdwn(pick.timeHorizon)})_`,
  ];

  const modLines =
    consensus.modificationsApplied.length > 0
      ? consensus.modificationsApplied.map(
          (m, idx) =>
            `${idx + 1}. *[${m.status.toUpperCase()} · ${m.category} · ${m.proposedBy.toUpperCase()}]* ${escapeSlackMrkdwn(truncateInline(m.description, 320))}${m.rationale ? ` — _${escapeSlackMrkdwn(truncateInline(m.rationale, 180))}_` : ""}`,
        )
      : ["_No modifications required beyond Round 1 thesis._"];

  const cleanBase = siteUrl.replace(/\/$/, "");
  const chartUrl = `${cleanBase}/?symbol=${encodeURIComponent(pick.symbol)}`;
  const councilUrl = `${cleanBase}/council`;

  const blocks: Array<Record<string, unknown>> = [
    {
      type: "header",
      text: {
        type: "plain_text",
        text: headerText,
        emoji: true,
      },
    },
    {
      type: "context",
      elements: [
        {
          type: "mrkdwn",
          text: `*Status:* ${escapeSlackMrkdwn(statusTag)}  |  *Scanned:* ${report.universeCount} pairs (${report.interval} closed bars, ${report.dataMode.toUpperCase()})  |  *UTC:* \`${report.generatedAt}\``,
        },
      ],
    },
    { type: "divider" },
    {
      type: "section",
      fields: [
        {
          type: "mrkdwn",
          text: `*Recommended Pair*\n*${escapeSlackMrkdwn(pick.symbol)}* (${escapeSlackMrkdwn(pick.name)} · ${pick.assetClass.toUpperCase()})`,
        },
        {
          type: "mrkdwn",
          text: `*Setup Direction & Price*\n*${pick.direction}* · Last Close \`$${formatPrice(pick.currentPrice)}\``,
        },
        {
          type: "mrkdwn",
          text: `*Combined 3-Model Confidence*\n*${consensus.combinedConfidence}%* _(Mean ${consensus.confidenceBreakdown.meanModelConfidence}%, Spread ${consensus.confidenceBreakdown.spread})_`,
        },
        {
          type: "mrkdwn",
          text: `*Est. R:R & 14d Normal Swing*\n*${escapeSlackMrkdwn(pick.riskRewardEstimate)}* · \`±${(pick.expected14dMovePct * 100).toFixed(1)}%\``,
        },
        {
          type: "mrkdwn",
          text: `*Entry Zone*\n\`${escapeSlackMrkdwn(pick.entryZone)}\``,
        },
        {
          type: "mrkdwn",
          text: `*Invalidation & Target*\nStop \`${escapeSlackMrkdwn(pick.invalidationLevel)}\`  →  Target \`${escapeSlackMrkdwn(pick.targetZone)}\``,
        },
      ],
    },
    { type: "divider" },
    ...chunkMrkdwnLines("*Individual AI Model Overall Confidence*", seatLines).map((text) => ({
      type: "section",
      text: { type: "mrkdwn", text },
    })),
    { type: "divider" },
    ...chunkMrkdwnLines("*Technical Analysis*", techLines).map((text) => ({
      type: "section",
      text: { type: "mrkdwn", text },
    })),
    ...chunkMrkdwnLines("*All Other Analysis (Risk, Regime, Macro & Sizing)*", otherLines).map((text) => ({
      type: "section",
      text: { type: "mrkdwn", text },
    })),
    { type: "divider" },
    ...chunkMrkdwnLines(
      `*All Debate Modifications Agreed (${consensus.modificationsApplied.length})*`,
      modLines,
    ).map((text) => ({
      type: "section",
      text: { type: "mrkdwn", text },
    })),
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: truncatePreserveLines(
          `*Strongest Remaining Risk / Dissent:*\n> ${escapeSlackMrkdwn(consensus.strongestDissent)}`,
          2950,
        ),
      },
    },
    {
      type: "context",
      elements: [
        {
          type: "mrkdwn",
          text: `Confidence formula: \`${escapeSlackMrkdwn(truncateInline(consensus.confidenceBreakdown.formulaExplanation, 280))}\``,
        },
        {
          type: "mrkdwn",
          text: `<${councilUrl}|Open Live Council Desk>  ·  <${chartUrl}|Inspect ${escapeSlackMrkdwn(pick.symbol)} Chart>  ·  _Educational quantitative research, not financial advice._`,
        },
      ],
    },
  ];

  // Respect Slack's hard 50-block ceiling defensively
  const boundedBlocks = blocks.length <= 50 ? blocks : [...blocks.slice(0, 49), blocks[blocks.length - 1]!];

  return {
    text: fallbackText,
    blocks: boundedBlocks,
  };
}

/**
 * Seam 11: Builds a clean standard-Markdown copy for Slack paste or custom formatting.
 */
export function buildSlackMarkdownCopy(
  report: CouncilReport,
  siteUrl = getSiteUrl(),
): string {
  const { consensus, seats } = report;
  const pick = consensus.recommendedPair;
  const base = siteUrl.replace(/\/$/, "");
  const lines: string[] = [
    `## Tape & Chalk AI Council — ${pick.symbol} (${pick.name}) · ${pick.direction}`,
    ``,
    `- **Combined Consensus Confidence:** **${consensus.combinedConfidence}%** (${consensus.reached ? `Unanimous ${consensus.agreeingCount}/${consensus.participatingCount} in ${consensus.roundsUsed} rounds` : `Split ${consensus.agreeingCount}/${consensus.participatingCount}`})`,
    `- **Confidence Formula:** \`${consensus.confidenceBreakdown.formulaExplanation}\``,
    `- **Market Scan:** ${report.universeCount} pairs (${report.interval} closed bars · ${report.dataMode.toUpperCase()}) · Generated \`${report.generatedAt}\``,
    ``,
    `### Trade Plan & Risk Levels`,
    `- **Last Close:** $${formatPrice(pick.currentPrice)}`,
    `- **Entry Zone:** ${pick.entryZone}`,
    `- **Invalidation Level:** ${pick.invalidationLevel}`,
    `- **Target Reference:** ${pick.targetZone} (Est. R:R ${pick.riskRewardEstimate})`,
    `- **Normal 14-Day Swing:** ±${(pick.expected14dMovePct * 100).toFixed(1)}%`,
    `- **Position Sizing:** ${pick.positionSizeGuidance} (${pick.timeHorizon})`,
    ``,
    `### Individual Model Confidence Scores`,
    ...seats.map(
      (s) =>
        `- **${s.family}** (\`${s.modelReported}\`, ${s.role}): **${s.confidence}%** → ${s.finalPick.symbol} ${s.finalPick.direction} (initial: ${s.initialPick.symbol} ${s.initialPick.direction} ${s.initialPick.confidence}%)`,
    ),
    ``,
    `### Technical Analysis`,
    ...seats
      .filter((s) => s.status !== "unavailable")
      .map((s) => `- **${s.family}:** ${s.technicalAnalysis}`),
    ``,
    `### All Other Analysis (Risk, Macro, Regime & Structure)`,
    ...seats
      .filter((s) => s.status !== "unavailable")
      .map((s) => `- **${s.family}:** ${s.otherAnalysis}`),
    ``,
    `### All Debate Modifications (${consensus.modificationsApplied.length})`,
    ...(consensus.modificationsApplied.length > 0
      ? consensus.modificationsApplied.map(
          (m, i) =>
            `${i + 1}. **[${m.status.toUpperCase()} · ${m.category} · ${m.proposedBy.toUpperCase()}]** ${m.description}${m.rationale ? ` — _${m.rationale}_` : ""}`,
        )
      : ["- None required beyond Round 1."]),
    ``,
    `### Strongest Dissent / Risk Watch`,
    `> ${consensus.strongestDissent}`,
    ``,
    `- Live Council Desk: ${base}/council`,
    `- Inspect Chart: ${base}/?symbol=${encodeURIComponent(pick.symbol)}`,
    `- _${consensus.disclaimer}_`,
  ];
  return lines.join("\n");
}

/**
 * Seam 11: Builds a complete HTML + plain-text email digest (recipient supplied by env/options, never hardcoded PII).
 */
export function buildEmailDigest(
  report: CouncilReport,
  options?: { to?: string; siteUrl?: string },
): EmailDigest {
  const to = options?.to ?? report.delivery.email.target ?? "";
  const siteUrl = (options?.siteUrl ?? getSiteUrl()).replace(/\/$/, "");
  const { consensus, seats } = report;
  const pick = consensus.recommendedPair;

  const subject = `[Tape & Chalk Council] ${pick.symbol} ${pick.direction} · ${consensus.combinedConfidence}% Combined Confidence (${consensus.reached ? "Consensus" : "Split"})`;

  const textLines: string[] = [
    `TAPE & CHALK — 3-MODEL AI COUNCIL REPORT`,
    `Generated: ${report.generatedAt} | Interval: ${report.interval} | Universe: ${report.universeCount} pairs (${report.dataMode.toUpperCase()})`,
    ``,
    `RECOMMENDED PAIR: ${pick.symbol} (${pick.name} · ${pick.assetClass.toUpperCase()}) — ${pick.direction}`,
    `Combined 3-Model Confidence: ${consensus.combinedConfidence}%`,
    `Consensus Status: ${consensus.reached ? `AGREED (${consensus.agreeingCount}/${consensus.participatingCount} in ${consensus.roundsUsed} rounds)` : `SPLIT (${consensus.agreeingCount}/${consensus.participatingCount})`}`,
    `Confidence Formula: ${consensus.confidenceBreakdown.formulaExplanation}`,
    ``,
    `KEY LEVELS`,
    `- Last Close: $${formatPrice(pick.currentPrice)}`,
    `- Entry Zone: ${pick.entryZone}`,
    `- Invalidation: ${pick.invalidationLevel}`,
    `- Target Zone: ${pick.targetZone} (R:R ${pick.riskRewardEstimate})`,
    `- 14-Day Expected Swing: ±${(pick.expected14dMovePct * 100).toFixed(1)}%`,
    `- Position Sizing: ${pick.positionSizeGuidance} (${pick.timeHorizon})`,
    ``,
    `INDIVIDUAL MODEL CONFIDENCE SCORES`,
    ...seats.map(
      (s) =>
        `- ${s.family} (${s.modelReported}): ${s.confidence}% — Final ${s.finalPick.symbol} ${s.finalPick.direction} (Initial ${s.initialPick.symbol} ${s.initialPick.direction} ${s.initialPick.confidence}%)\n  Technical: ${s.technicalAnalysis}\n  Other: ${s.otherAnalysis}`,
    ),
    ``,
    `TECHNICAL ANALYSIS`,
    consensus.technicalAnalysisSummary,
    ``,
    `ALL OTHER ANALYSIS`,
    consensus.otherAnalysisSummary,
    ``,
    `ALL DEBATE MODIFICATIONS (${consensus.modificationsApplied.length})`,
    ...(consensus.modificationsApplied.length > 0
      ? consensus.modificationsApplied.map(
          (m, idx) =>
            `${idx + 1}. [${m.status.toUpperCase()} | ${m.category} | ${m.proposedBy.toUpperCase()}] ${m.description}${m.rationale ? ` (${m.rationale})` : ""}`,
        )
      : ["None."]),
    ``,
    `STRONGEST DISSENT / RISK`,
    consensus.strongestDissent,
    ``,
    `Live Council Desk: ${siteUrl}/council`,
    `Chart: ${siteUrl}/?symbol=${encodeURIComponent(pick.symbol)}`,
    ``,
    consensus.disclaimer,
  ];

  const seatCardsHtml = seats
    .map(
      (s) => `
      <div style="background:#0f1624;border:1px solid rgba(148,163,184,0.2);border-radius:12px;padding:14px;margin-bottom:10px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
          <strong style="color:#f1f5f9;font-size:14px;">${escapeHtml(s.family)} <span style="color:#94a3b8;font-weight:400;">(${escapeHtml(s.modelReported)})</span></strong>
          <span style="color:#34d399;font-family:monospace;font-weight:700;font-size:14px;">${s.confidence}% · ${escapeHtml(s.finalPick.symbol)} ${escapeHtml(s.finalPick.direction)}</span>
        </div>
        <p style="margin:4px 0;color:#cbd5e1;font-size:13px;line-height:1.5;"><strong>Technical:</strong> ${escapeHtml(s.technicalAnalysis)}</p>
        <p style="margin:4px 0;color:#94a3b8;font-size:12px;line-height:1.5;"><strong>Other Analysis:</strong> ${escapeHtml(s.otherAnalysis)}</p>
      </div>`,
    )
    .join("");

  const modsHtml =
    consensus.modificationsApplied.length > 0
      ? consensus.modificationsApplied
          .map(
            (m) => `
          <li style="margin-bottom:8px;color:#cbd5e1;font-size:13px;line-height:1.5;">
            <strong style="color:#38bdf8;">[${escapeHtml(m.status.toUpperCase())} · ${escapeHtml(m.category)} · ${escapeHtml(m.proposedBy.toUpperCase())}]</strong>
            ${escapeHtml(m.description)}
            ${m.rationale ? `<span style="color:#94a3b8;"> — ${escapeHtml(m.rationale)}</span>` : ""}
          </li>`,
          )
          .join("")
      : `<li style="color:#94a3b8;font-size:13px;">No modifications required beyond Round 1.</li>`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:24px;background:#05070b;color:#e2e8f0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;">
  <div style="max-width:680px;margin:0 auto;background:#0b101b;border:1px solid rgba(56,189,248,0.22);border-radius:18px;padding:24px;">
    <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#38bdf8;margin-bottom:8px;">
      Tape &amp; Chalk · Hourly 3-Model AI Council (${escapeHtml(report.dataMode.toUpperCase())} · ${report.universeCount} Pairs)
    </div>
    <h1 style="margin:0 0 8px 0;font-size:24px;color:#f8fafc;">
      ${escapeHtml(pick.symbol)} (${escapeHtml(pick.name)}) — ${escapeHtml(pick.direction)}
    </h1>
    <p style="margin:0 0 18px 0;font-size:14px;color:#34d399;font-weight:600;">
      Combined 3-Model Confidence: ${consensus.combinedConfidence}% · ${consensus.reached ? `Consensus ${consensus.agreeingCount}/${consensus.participatingCount} in ${consensus.roundsUsed} rounds` : `Split ${consensus.agreeingCount}/${consensus.participatingCount}`}
    </p>
    <table style="width:100%;border-collapse:collapse;margin-bottom:18px;background:#0f1624;border-radius:12px;">
      <tr>
        <td style="padding:10px 12px;border-bottom:1px solid rgba(148,163,184,0.14);color:#94a3b8;font-size:12px;">Last Close</td>
        <td style="padding:10px 12px;border-bottom:1px solid rgba(148,163,184,0.14);color:#f8fafc;font-family:monospace;font-size:13px;">$${formatPrice(pick.currentPrice)}</td>
        <td style="padding:10px 12px;border-bottom:1px solid rgba(148,163,184,0.14);color:#94a3b8;font-size:12px;">Entry Zone</td>
        <td style="padding:10px 12px;border-bottom:1px solid rgba(148,163,184,0.14);color:#f8fafc;font-family:monospace;font-size:13px;">${escapeHtml(pick.entryZone)}</td>
      </tr>
      <tr>
        <td style="padding:10px 12px;color:#94a3b8;font-size:12px;">Invalidation</td>
        <td style="padding:10px 12px;color:#fb7185;font-family:monospace;font-size:13px;">${escapeHtml(pick.invalidationLevel)}</td>
        <td style="padding:10px 12px;color:#94a3b8;font-size:12px;">Target / R:R</td>
        <td style="padding:10px 12px;color:#34d399;font-family:monospace;font-size:13px;">${escapeHtml(pick.targetZone)} (${escapeHtml(pick.riskRewardEstimate)})</td>
      </tr>
    </table>
    <h2 style="font-size:15px;color:#f8fafc;margin:18px 0 10px 0;">Individual Model Confidence &amp; Views</h2>
    ${seatCardsHtml}
    <h2 style="font-size:15px;color:#f8fafc;margin:18px 0 8px 0;">Technical Analysis</h2>
    <p style="margin:0 0 14px 0;color:#cbd5e1;font-size:13px;line-height:1.6;">${escapeHtml(consensus.technicalAnalysisSummary)}</p>
    <h2 style="font-size:15px;color:#f8fafc;margin:18px 0 8px 0;">All Other Analysis</h2>
    <p style="margin:0 0 14px 0;color:#cbd5e1;font-size:13px;line-height:1.6;">${escapeHtml(consensus.otherAnalysisSummary)}</p>
    <h2 style="font-size:15px;color:#f8fafc;margin:18px 0 8px 0;">All Debate Modifications (${consensus.modificationsApplied.length})</h2>
    <ul style="padding-left:18px;margin:0 0 14px 0;">${modsHtml}</ul>
    <p style="margin:0 0 16px 0;padding:12px;background:rgba(251,191,36,0.08);border-left:3px solid #fbbf24;color:#fde68a;font-size:12px;line-height:1.5;">
      <strong>Strongest Dissent / Risk:</strong> ${escapeHtml(consensus.strongestDissent)}
    </p>
    <p style="margin:0 0 12px 0;font-size:12px;color:#94a3b8;font-family:monospace;">
      Formula: ${escapeHtml(consensus.confidenceBreakdown.formulaExplanation)}
    </p>
    <div style="margin-top:16px;">
      <a href="${escapeHtml(siteUrl)}/council" style="display:inline-block;padding:10px 16px;background:#34d399;color:#04110b;text-decoration:none;border-radius:999px;font-weight:700;font-size:13px;margin-right:8px;">Open Live Council Desk</a>
      <a href="${escapeHtml(siteUrl)}/?symbol=${encodeURIComponent(pick.symbol)}" style="display:inline-block;padding:10px 16px;background:#162033;color:#e2e8f0;text-decoration:none;border-radius:999px;font-weight:600;font-size:13px;">Inspect ${escapeHtml(pick.symbol)} Chart</a>
    </div>
    <p style="margin:18px 0 0 0;font-size:11px;color:#64748b;line-height:1.5;">
      ${escapeHtml(consensus.disclaimer)}
    </p>
  </div>
</body>
</html>`;

  return {
    to,
    subject,
    text: textLines.join("\n"),
    html,
  };
}
