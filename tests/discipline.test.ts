import { test } from "node:test";
import assert from "node:assert/strict";
import { active, trend, validation, planFor, applyPlan } from "../src/quant/discipline";
import { MINUTE, type Result } from "../src/quant/performance";
import { scoreForecast, aggregate } from "../src/quant/attribution";
import type { Bar } from "../src/quant/types";

test("fees can invalidate a gross 2R plan and only the first target counts",()=>{
  const p={direction:"SHORT",entryZone:"$7.05",invalidationLevel:"$7.10",targetZone:"$6.95"} as Parameters<typeof planFor>[0];
  const a={"1h":"SHORT","4h":"SHORT"} as const;
  assert.ok(validation(planFor(p,a),"SHORT",false));
  p.targetZone="$6.85 - $6.65";
  const plan=planFor(p,a)!;
  assert.equal(validation(plan,"SHORT",false),null);
  assert.ok(validation(plan,"LONG",false));
  assert.ok(validation(plan,"SHORT",true));
  applyPlan(p,plan);
  assert.equal(p.targetZone,"$6.85");
  assert.equal(p.takeProfit2,undefined);
});
test("completed trend ignores forming bars and rejects missing or stale data",()=>{
  const h=60*MINUTE;
  const bars=Array.from({length:101},(_,i)=>({timestamp:i*h,close:i===100?1:100+i})) as Bar[];
  assert.equal(trend(bars,1,100*h),"LONG");
  assert.equal(trend(bars,1,102*h),"WAIT");
  assert.equal(trend(bars.slice(1),1,100*h),"WAIT");
});
test("pair remains locked until resolved or maximum lifetime",()=>{
  const rows=[{symbol:"BTC-USD",start:0,state:"missing"} as Result];
  assert.ok(active(rows,"BTC-USD",479*MINUTE));
  assert.ok(!active(rows,"BTC-USD",480*MINUTE));
  assert.ok(!active(rows,"ETH-USD",MINUTE));
});
test("one hour comparisons require complete history and charge both sides",()=>{
  const bars=Array.from({length:160},(_,i)=>({time:i*MINUTE,open:100,high:101,low:99,close:i===159?101:100}));
  const p={id:"a",source:"codex",symbol:"BTC-USD",start:100*MINUTE,sign:-1};
  assert.equal(scoreForecast(p,bars,159*MINUTE).net,undefined);
  assert.equal(scoreForecast(p,bars.slice(1),160*MINUTE).net,undefined);
  const done=scoreForecast(p,bars,160*MINUTE);
  assert.equal(done.correct,false);
  assert.ok(Math.abs(done.net!+0.011407)<1e-9);
  assert.equal(done.benchmark,0);
  assert.equal(aggregate([done]).find(x=>x.source==="codex")!.count,1);
});
