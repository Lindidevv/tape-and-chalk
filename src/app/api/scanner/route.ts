import { NextRequest, NextResponse } from "next/server";
import { WATCHLIST } from "@/data/fixtures";
import { scanMarketUniverse } from "@/data/scanner-loader";
import { parseInterval } from "@/lib/interval";
import type { AssetClass } from "@/quant/types";

export const dynamic = "force-dynamic";

const ALLOWED_CATEGORIES = new Set(["all", "crypto", "equity", "etf"]);

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const interval = parseInterval(searchParams.get("interval"), "1d");
  const rawCategory = searchParams.get("category") || "all";
  const category = (ALLOWED_CATEGORIES.has(rawCategory) ? rawCategory : "all") as
    | "all"
    | AssetClass;
  const forceFixture = searchParams.get("fixture") === "1";
  const bypassCache = searchParams.get("refresh") === "1";

  // Allow appending custom tickers alongside the 24-pair universe (capped at 32 total)
  const extraRaw = searchParams.get("extra") || "";
  const extraSymbols = extraRaw
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s) => /^[A-Z0-9.-]{1,16}$/.test(s))
    .slice(0, 8);

  const symbols =
    extraSymbols.length > 0
      ? [
          ...WATCHLIST.filter((w) => category === "all" || w.assetClass === category).map(
            (w) => w.symbol,
          ),
          ...extraSymbols,
        ]
      : undefined;

  try {
    const { summary } = await scanMarketUniverse({
      interval,
      category,
      symbols,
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
