import fs from "node:fs";
import path from "node:path";
import { resolveInstrument } from "../src/data/fixtures";
import { readPerformance } from "../src/data/performance";
import { dispatchCouncilNotifications } from "../src/notify/dispatch";
import { renderCouncilVisualArtifacts } from "../src/notify/pdf-report";
import { analyzeMarket } from "../src/quant/engine";
import { scoreCandidate } from "../src/quant/scanner";
import type { CouncilReport } from "../src/quant/council";

async function preview() {
  process.loadEnvFile(".env.local");
  const row=(await readPerformance())?.rows.find(r=>r.legacy && r.netR!==undefined);
  if(!row || !/^council-[0-9T-]+$/.test(row.id)) throw Error("Need an archived, resolved replay");
  const report:CouncilReport=JSON.parse(fs.readFileSync("data/council/history/"+row.id+".json","utf8"));
  report.runId="test-"+row.id;
  report.dataMode="cached";
  const p=report.consensus.recommendedPair;
  const end=Math.floor(Date.parse(report.generatedAt)/3600000)*3600000-1;
  if(report.interval!=="1h") throw Error("Preview requires hourly archive");
  const url="https://data-api.binance.vision/api/v3/klines?symbol="+row.symbol.replace("-USD","USDT")+"&interval=1h&limit=220&endTime="+end;
  const res=await fetch(url,{signal:AbortSignal.timeout(15000)});
  if(!res.ok) throw Error("Historical prices unavailable");
  const bars=(await res.json() as number[][]).map(([t,o,h,l,c,v])=>({
    timestamp:Number(t),open:Number(o),high:Number(h),low:Number(l),close:Number(c),volume:Number(v)
  }));
  if(bars.at(-1)?.close!==p.currentPrice) throw Error("Chart does not match archived price");
  const snapshot=analyzeMarket({instrument:resolveInstrument(row.symbol),interval:report.interval,bars,
    source:{provider:"Binance historical replay",mode:"cached",fetchedAt:new Date().toISOString(),stale:true}});
  const m=scoreCandidate(snapshot);
  const outcome="TEST ONLY · Historical replay · "+row.state.toUpperCase()+" ("+row.netR!.toFixed(2)+"R net). Simulated midpoint entry within 2h, first target or stop touch, 6h maximum hold. No actual trade.";
  p.technicalMetrics=m;
  p.executionTrigger=outcome+" Indicators reconstructed from completed bars at the original alert. "+(p.executionTrigger??"");
  p.beginnerTakeaway=outcome;
  const siteUrl="https://tape-and-chalk.vercel.app";
  const outputDir=path.resolve("data/council/tmp/test-preview");
  const visual=await renderCouncilVisualArtifacts({report,snapshot,outputDir,siteUrl});
  if(!visual.ok || !visual.pdfPath) throw Error(visual.error??"No PDF");
  console.log(visual.pdfPath,outcome);
  if(!process.argv.includes("--send")) return;
  const receipt=path.join(outputDir,report.runId+".receipt");
  if(fs.existsSync(receipt)) throw Error("Already sent");
  const delivery=await dispatchCouncilNotifications(report,{pdfPath:visual.pdfPath,siteUrl,emailTarget:""});
  const slack=delivery.slack;
  if(slack.status==="sent") fs.writeFileSync(receipt,JSON.stringify(slack));
  console.log(slack.status,"PDF confirmed",slack.pdfUploaded,slack.pdfFileId);
  if(!slack.pdfUploaded || slack.status!=="sent") throw Error(slack.error??"Slack did not confirm delivery");
}
preview().catch(e=>{console.error(e.message);process.exitCode=1;});
