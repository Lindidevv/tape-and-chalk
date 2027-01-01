import { PAPER_PAIRS } from "../quant/paper";
import fs from "node:fs";
import path from "node:path";
import { getSiteUrl } from "../lib/site-url";
import { buildEmailDigest, buildSlackMarkdownCopy, buildSlackPayload } from "../notify/formatters";
import type { CouncilReport } from "../quant/council";

const COUNCIL_DIR = path.join(process.cwd(), "data", "council");
const LATEST_JSON_PATH = path.join(COUNCIL_DIR, "latest.json");
const LATEST_SLACK_JSON_PATH = path.join(COUNCIL_DIR, "latest-slack.json");
const LATEST_SLACK_MD_PATH = path.join(COUNCIL_DIR, "latest-slack.md");
const LATEST_EMAIL_HTML_PATH = path.join(COUNCIL_DIR, "latest-email.html");

export function readLatestCouncilReport(): CouncilReport | null {
  try {
    if (!fs.existsSync(LATEST_JSON_PATH)) return null;
    const raw = fs.readFileSync(LATEST_JSON_PATH, "utf8");
    return JSON.parse(raw) as CouncilReport;
  } catch {
    return null;
  }
}

export function readDeskReport() {
  const report = readLatestCouncilReport();
  return report && report.paperReview && !report.paperReview.blocked &&
    report.delivery.slack.status === "sent" && PAPER_PAIRS.includes(report.consensus.recommendedPair.symbol)
    ? report : null;
}

export function saveCouncilArtifacts(
  report: CouncilReport,
  siteUrl = getSiteUrl(),
): {
  jsonPath: string;
  slackJsonPath: string;
  slackMdPath: string;
  emailHtmlPath: string;
  historyPath: string;
} {
  const historyDir = path.join(COUNCIL_DIR, "history");
  fs.mkdirSync(historyDir, { recursive: true });

  const slackPayload = buildSlackPayload(report, siteUrl);
  const slackMd = buildSlackMarkdownCopy(report, siteUrl);
  const emailDigest = buildEmailDigest(report, { siteUrl });

  fs.writeFileSync(LATEST_JSON_PATH, JSON.stringify(report, null, 2) + "\n", "utf8");
  fs.writeFileSync(LATEST_SLACK_JSON_PATH, JSON.stringify(slackPayload, null, 2) + "\n", "utf8");
  fs.writeFileSync(LATEST_SLACK_MD_PATH, slackMd + "\n", "utf8");
  fs.writeFileSync(LATEST_EMAIL_HTML_PATH, emailDigest.html + "\n", "utf8");

  const safeRunId = report.runId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const historyPath = path.join(historyDir, `${safeRunId}.json`);
  fs.writeFileSync(historyPath, JSON.stringify(report, null, 2) + "\n", "utf8");

  return {
    jsonPath: LATEST_JSON_PATH,
    slackJsonPath: LATEST_SLACK_JSON_PATH,
    slackMdPath: LATEST_SLACK_MD_PATH,
    emailHtmlPath: LATEST_EMAIL_HTML_PATH,
    historyPath,
  };
}
