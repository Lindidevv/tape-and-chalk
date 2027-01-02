import type { CouncilReport } from "./council";
import { MINUTE, SIDE_COST, type Candle } from "./performance";
import { PAPER_PAIRS } from "./paper";
import { ema } from "./gs-indicators";

export type Forecast={id:string; source:string; swing?:boolean; symbol:string; start:number; sign:number; reason?:string;
  net?:number; benchmark?:number; correct?:boolean; market?:number};
export function forecasts(report:CouncilReport):Forecast[] {
  if(report.dataMode!=="live" || !report.paperReview || report.runId.startsWith("test-")) return [];
  const sent=report.delivery.slack.status==="sent";
  const start=Math.ceil(Date.parse((sent && report.delivery.slack.deliveredAt)||report.generatedAt)/MINUTE)*MINUTE;
  if(!Number.isFinite(start)) return [];
  const rows:Forecast[]=[];
  function add(source:string,pick:{symbol:string;direction:string},reason?:string) {
    if(!PAPER_PAIRS.includes(pick.symbol)||!["LONG","SHORT"].includes(pick.direction)) return;
    rows.push({id:report.runId+"/"+source,source,start,swing:report.paperReview?.plan?.version===2,symbol:pick.symbol,sign:pick.direction==="LONG"?1:-1,reason});
  }
  for(const seat of report.seats)
    if(seat.status==="participated" && seat.initialPick) add(seat.seatId,seat.initialPick);
  if(sent) add("council",report.consensus.recommendedPair);
  else if((report.paperReview.plan?.version===2 || report.consensus.reached) && report.paperReview.blocked) add("rejected",report.consensus.recommendedPair,report.paperReview.blocked);
  return rows;
}

// All first-round picks use the same clock as the final verdict, including losing votes.
// Evaluate direction independently of fill. The baseline only sees prices BEFORE the start.
export function scoreForecast(row:Forecast,bars:Candle[],now:number):Forecast {
  if(now<row.start+60*MINUTE) return row;
  const window=bars.filter(b=>b.time>=row.start-100*MINUTE && b.time<row.start+60*MINUTE);
  if(window.length!==160 || window.some((b,i)=>b.time!==row.start+(i-100)*MINUTE ||
    !(b.open>0 && b.close>0))) return row;
  const history=window.slice(0,100).map(b=>b.close);
  const bias=Math.sign(ema(history,20).at(-1)!-ema(history,50).at(-1)!);
  const ratio=window[159]!.close/window[100]!.open;
  const net=(side:number)=>side===0?0:side*(ratio-1)-SIDE_COST*(1+ratio);
  return {...row,net:net(row.sign),benchmark:net(bias),market:net(1),correct:row.sign*(ratio-1)>0};
}

export function aggregate(rows:Forecast[]) {
  return ["gemini","claude","codex","council","rejected"].map(source=>{
    const picks=rows.filter(x=>x.source===source);
    const done=picks.filter(x=>x.net!==undefined);
    const avg=(key:"net"|"benchmark"|"market")=>done.length?
      done.reduce((a,x)=>a+x[key]!,0)*10000/done.length:null;
    return {source,count:done.length,pending:picks.length-done.length,
      hits:done.filter(x=>x.correct).length,profitable:done.filter(x=>x.net!>0).length,
      meanBps:avg("net"),emaBps:avg("benchmark"),longBps:avg("market")};
  });
}
