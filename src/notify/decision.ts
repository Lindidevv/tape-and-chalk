import type { CouncilReport } from "../quant/council";
import { distances } from "../quant/paper";
import type { MarketScanSummary } from "../quant/scanner";

export const safe = (s: string) => s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
const money = (v: number) => "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 5 });
const clip = (s: string, n: number) => {
  const clean = s.replace(/\s+/g, " ").trim();
  return safe(clean.length <= n ? clean : clean.slice(0,n).replace(/\s+\S*$/, "") + "…");
};

export const decisionStyle = `
.tc-note{box-sizing:border-box;width:8.5in;height:11in;padding:.45in .53in;background:#fcfbf7;color:#162b38;font:14px/1.36 Arial,sans-serif;position:relative;break-after:page;overflow-wrap:anywhere}
.tc-note:last-child{break-after:auto}
.tc-note header,.tc-note footer{display:flex;justify-content:space-between;font: bold 11px/1.4 Arial;letter-spacing:1.2px;text-transform:uppercase}
.tc-note h1{font: bold 32px/1.15 Georgia;margin:16px 0 6px;color:#152c3a}
.tc-note h2{font:bold 15px Arial;color:#056357;margin:13px 0 5px;border-top:1px solid #ccd8d4;padding-top:9px}
.tc-note p{font:13px/1.32 Arial;margin:4px 0}
.tc-note .levels{display:flex;background:#132e3e;color:white;margin:13px 0;padding:14px 16px;gap:18px}
.tc-note .levels div{flex:1;font:bold 15px Arial}
.tc-note small{display:block;color:#a3e5d7;font:11px Arial;text-transform:uppercase;letter-spacing:1px;margin-bottom:5px}
.tc-note footer{position:absolute;bottom:.35in;left:.53in;right:.53in;color:#526470;font-size:10px}
`;

export function decisionPage(report: CouncilReport, scan?: MarketScanSummary | null, archived = false) {
  const c = report.consensus, p = c.recommendedPair, m = p.technicalMetrics;
  const d = distances(p);
  const item = scan?.items.find(x => x.symbol === p.symbol && x.asOf === report.paperReview?.barTime);
  const side = p.direction === "LONG" ? 1 : -1;
  const evidence: string[] = [];
  const plan = report.paperReview?.plan;
  if(plan) evidence.push("EMA20 vs EMA50 on completed bars: 1h "+plan.alignment["1h"]+", 4h "+plan.alignment["4h"]+". First target net reward/risk "+plan.net.toFixed(2)+" after 0.07% each side.");
  if (m && p.direction !== "WAIT") {
    if (m.ema9 != null && m.ema21 != null)
      evidence.push(`The fast average (9 bars, ${money(m.ema9)}) was ${m.ema9 > m.ema21 ? "above" : m.ema9 < m.ema21 ? "below" : "equal to"} the slow average (21 bars, ${money(m.ema21)}). This ${side * (m.ema9 - m.ema21) > 0 ? "supported" : "did not support"} the direction.`);
    if (m.vwap != null)
      evidence.push(`The close of ${money(p.currentPrice)} was ${p.currentPrice > m.vwap ? "above" : p.currentPrice < m.vwap ? "below" : "at"} the volume-weighted session price of ${money(m.vwap)}, ${side * (p.currentPrice - m.vwap) > 0 ? "consistent with" : "weakening"} the case.`);
  }
  const votes = report.seats.map(s => safe(s.family) + " · " + (s.status === "unavailable" ? "unavailable" : safe(s.finalPick.symbol + " " + s.finalPick.direction) + (s.signedOff ? "" : " (unsigned)"))).join(" &nbsp; / &nbsp; ");
  const basis = report.seats.find(s => s.finalPick.symbol === p.symbol && s.finalPick.direction === p.direction && s.technicalAnalysis);
  const risk = d ? `At midpoint ${money(d.mid)}, the distance to the stop is ${money(d.risk)} per unit${m?.atr14 && m.atr14 > 0 ? " (" + (d.risk/m.atr14).toFixed(2) + " × the 14-bar average true range)" : ""}. The nearest target at ${money(d.first)} offers ${money(d.reward)}. Dividing reward by risk gives ${d.ratio.toFixed(2)}R before fees and slippage. A different fill changes this ratio.` : "The recorded levels do not support a valid risk calculation across the entire entry zone. Skip this plan.";
  return `<section class="tc-note">
<header><span>Tape &amp; Chalk &nbsp; / &nbsp; ${archived || report.runId.startsWith("test-") ? "Historical alert" : "Paper research"}</span><span>${safe(report.generatedAt.slice(0,16).replace("T"," "))} UTC · ${safe(report.interval)}</span></header>
<h1>${safe(p.symbol)} &nbsp; / &nbsp; ${safe(p.direction)} · Decision review</h1>
<p>${c.reached ? "Recorded agreement" : "Split vote"} · ${votes}</p>
<div class="levels">${[["Entry zone",p.entryZone],["Invalidation",p.invalidationLevel],["Target zone",p.targetZone]].map(([k,v]) => `<div><small>${k}</small>${clip(v!,48)}</div>`).join("")}</div>
<h2>01 &nbsp; What the market showed</h2>
<p>${safe(evidence.join(" ") || "This report has no saved indicator snapshot. Only the original council commentary is available.")}</p>
${item ? `<p>${safe(item.provider)} · Bar ${safe(item.asOf)} · ${safe(scan!.items.map(x=>x.symbol+" "+x.bias+" "+x.opportunityScore+"/100").join("  /  "))}</p>` : ""}
<h2>02 &nbsp; Why the council considered this setup</h2>
${!archived && report.paperReview ? `<p><b>${report.paperReview.blocked ? "Withheld · "+safe(report.paperReview.blocked) : "Paper criteria met"}</b> · Three original models must sign off on the scanner direction with overlapping entries. The shared range sets midpoint entry. The median stop and nearest consensus target define a single exit.</p>` : ""}
<p>${basis ? "<b>"+safe(basis.family)+"</b> · " : ""}${clip(basis?.technicalAnalysis || c.technicalAnalysisSummary || "No explanation saved.",360)}</p>
<h2>03 &nbsp; What had to happen before entry</h2>
<p>${clip(p.executionTrigger || "No separate trigger was saved. The entry zone alone cannot establish whether an order filled.",410)}</p>
<h2>04 &nbsp; How the risk compares with the first target</h2>
<p>${safe(risk)}</p>
<h2>05 &nbsp; What could invalidate the idea</h2>
<p>${clip(c.strongestDissent || "No separate objection recorded.",230)}</p>
<p><b>Time limit</b> &nbsp; ${clip(p.timeStopRule || p.timeHorizon || "Not recorded",150)}</p>
<footer><span>${safe(report.runId)}</span><span>Conditional setup · No fill or profit assumed</span></footer>
</section>`;
}
