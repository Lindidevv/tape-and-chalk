import type { Bar } from "../src/quant/types";
import { MINUTE, replay, type Signal, type Candle } from "../src/quant/performance";
import { HOUR, PERIOD, setup } from "../src/quant/swing";

async function request(symbol:string,endpoint:string,params:Record<string,string>){
  const url=new URL("https://fapi.binance.com/fapi/v1/"+endpoint);
  url.search=new URLSearchParams({symbol:symbol.replace("-USD","USDT"),...params}).toString();
  const res=await fetch(url,{signal:AbortSignal.timeout(12000)});
  if(!res.ok) throw Error("Binance futures "+res.status);
  const rows=await res.json();
  if(!Array.isArray(rows)) throw Error("Missing futures data");
  return rows;
}
export async function klines(symbol:string,interval:string,start:number,limit:number):Promise<Bar[]>{
  const rows=await request(symbol,"klines",{interval,startTime:String(start),limit:String(limit)});
  return rows.map(row=>{
    const [timestamp,open,high,low,close,volume]=row.map(Number);
    return {timestamp,open,high,low,close,volume};
  });
}
export async function scan(symbol:string,closeAt:number){
  const [hour,four]=await Promise.all([klines(symbol,"1h",closeAt-300*HOUR,301),klines(symbol,"4h",closeAt-300*PERIOD,301)]);
  if(hour.at(-1)?.timestamp!==closeAt||four.at(-1)?.timestamp!==closeAt||hour.length!==301||four.length!==301)
    throw Error("Incomplete "+symbol+" scan");
  const signal=setup(symbol,hour,four,closeAt,four.at(-1)!.open);
  console.log(symbol,four.at(-2)!.close,symbol==="ETH-USD"?"watch only":signal?.direction??"no setup");
  return signal;
}

export async function swingReplay(s:Signal,now:number){
  const bars:Candle[]=[];
  const end=Math.min(s.start+7320*MINUTE,Math.floor(now/MINUTE)*MINUTE);
  for(let start=s.barClose??s.start;start<end;start+=1000*MINUTE){
    const page=await klines(s.symbol,"1m",start,Math.min(1000,(end-start)/MINUTE));
    bars.push(...page.map(b=>({...b,time:b.timestamp})));
  }
  if(end<=s.start) return replay(s,bars,now);
  const rates=await request(s.symbol,"fundingRate",{startTime:String(s.start),endTime:String(end-1),limit:"500"});
  const funding=rates.map(row=>{
    const time=Math.floor(Number(row.fundingTime)/MINUTE)*MINUTE;
    const mark=Number(row.markPrice)||bars.find(b=>b.time===time)?.open;
    const amount=Number(row.fundingRate)*Number(mark);
    if(!Number.isFinite(amount)) throw Error("Invalid funding data");
    return {time,amount};
  });
  return replay(s,bars,now,funding);
}
