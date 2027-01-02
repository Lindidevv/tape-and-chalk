import type { Bar } from "./types";
import { trend, validation, type Plan } from "./discipline";
import { MINUTE, SIDE_COST } from "./performance";

export const HOUR=60*MINUTE, PERIOD=4*HOUR;
export const rules:Record<string,string>={"BTC-USD":"7-day momentum","LINK-USD":"7-day momentum","SOL-USD":"20-bar channel breakout"};
export type Setup={symbol:string;direction:"LONG"|"SHORT";closeAt:number;rule:string;reason:string;
  atr:number;last:number;plan:Plan;recent:number[]};

export function setup(symbol:string,hour:Bar[],four:Bar[],closeAt:number,entry:number):Setup|undefined {
  if(!Object.hasOwn(rules,symbol)||closeAt%PERIOD||!(entry>0&&Number.isFinite(entry))) return;
  const bars=four.filter(b=>b.timestamp+PERIOD<=closeAt);
  if(bars.length<150 || bars.some((b,i)=>b.timestamp!==closeAt-(bars.length-i)*PERIOD ||
    ![b.low,b.high,b.open,b.close].every(v=>Number.isFinite(v)&&v>0)||
    b.low>Math.min(b.open,b.close)||b.high<Math.max(b.open,b.close))) return;
  const last=bars.at(-1)!.close;
  let side=0,reason="";
  if(symbol==="SOL-USD"){
    const prior=bars.slice(-21,-1);
    const hi=Math.max(...prior.map(b=>b.high)),lo=Math.min(...prior.map(b=>b.low));
    side=last>hi?1:last<lo?-1:0;
    reason="Close "+last+" broke the prior 20 completed bars’ "+(side>0?"high of "+hi:"low of "+lo)+".";
  } else {
    const previous=bars.at(-2)!.close/bars.at(-44)!.close-1;
    const current=last/bars.at(-43)!.close-1;
    side=previous<=0&&current>0?1:previous>=0&&current<0?-1:0;
    reason="Seven-day return crossed zero from "+(previous*100).toFixed(3)+"% to "+(current*100).toFixed(3)+"%.";
  }
  if(!side) return;
  const direction=side===1?"LONG":"SHORT";
  const alignment={"1h":trend(hour,1,closeAt),"4h":trend(bars,4,closeAt)};
  let atr=0;
  bars.forEach((b,i)=>{
    const prev=bars[i-1]?.close??b.close;
    const tr=Math.max(b.high-b.low,Math.abs(b.high-prev),Math.abs(b.low-prev));
    atr=i?atr+(tr-atr)/14:tr;
  });
  const risk=2*atr,stop=entry-side*risk,target=entry+side*2*risk;
  const net=(2*risk-SIDE_COST*(target+entry))/(risk+SIDE_COST*(stop+entry));
  const plan:Plan={entry,stop,target,net,alignment,version:2};
  if(risk<=0||Math.min(stop,target)<=0||validation(plan,direction,false)) return;
  return {symbol,direction,rule:rules[symbol]!,reason,atr,last,closeAt,plan,recent:bars.slice(-12).map(b=>b.close)};
}

export function stillValid(s:Setup,bars:Bar[],now:number){
  const sign=s.direction==="LONG"?1:-1;
  return rules[s.symbol]===s.rule && now>=s.closeAt && now<s.closeAt+15*MINUTE &&
    bars.length===1+Math.floor((now-s.closeAt)/MINUTE) && bars[0]?.open===s.plan.entry &&
    bars.every((b,i)=>b.timestamp===s.closeAt+i*MINUTE &&
      b.low>Math.min(s.plan.stop,s.plan.target)&&b.high<Math.max(s.plan.stop,s.plan.target)
      && b.high>=b.low && sign*(s.plan.entry-s.plan.stop)>0);
}

export function parseReview(raw:string,s:Setup) {
  const value=JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*/i,"").replace(/\s*\x60{3}$/,""));
  if(!Array.isArray(value)) throw Error("Expected review array");
  const matches=value.filter(r=>r.symbol===s.symbol);
  const r=matches[0];
  if(matches.length!==1||r.direction!==s.direction||typeof r.approve!=="boolean"||
    !Number.isFinite(r.confidence)||r.confidence<0||r.confidence>100||
    ![r.reason,r.risk].every(t=>typeof t==="string"&&t.trim().length>0&&t.length<=400))
    throw Error("Invalid review");
  return r as {approve:boolean;confidence:number;reason:string;risk:string};
}
