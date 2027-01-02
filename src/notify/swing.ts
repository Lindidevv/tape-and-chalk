import type { Setup } from "../quant/swing";
import type { CouncilReport } from "../quant/council";
import { safe } from "./decision";

const price=(v:number)=>"$"+Number(v.toFixed(8));
export function ticket(s:Setup){
  return "*4H PAPER · "+s.symbol.replace("-USD","USDT")+" PERP · "+s.direction+"*\n"+
    s.rule+" · Gemini, Claude and Codex approved\nEntry "+price(s.plan.entry)+" · Stop "+price(s.plan.stop)+" · Target "+price(s.plan.target)+
    "\n"+s.plan.net.toFixed(2)+" reward/risk after trading costs, before funding. Entry touch within 2h of delivery, hold up to 5 days. Cancel if either exit trades first.";
}

export function swingPdf(s:Setup,report:CouncilReport){
  const p=s.plan;
  const min=Math.min(...s.recent),range=Math.max(...s.recent)-min||1;
  const line=s.recent.map((v,i)=>[i*60,76-68*(v-min)/range].join(",")).join(" ");
  return `<!DOCTYPE html><meta charset="utf-8"><style>
  @page{size:A4;margin:15mm}body{font:14px/1.5 Arial,sans-serif;color:#132c38;margin:0;print-color-adjust:exact;-webkit-print-color-adjust:exact}
  h1{font-size:32px;line-height:1.15;margin:10px 0}h2{font-size:18px;margin:20px 0 6px}
  header,b{color:#106854}header{font-weight:bold;letter-spacing:1px}section{display:flex;margin:16px 0;background:#123544;color:white;padding:14px}
  section div{flex:1}strong{display:block;font-size:21px}article{padding:9px 0;border-top:1px solid #abc;break-inside:avoid;overflow-wrap:anywhere}
  footer{font-size:12px;margin-top:14px;color:#516573}svg{width:100%;height:74px}</style>
  <header>TAPE &amp; CHALK &nbsp; / &nbsp; 4H PAPER REVIEW &nbsp; / &nbsp; ${new Date(s.closeAt).toISOString().slice(0,16).replace("T"," ")} UTC</header>
  <h1>${s.symbol.replace("-USD","USDT")} perpetual · ${s.direction}</h1>
  Binance USD-M · ${s.rule} · ${report.paperReview?.blocked?"REJECTED":"3 of 3 approved"}
  <section>${[["Entry",p.entry],["Stop",p.stop],["Target",p.target]].map(([k,v])=>"<div>"+k+"<strong>"+price(Number(v))+"</strong></div>").join("")}</section>
  <h2>What triggered the review</h2>${s.reason} The 20-period EMA was ${s.direction==="LONG"?"above":"below"} the 50-period EMA on both the hourly and four-hour charts.
  <svg viewBox="-4 0 668 86"><polyline points="${line}" stroke="#10765e" stroke-width="3" fill="none"/></svg>
  Last 12 completed 4h closes · ${price(s.recent[0]!)} to ${price(s.last)}
  <h2>How the levels were set</h2>
  Reference entry at the next bar open. Stop distance is twice 14-period ATR (${price(s.atr)}). The target is twice that risk.
  Estimated reward/risk is ${p.net.toFixed(2)} after 0.05% fees and 0.02% slippage per side, before variable funding.
  <h2>Independent reviews</h2>${report.seats.map(r=>`<article><b>${r.family} · ${r.signedOff?"Approved":"No approval"}</b> &nbsp; ${safe(r.technicalAnalysis)}<br>Risk · ${safe(r.otherAnalysis)}</article>`).join("")}
  <h2>Paper execution</h2>
  Starting at the first full minute after Slack delivery, require an entry touch within two hours. Cancel if an exit trades first. Skip ambiguous entries. Exit fully on stop or target touch, or after five days. Stop takes priority on tied exits. Funding is included in the tracker.
  <footer>Research only · No orders placed. Backtest sizing capped planned risk at 0.5% of equity and exposure at 1×. Actual fills, funding and losses may differ. Generated ${report.generatedAt}.</footer>`;
}
