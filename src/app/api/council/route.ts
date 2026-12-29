import { NextResponse } from "next/server";
import { readLatestCouncilReport } from "@/data/council-store";
import { getSiteUrl } from "@/lib/site-url";
import { buildEmailDigest, buildSlackMarkdownCopy, buildSlackPayload } from "@/notify/formatters";
import type { CouncilReport } from "@/quant/council";

export const dynamic = "force-dynamic";

function sanitizeReportForPublic(report: CouncilReport): CouncilReport {
  return {
    ...report,
    delivery: {
      ...report.delivery,
      email: {
        ...report.delivery.email,
        target: report.delivery.email.target ? "configured" : "",
      },
    },
  };
}

export async function GET() {
  const rawReport = readLatestCouncilReport();
  if (!rawReport) {
    return NextResponse.json(
      {
        report: null,
        slackPayload: null,
        slackMarkdown: null,
        emailText: null,
        emailSubject: null,
        message: "No council debate report found yet. Run `npm run council` locally to generate one.",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const report = sanitizeReportForPublic(rawReport);
  const siteUrl = getSiteUrl();
  const slackPayload = buildSlackPayload(report, siteUrl);
  const slackMarkdown = buildSlackMarkdownCopy(report, siteUrl);
  const emailDigest = buildEmailDigest(report, { to: "", siteUrl });

  return NextResponse.json(
    {
      report,
      slackPayload,
      slackMarkdown,
      emailText: emailDigest.text,
      emailSubject: emailDigest.subject,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
