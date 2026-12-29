import type { Metadata } from "next";
import { CouncilDesk } from "@/components/CouncilDesk";
import { readLatestCouncilReport } from "@/data/council-store";
import { scanMarketUniverse } from "@/data/scanner-loader";
import { parseInterval } from "@/lib/interval";
import { getSiteUrl } from "@/lib/site-url";
import { buildEmailDigest, buildSlackMarkdownCopy, buildSlackPayload } from "@/notify/formatters";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AI Council & 24-Pair Scanner",
  description:
    "Live 24-pair stock & crypto hourly scanner paired with the 3-model Gemini, Claude Opus 5.6, and GPT-6.3 Astra trading council debate.",
};

export default async function CouncilPage({
  searchParams,
}: {
  searchParams: Promise<{ interval?: string; fixture?: string }>;
}) {
  const params = await searchParams;
  const interval = parseInterval(params.interval, "1d");
  const forceFixture = params.fixture === "1";

  const [{ summary }, rawReport] = await Promise.all([
    scanMarketUniverse({ interval, forceFixture }),
    Promise.resolve(readLatestCouncilReport()),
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
