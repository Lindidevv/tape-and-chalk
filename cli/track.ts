import fs from "node:fs";
import path from "node:path";
import { put } from "@vercel/blob";
import { ledgerFile, ledgerKey } from "../src/data/performance";
import { MINUTE, replay, signal, type Ledger, type Result, type Signal } from "../src/quant/performance";

async function update(s:Signal,now:number):Promise<Result> {
  if(now<s.start+MINUTE) return {...s,state:"pending"};
  const symbol=s.symbol.replace("-USD","USDT");
  const url=new URL("https://data-api.binance.vision/api/v3/klines");
  url.search=new URLSearchParams({symbol,interval:"1m",startTime:String(s.start),limit:"480"}).toString();
  const response=await fetch(url,{signal:AbortSignal.timeout(12000)});
  if(!response.ok) throw new Error("Binance "+response.status);
  const data=await response.json() as number[][];
  return replay(s,data.map(([t,o,h,l,c])=>({time:Number(t),open:Number(o),high:Number(h),low:Number(l),close:Number(c)})),now);
}

export async function track(onlyChanges=false) {
  const dir=path.dirname(ledgerFile);
  fs.mkdirSync(dir,{recursive:true});
  const old:Ledger=fs.existsSync(ledgerFile)?JSON.parse(fs.readFileSync(ledgerFile,"utf8")):{updated:"",rows:[]};
  const rows=new Map(old.rows.map(r=>[r.id,r]));
  const now=Date.now();
  const signals=new Map<string,Signal>();
  for (const f of fs.readdirSync(dir).filter(f=>/^council-.*\.json$/.test(f))) {
    const s=signal(JSON.parse(fs.readFileSync(path.join(dir,f),"utf8")));
    if(s) signals.set(s.id,s);
  }
  for (const s of signals.values()) {
    const prior=rows.get(s.id);
    if(prior?.end!==undefined) continue;
    try { rows.set(s.id,await update(s,now)); }
    catch(e) {
      console.warn("[tracker]",s.id,e instanceof Error?e.message:"market data unavailable");
      rows.set(s.id,{...s,state:"missing"});
    }
  }
  // Skip writes between alerts once all simulations have resolved.
  if(onlyChanges && ![...rows.values()].some(r=>r.end===undefined) &&
      JSON.stringify([...rows.values()])===JSON.stringify(old.rows) && fs.existsSync(ledgerFile+".synced") &&
      fs.readFileSync(ledgerFile+".synced","utf8")===old.updated) return;
  const ledger:Ledger={updated:new Date(now).toISOString(),rows:[...rows.values()].sort((a,b)=>b.start-a.start)};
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
