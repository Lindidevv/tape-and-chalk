import { decisionSignal } from "../src/quant/council-impact";
import { swingReplay, klines } from "./futures";
import fs from "node:fs";
import path from "node:path";
import { forecasts, scoreForecast, type Forecast } from "../src/quant/attribution";
import type { CouncilReport } from "../src/quant/council";
import { put } from "@vercel/blob";
import { ledgerFile, ledgerKey } from "../src/data/performance";
import { MINUTE, replay, signal, type Ledger, type Result, type Signal } from "../src/quant/performance";

async function candles(s:{symbol:string;start:number},limit=480) {
  const symbol=s.symbol.replace("-USD","USDT");
  const url=new URL("https://data-api.binance.vision/api/v3/klines");
  url.search=new URLSearchParams({symbol,interval:"1m",startTime:String(s.start),limit:String(limit)}).toString();
  const response=await fetch(url,{signal:AbortSignal.timeout(12000)});
  if(!response.ok) throw new Error("Binance "+response.status);
  const data=await response.json() as number[][];
  return data.map(([t,o,h,l,c])=>({time:Number(t),open:Number(o),high:Number(h),low:Number(l),close:Number(c)}));
}

export async function track(onlyChanges=false) {
  const dir=path.dirname(ledgerFile);
  fs.mkdirSync(dir,{recursive:true});
  const old:Ledger=fs.existsSync(ledgerFile)?JSON.parse(fs.readFileSync(ledgerFile,"utf8")):{updated:"",rows:[]};
  const rows=new Map(old.rows.map(r=>[r.id,r]));
  const now=Date.now();
  const signals=new Map<string,Signal>();
  const predictions=new Map((old.forecasts??[]).map(x=>[x.id,x]));
  const shadows=new Map((old.shadows??[]).map(x=>[x.id,x]));
  const blocks:Record<string,number>={};
  const simulations:Signal[]=[];
  // Explicitly imported examples stay separate from forward decisions and Slack.
  const examples=path.join(dir,"historical-examples.json");
  if(fs.existsSync(examples)){
    for(const s of JSON.parse(fs.readFileSync(examples,"utf8")) as Signal[]){
      if(!s.id.startsWith("example-") || !s.swing || !Number.isFinite(s.start) ||
         s.barClose!==s.start-3*MINUTE) throw Error("Invalid historical example");
      simulations.push({...s,review:"example"});
    }
  }
  for (const f of fs.readdirSync(dir).filter(f=>/^council-.*\.json$/.test(f))) {
    const report:CouncilReport=JSON.parse(fs.readFileSync(path.join(dir,f),"utf8"));
    const s=signal(report);
    const decision=decisionSignal(report);
    if(decision) simulations.push(decision);
    const reason=report.paperReview?.blocked;
    if(reason && report.dataMode==="live" && !report.runId.startsWith("test-")) {
      blocks[reason]=(blocks[reason]??0)+1;
      if(report.paperReview?.plan?.version!==2 && report.consensus.reached && report.consensus.recommendedPair.direction!=="WAIT") {
        // Counterfactual only. Never place an unsent candidate in the delivered ledger.
        const shadow=signal({...report,paperReview:{...report.paperReview,blocked:null},
          delivery:{...report.delivery,slack:{status:"sent",deliveredAt:report.generatedAt}}});
        if(shadow) simulations.push(shadow);
      }
    }
    for(const pick of forecasts(report)) if(!predictions.has(pick.id)) predictions.set(pick.id,pick);
    if(s) signals.set(s.id,s);
  }
  for(const s of [...signals.values(),...simulations]) {
    const dest=!s.review&&signals.has(s.id)?rows:shadows;
    const prior=dest.get(s.id);
    if(prior?.end!==undefined) continue;
    try { dest.set(s.id,s.swing?await swingReplay(s,now):replay(s,now<s.start+MINUTE?[]:await candles(s),now)); }
    catch(e) {
      console.warn("[tracker]",s.id,e instanceof Error?e.message:"market data unavailable");
      dest.set(s.id,{...s,state:"missing"});
    }
  }
  const groups=new Map<string,Forecast[]>();
  for(const p of predictions.values()) {
    if(p.net!==undefined || p.start+60*MINUTE>now) continue;
    const key=p.symbol+p.start+String(p.swing);
    groups.set(key,[...(groups.get(key)??[]),p]);
  }
  for(const group of groups.values()) {
    const first=group[0]!;
    try {
      const bars=first.swing?(await klines(first.symbol,"1m",first.start-100*MINUTE,160)).map(b=>({...b,time:b.timestamp})):
        await candles({symbol:first.symbol,start:first.start-100*MINUTE},160);
      for(const p of group) predictions.set(p.id,scoreForecast(p,bars,now));
    } catch { console.warn("[tracker] Forecast pending",first.symbol); }
  }
  const extra={forecasts:[...predictions.values()],shadows:[...shadows.values()],blocks};
  // Skip writes between alerts once all simulations have resolved.
  if(onlyChanges && JSON.stringify(extra)===JSON.stringify({forecasts:old.forecasts,shadows:old.shadows,blocks:old.blocks}) && ![...rows.values()].some(r=>r.end===undefined) &&
      JSON.stringify([...rows.values()])===JSON.stringify(old.rows) && fs.existsSync(ledgerFile+".synced") &&
      fs.readFileSync(ledgerFile+".synced","utf8")===old.updated) return;
  const ledger:Ledger={...extra,updated:new Date(now).toISOString(),rows:[...rows.values()].sort((a,b)=>b.start-a.start)};
  const json=JSON.stringify(ledger);
  fs.writeFileSync(ledgerFile+".new",json);
  fs.renameSync(ledgerFile+".new",ledgerFile);
  console.log("[tracker]",ledger.rows.map(r=>r.symbol+" "+r.state).slice(0,10));
  const envFile=".vercel/.env.performance.local";
  if(!process.env.BLOB_READ_WRITE_TOKEN && fs.existsSync(envFile)) process.loadEnvFile(envFile);
  if(process.env.BLOB_READ_WRITE_TOKEN) {
    await put(ledgerKey,json,{access:"private",allowOverwrite:true,addRandomSuffix:false,contentType:"application/json"});
    fs.writeFileSync(ledgerFile+".synced",ledger.updated);
    console.log("[tracker] Published paper ledger");
  } else console.warn("[tracker] Local only. No Blob token configured.");
}
