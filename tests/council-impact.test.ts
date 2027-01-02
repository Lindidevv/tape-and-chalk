import test from "node:test";
import assert from "node:assert/strict";
import { decisionSignal, impact } from "../src/quant/council-impact";
import { MINUTE, replay, type Result } from "../src/quant/performance";
import type { CouncilReport } from "../src/quant/council";

const close=Date.parse("2027-01-02T16:00Z");
function report(approved:boolean) {
  return {runId:"council-4h-SOL-USD-"+close,interval:"4h",dataMode:"live",
    generatedAt:new Date(close+123000).toISOString(),
    paperReview:{plan:{version:2,entry:57.1,stop:59.54,target:52.22},
      barTime:new Date(close).toISOString(),blocked:approved?null:"Council veto"},
    consensus:{recommendedPair:{symbol:"SOL-USD",direction:"SHORT"},reached:approved},
    seats:["gemini","codex","claude"].map(seatId=>({seatId,status:"participated",signedOff:approved,
      finalPick:{symbol:"SOL-USD",direction:approved?"SHORT":"WAIT"}}))
  } as unknown as CouncilReport;
}

test("veto and approval use the same decision clock, independent of Slack",()=>{
  const a=decisionSignal(report(true))!,v=decisionSignal(report(false))!;
  assert.equal(a.start,close+3*MINUTE);
  assert.equal(v.start,a.start);
  assert.equal(v.review,"veto");
  assert.equal(a.review,"approved");
  assert.equal(v.direction,"SHORT");
  const bars=Array.from({length:4},(_,i)=>({time:close+i*MINUTE,high:57.2,low:57,open:57.1,close:57.1}));
  assert.equal(replay(v,bars,close+4*MINUTE).filled,v.start);
  bars[1]!.high=60;
  assert.equal(replay(v,bars,close+4*MINUTE).state,"cancelled");
});
test("abstentions from outages, technical blocks, late decisions and tests are excluded",()=>{
  const r=report(false);
  r.seats[0]!.status="unavailable";
  assert.equal(decisionSignal(r),undefined);
  assert.equal(decisionSignal({...report(false),runId:"test-abc"}),undefined);
  assert.equal(decisionSignal({...report(true),generatedAt:new Date(close+16*MINUTE).toISOString()}),undefined);
  const other=report(true);
  other.paperReview!.blocked="Pair already active";
  assert.equal(decisionSignal(other),undefined);
});
test("impact counts closed veto P&L only and separates historical examples",()=>{
  const decision=decisionSignal(report(false))!;
  const loss:Result={...decision,state:"stop",netR:-1.05,end:1};
  const gain:Result={...decision,state:"target",netR:1.9,end:2};
  const open:Result={...decision,state:"open"};
  assert.equal(impact([open]).change,null);
  const data=impact([loss,gain,open,{...open,state:"expired",end:3},{...loss,review:"example"},
    {...gain,review:"approved",state:"timeout",netR:.2}]);
  assert.equal(data.all.setups,5);
  assert.equal(data.veto.closed,2);
  assert.equal(data.veto.tp,1);
  assert.equal(data.veto.sl,1);
  assert.equal(data.approved.timeout,1);
  assert.equal(data.saved,1.05);
  assert.equal(data.missed,1.9);
  assert.ok(Math.abs(data.change!+.85)<1e-8);
  assert.ok(Math.abs(data.approved.total-data.all.total-data.change!)<1e-8);
  assert.equal(impact([loss]).change,1.05);
  assert.ok(!("entry" in data.history[0]!));
});
