import { NextRequest, NextResponse } from "next/server";
import { PAPER_PAIRS } from "@/quant/paper";
import { scanMarketUniverse } from "@/data/scanner-loader";
import { parseInterval } from "@/lib/interval";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const interval = parseInterval(searchParams.get("interval"), "15m");
  const forceFixture = searchParams.get("fixture") === "1";
  const bypassCache = searchParams.get("refresh") === "1";

  try {
    const { summary } = await scanMarketUniverse({
      interval,
      symbols: [...PAPER_PAIRS],
      forceFixture,
      bypassCache,
    });
    return NextResponse.json(summary, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Multi-pair market scan failed" },
      { status: 500 },
    );
  }
}
