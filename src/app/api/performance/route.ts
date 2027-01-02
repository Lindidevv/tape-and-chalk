import { aggregate } from "@/quant/attribution";
import { stats } from "@/quant/performance";
import { readPerformance } from "@/data/performance";

export const dynamic = "force-dynamic";

export async function GET() {
  const ledger = await readPerformance().catch(() => null);
  if (!ledger) return Response.json({error:"Paper results unavailable"},{status:503});
  // Keep the raw alert levels, run IDs and Slack metadata off the public dashboard.
  return Response.json({
    updated:ledger.updated,
    comparisons:aggregate(ledger.forecasts??[]),blocks:ledger.blocks??{},
    shadows:{...stats(ledger.shadows??[]),count:ledger.shadows?.length??0},
    rows:ledger.rows.map(({symbol,start,direction,state,legacy,netR}) =>
      ({symbol,start,direction,state,legacy,netR}))
  },{headers:{"Cache-Control":"no-store"}});
}
