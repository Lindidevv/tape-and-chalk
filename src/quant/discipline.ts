import { ema } from "./gs-indicators";
import { distances } from "./paper";
import type { CouncilReport } from "./council";
import type { TradeDirection } from "./scanner";
import { SIDE_COST, MINUTE, type Result } from "./performance";
import type { Bar } from "./types";

export const MIN_NET = 1.8;
export type Alignment = { "1h": TradeDirection; "4h": TradeDirection };
export type Plan = { entry:number; stop:number; target:number; net:number; alignment:Alignment; version:1|2 };

export function trend(bars:Bar[], hours:number, now:number):TradeDirection {
  const step=hours*60*MINUTE;
  const completed=bars.filter(b=>b.timestamp+step<=now).slice(-200);
  if(completed.length<100 || now-completed.at(-1)!.timestamp>=step*2 ||
      completed.some((b,i)=>!Number.isFinite(b.close)||b.close<=0||(i>0&&b.timestamp-completed[i-1]!.timestamp!==step))) return "WAIT";
  const prices=completed.map(b=>b.close);
  const fast=ema(prices,20).at(-1), slow=ema(prices,50).at(-1);
  if(!fast||!slow||fast===slow) return "WAIT";
  return fast>slow?"LONG":"SHORT";
}

export function active(rows:Result[],symbol:string,now:number) {
  return rows.some(r=>r.symbol===symbol && r.end===undefined && now<r.start+(r.swing?7320:480)*MINUTE);
}

export function planFor(p:CouncilReport["consensus"]["recommendedPair"],alignment:Alignment):Plan|undefined {
  const d=distances(p);
  if(!d) return;
  const loss=d.risk+SIDE_COST*(d.mid+d.stop);
  const gain=d.reward-SIDE_COST*(d.mid+d.first);
  return {entry:d.mid,stop:d.stop,target:d.first,net:gain/loss,alignment,version:1};
}

export function validation(plan:Plan|undefined,direction:TradeDirection,busy:boolean) {
  if(!plan || !Number.isFinite(plan.net) || plan.net<MIN_NET) return "Net reward below 1.8 times risk";
  if(busy) return "Another alert is pending or open for this pair";
  if(direction==="WAIT" || plan.alignment["1h"]!==direction || plan.alignment["4h"]!==direction)
    return "1h and 4h trends do not both confirm the direction";
  return null;
}

// All user-facing execution fields come from the same numeric plan used by replay.
export function applyPlan(p:CouncilReport["consensus"]["recommendedPair"],plan:Plan) {
  const price=(n:number)=>"$"+Number(n.toFixed(9));
  p.entryZone=price(plan.entry);
  p.invalidationLevel=price(plan.stop)+" (touch)";
  p.targetZone=price(plan.target);
  p.takeProfit1=p.targetZone;
  p.takeProfit2=undefined;
  p.riskRewardEstimate=plan.net.toFixed(2)+" : 1 net to first target";
  p.executionTrigger="From the first whole UTC minute after Slack delivery, simulate a touch at "+p.entryZone+
    ". Cancel if the stop or target trades first. Skip ambiguous candles. Exit 100% at the first stop or target touch.";
  p.timeStopRule="Cancel after 120 minutes unfilled. Close any remaining fill at minute 360 from entry.";
  p.timeHorizon="2h entry window · 6h maximum hold";
  p.setupStyle="Single entry · first target";
  p.positionSizeGuidance="Paper only. Performance is measured in units of initial price risk.";
  p.beginnerTakeaway="This ticket defines the simulation. Model proposals below are commentary only. Costs assume 5 bps fees and 2 bps slippage per side.";
}
