import { PAPER_PAIRS } from "@/quant/paper";
import type { Metadata } from "next";
import { CouncilDesk } from "@/components/CouncilDesk";
import { readDeskReport } from "@/data/council-store";
import { scanMarketUniverse } from "@/data/scanner-loader";
import { parseInterval } from "@/lib/interval";
import { getSiteUrl } from "@/lib/site-url";
import { buildEmailDigest, buildSlackMarkdownCopy, buildSlackPayload } from "@/notify/formatters";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AI Council & Four-Pair Scanner",
  description:
    "BTC, ETH, SOL and LINK paper scanner paired with the 3-model Gemini, Claude Opus 5.6, and GPT-6.3 Astra trading council debate.",
};

export default async function CouncilPage({
  searchParams,
}: {
  searchParams: Promise<{ interval?: string; fixture?: string }>;
}) {
  const params = await searchParams;
  const interval = parseInterval(params.interval, "15m");
  const forceFixture = params.fixture === "1";

  const [{ summary }, rawReport] = await Promise.all([
    scanMarketUniverse({ interval, forceFixture, symbols: [...PAPER_PAIRS] }),
    Promise.resolve(readDeskReport()),
  ]);

  const latestReport = rawReport
    ? {
        ...rawReport,
        delivery: {
          ...rawReport.delivery,
          email: {
            ...rawReport.delivery.email,
            target: rawReport.delivery.email.target ? "configured" : "",
          },
        },
      }
    : null;

  const siteUrl = getSiteUrl();
  const slackMarkdown = latestReport ? buildSlackMarkdownCopy(latestReport, siteUrl) : null;
  const slackJson = latestReport
    ? JSON.stringify(buildSlackPayload(latestReport, siteUrl), null, 2)
    : null;
  const emailText = latestReport ? buildEmailDigest(latestReport, { to: "", siteUrl }).text : null;

  return (
    <CouncilDesk
      initialScan={summary}
      initialReport={latestReport}
      initialSlackMarkdown={slackMarkdown}
      initialSlackJson={slackJson}
      initialEmailText={emailText}
    />
  );
}
