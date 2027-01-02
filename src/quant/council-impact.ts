import type { CouncilReport } from "./council";
import { MINUTE, stats, type Signal, type Result } from "./performance";

// Use the same decision clock on both sides. Neither a Slack upload delay nor a
// failed delivery changes the council's decision. Actual Slack fills stay separate.
export function decisionSignal(r:CouncilReport):Signal|undefined {
  const p=r.paperReview?.plan, pick=r.consensus.recommendedPair;
  const decision=Date.parse(r.generatedAt), close=Date.parse(r.paperReview?.barTime??"");
  if(!r.runId.startsWith("council-4h-") || r.interval!=="4h" || r.dataMode!=="live" ||
    !p || p.version!==2 || !["BTC-USD","SOL-USD","LINK-USD"].includes(pick.symbol) ||
    (pick.direction!=="LONG" && pick.direction!=="SHORT") ||
    !Number.isFinite(decision-close) || decision<close || decision>=close+15*MINUTE ||
    r.seats.length!==3 || !["gemini","claude","codex"].every(id=>r.seats.some(v=>
      v.seatId===id && v.status==="participated" && v.finalPick.symbol===pick.symbol &&
      (v.signedOff?v.finalPick.direction===pick.direction:v.finalPick.direction==="WAIT")))) return;
  const approved=r.seats.every(v=>v.signedOff);
  if(r.paperReview?.blocked!==(approved?null:"Council veto") || approved!==r.consensus.reached) return;
  const sign=pick.direction==="LONG"?1:-1;
  if(![p.entry,p.stop,p.target].every(x=>Number.isFinite(x)&&x>0) ||
    sign*(p.entry-p.stop)<=0 || sign*(p.target-p.entry)<=0) return;
  return {id:"decision-"+pick.symbol+"-"+close,review:approved?"approved":"veto",
    symbol:pick.symbol,direction:pick.direction,start:Math.ceil(decision/MINUTE)*MINUTE,
    barClose:close,swing:true,legacy:false,entry:p.entry,stop:p.stop,target:p.target};
}

function totals(rows:Result[]){
  const count=(state:Result["state"])=>rows.filter(r=>r.state===state).length;
  return {...stats(rows),setups:rows.length,tp:count("target"),sl:count("stop"),timeout:count("timeout"),
    unresolved:rows.filter(r=>r.end===undefined).length};
}

export function impact(results:Result[]){
  const history=results.filter(r=>r.swing && r.review).sort((a,b)=>b.start-a.start);
  const approved=history.filter(r=>r.review==="approved");
  const veto=history.filter(r=>r.review==="veto");
  const saved=veto.reduce((n,r)=>n+Math.max(0,-(r.netR??0)),0);
  const missed=veto.reduce((n,r)=>n+Math.max(0,r.netR??0),0);
  return {approved:totals(approved),veto:totals(veto),all:totals([...approved,...veto]),
    saved,missed,change:veto.some(r=>r.netR!==undefined)?saved-missed:null,
    history:history.map(({symbol,direction,start,review,state,netR,filled,end})=>
      ({symbol,direction,start,review,state,netR,filled,end}))};
}
