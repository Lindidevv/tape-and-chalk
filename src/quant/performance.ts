import type { CouncilReport } from "./council";
import { distances, PAPER_PAIRS } from "./paper";

export const MINUTE = 60000;
export const SIDE_COST = 0.0007; // 5 bps fees + 2 bps slippage per side
export interface Candle { time:number; open:number; high:number; low:number; close:number }
export type Signal = {
  id:string; symbol:string; direction:"LONG"|"SHORT"; start:number; legacy:boolean; swing?:boolean;
  review?:"approved"|"veto"|"example"; barClose?:number;
  entry:number; stop:number; target:number;
};
export interface Result extends Signal {
  state:"pending"|"open"|"expired"|"cancelled"|"target"|"stop"|"timeout"|"ambiguous"|"missing";
  filled?:number; end?:number; exit?:number; netR?:number;
}
export function signal(r:CouncilReport):Signal|null {
  const p=r.consensus.recommendedPair, d=distances(p);
  const plan=r.paperReview?.plan;
  const sent=Date.parse(r.delivery.slack.deliveredAt || "");
  if (!d || !Number.isFinite(sent) || r.dataMode!=="live" || !PAPER_PAIRS.includes(p.symbol) ||
      r.delivery.slack.status!=="sent" || r.paperReview?.blocked || r.runId.startsWith("test-") ||
      p.direction==="WAIT") return null;
  return {id:r.runId,symbol:p.symbol,direction:p.direction,start:Math.ceil(sent/MINUTE)*MINUTE,
    legacy:!r.paperReview,...(plan?.version===2?{swing:true}:{}),entry:plan?.entry??d.mid,stop:plan?.stop??d.stop,target:plan?.target??d.first};
}

// Fixed benchmark. Free-text triggers, scale-outs and manual fills cannot be inferred from bars.
export function replay(s:Signal,bars:Candle[],now:number,funding:{time:number;amount:number}[]=[]):Result {
  const dir=s.direction==="LONG"?1:-1;
  const byTime=new Map(bars.map(b=>[b.time,b]));
  const result:Result={...s,state:"pending"};
  // A level breached while waiting for a verdict makes the setup ineligible.
  if(s.review && s.barClose!==undefined){
    for(let t=s.barClose;t<s.start;t+=MINUTE){
      const b=byTime.get(t);
      if(!b||!(b.low>0&&b.high>=b.low)) return {...result,state:"missing"};
      if(b.low<=Math.min(s.stop,s.target)||b.high>=Math.max(s.stop,s.target))
        return {...result,state:"cancelled",end:t+MINUTE};
    }
  }
  for(let t=s.start; t+MINUTE<=now; t+=MINUTE) {
    const b=byTime.get(t);
    if(!b || ![b.open,b.high,b.low,b.close].every(x=>Number.isFinite(x)&&x>0) ||
        b.low>Math.min(b.open,b.close) || b.high<Math.max(b.open,b.close)) return {...result,state:"missing"};
    const stop=dir===1?b.low<=s.stop:b.high>=s.stop;
    const target=dir===1?b.high>=s.target:b.low<=s.target;
    const end=t+MINUTE;
    if(result.filled===undefined) {
      if(dir*(b.open-s.target)>=0 || dir*(b.open-s.stop)<=0) return {...result,state:"cancelled",end};
      const touch=b.low<=s.entry && b.high>=s.entry;
      if(!touch) {
        if(target||stop) return {...result,state:"cancelled",end};
        if(end>=s.start+120*MINUTE) return {...result,state:"expired",end};
        continue;
      }
      if((target||stop) && b.open!==s.entry) return {...result,state:"ambiguous",end};
      result.state="open";
      result.filled=t;
    }
    if(stop&&target&&!s.swing) return {...result,state:"ambiguous",end};
    if(!stop&&!target&&end<result.filled+(s.swing?7200:360)*MINUTE) continue;
    const exit=stop?(dir*(b.open-s.stop)<0?b.open:s.stop):target?s.target:b.close;
    const carry=funding.filter(f=>f.time>result.filled! && f.time<=t).reduce((v,f)=>v+f.amount,0);
    const netR=(dir*(exit-s.entry-carry)-SIDE_COST*(s.entry+exit))/Math.abs(s.entry-s.stop);
    return {...result,state:stop?"stop":target?"target":"timeout",end,exit,netR};
  }
  return result;
}

export function stats(rows:Pick<Result,"netR">[]) {
  const closed=rows.flatMap(r=>r.netR===undefined?[]:[r.netR]);
  const total=closed.reduce((a,b)=>a+b,0);
  return {closed:closed.length, wins:closed.filter(r=>r>0).length, total,
    mean:closed.length?total/closed.length:null};
}
export interface Ledger {
  updated:string; rows:Result[];
  forecasts?:import("./attribution").Forecast[];
  shadows?:Result[];
  blocks?:Record<string,number>;
}
