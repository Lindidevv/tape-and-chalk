import {test} from "node:test";
import assert from "node:assert/strict";
import {MINUTE,replay,signal,stats,type Signal} from "../src/quant/performance";
import {PAPER_PAIRS} from "../src/quant/paper";
import type {CouncilReport} from "../src/quant/council";

const s:Signal={id:"a",symbol:"SOL-USD",direction:"LONG",start:MINUTE,legacy:false,entry:100,stop:99,target:102};
const bar=(i:number,low=99.5,high=101,open=100)=>({time:i*MINUTE,open,low,high,close:open});
test("new desk only tracks delivered live alerts in the four-pair universe",()=>{
  assert.deepEqual(PAPER_PAIRS,["BTC-USD","ETH-USD","SOL-USD","LINK-USD"]);
  const r={runId:"council-1",dataMode:"live",delivery:{slack:{status:"sent",deliveredAt:new Date(1234).toISOString()}},
    consensus:{recommendedPair:{symbol:"LINK-USD",direction:"LONG",entryZone:"$100",invalidationLevel:"$99",targetZone:"$102"}}} as CouncilReport;
  assert.equal(signal(r)?.start,MINUTE);
  assert.equal(signal({...r,runId:"test-1"}),null);
  assert.equal(signal({...r,dataMode:"fixture"}),null);
  r.consensus.recommendedPair.symbol="BNB-USD";
  assert.equal(signal(r),null);
});
test("ignores earlier candles and unfinished candles and charges both sides",()=>{
  const bars=[bar(0,90),bar(1),bar(2,100,103)];
  assert.equal(replay(s,bars,3*MINUTE-1).state,"open");
  const win=replay(s,bars,3*MINUTE);
  assert.equal(win.state,"target");
  assert.equal(win.netR,2-202*0.0007);
  const loss=replay({...s,direction:"SHORT",stop:102,target:98},[bar(1),bar(2,103,105,104)],3*MINUTE);
  assert.equal(loss.exit,104);
  assert.equal(loss.state,"stop");
  assert.equal(stats([win,loss]).wins,1);
});
test("ambiguous and missing bars never produce artificial wins or losses",()=>{
  const rows=[replay(s,[bar(1,98,105)],2*MINUTE),replay(s,[bar(1,99.9,103,101)],2*MINUTE),replay(s,[],2*MINUTE)];
  assert.deepEqual(rows.map(r=>r.state),["ambiguous","ambiguous","missing"]);
  assert.equal(stats(rows).closed,0);
});
test("entry expires after two hours, active position times out after six",()=>{
  const missed=Array.from({length:120},(_,i)=>bar(i+1,100.5,101,101));
  assert.equal(replay(s,missed,121*MINUTE).state,"expired");
  assert.equal(replay(s,[bar(1,101,103,102)],2*MINUTE).state,"cancelled");
  const held=Array.from({length:360},(_,i)=>bar(i+1));
  assert.equal(replay(s,held,361*MINUTE).state,"timeout");
});
