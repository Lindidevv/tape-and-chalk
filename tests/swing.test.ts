import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setup, PERIOD, HOUR, stillValid, parseReview } from "../src/quant/swing";
import { makeReport, review } from "../cli/swing";
import { MINUTE, replay, signal, type Signal } from "../src/quant/performance";
import { active } from "../src/quant/discipline";
import { shareSwing } from "../src/notify/dispatch";
import { swingPdf } from "../src/notify/swing";

const end=300*PERIOD;
const series=(step:number)=>Array.from({length:300},(_,i)=>({
  timestamp:end-(300-i)*step,low:98+i,high:102+i,open:100+i,close:100+i,volume:5
}));
const h=series(HOUR), f=series(PERIOD);
const breakout=f.map((v,i)=>i===299?{...v,high:406,close:405}:v);
const sol=setup("SOL-USD",h,breakout,end,405)!;
test("SOL requires a close beyond 20 prior bars, both trends, no ETH",()=>{
  assert.equal(sol.direction,"LONG");
  assert.equal(sol.plan.target,405+4*sol.atr);
  assert.equal(setup("SOL-USD",h,f,end,399),undefined);
  assert.equal(setup("ETH-USD",h,breakout,end,405),undefined);
  assert.equal(setup("SOL-USD",h.slice(0,-1),breakout,end,405),undefined);
  const unfinished={...f[0]!,timestamp:end,close:1};
  assert.deepEqual(setup("SOL-USD",[...h,unfinished],[...breakout,unfinished],end,405),sol);
});
test("BTC and LINK require the seven-day return to change sign",()=>{
  const crossed=f.map((v,i)=>i===298?{...v,low:353,close:354}:v);
  for(const symbol of ["BTC-USD","LINK-USD"]){
    assert.equal(setup(symbol,h,f,end,399),undefined);
    assert.equal(setup(symbol,h,crossed,end,399)?.direction,"LONG");
  }
});
test("exit reached during review or expired bars block notification",()=>{
  const b={...f[0]!,timestamp:end,open:405,close:405,high:406,low:404};
  assert.ok(stillValid(sol,[b],end+30000));
  assert.ok(!stillValid(sol,[{...b,low:sol.plan.stop}],end+30000));
  assert.ok(!stillValid(sol,[b],end+16*MINUTE));
});
test("Gemini timeout retries once and only three valid approvals unlock a PDF",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"swing-"));
  const answer=path.join(dir,"vote.json");
  const vote={symbol:sol.symbol,direction:"LONG",approve:true,confidence:81,reason:"close above high",risk:"gap"};
  fs.writeFileSync(answer,JSON.stringify([vote]));
  assert.throws(()=>parseReview(JSON.stringify([{...vote,approve:"false"}]),sol));
  assert.throws(()=>parseReview(JSON.stringify([vote,vote]),sol));
  let calls=0;
  const seats=await Promise.all((["gemini","claude","codex"] as const).map(async id=>
    (await review(id,[sol],dir,async()=>id==="gemini"&&calls++===0?
      {ok:false,error:"timed out after 330 s"}:{ok:true,answer}))[0]!));
  assert.equal(calls,2);
  const r=makeReport(sol,seats,"council-4h-sol");
  assert.equal(r.paperReview?.blocked,null);
  assert.match(swingPdf(sol,r),/3 of 3 approved/);
  assert.ok(makeReport(sol,seats.slice(1),"x").paperReview?.blocked);
  assert.ok(makeReport(sol,seats.map((s,i)=>i?s:{...s,signedOff:false}),"x").paperReview?.blocked);
  const pdf=path.join(dir,"ticket.pdf");
  const env={SLACK_CHANNEL_ID:"channel",SLACK_CLI_PROJECT_DIR:dir,SLACK_CLI_APP_ID:"app"};
  const upload=async()=>({ok:true,fileIds:["file"]});
  assert.equal((await shareSwing(pdf,"test",env,upload)).status,"failed");
  fs.writeFileSync(pdf,"mock");
  r.delivery.slack=await shareSwing(pdf,"test",env,upload);
  assert.equal(signal(r)?.swing,true);
  fs.rmSync(dir,{recursive:true});
});
test("swing locks, funding, five-day exit and adverse tie",()=>{
  const s:Signal={id:"s",start:0,symbol:"BTC-USD",direction:"LONG",entry:100,stop:95,target:110,swing:true,legacy:false};
  const bars=Array.from({length:7200},(_,i)=>({time:i*MINUTE,open:100,high:101,low:99,close:100}));
  const open=replay(s,bars,48*HOUR);
  assert.equal(open.state,"open");
  assert.ok(active([open],s.symbol,48*HOUR));
  const done=replay(s,bars,120*HOUR,[{time:HOUR,amount:.2}]);
  assert.equal(done.state,"timeout");
  assert.ok(Math.abs(done.netR!+.068)<1e-8);
  assert.equal(replay(s,[{...bars[0]!,low:94,high:111}],MINUTE).state,"stop");
});
