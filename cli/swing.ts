import fs from "node:fs";
import path from "node:path";
import { buildCouncilReport, type CouncilModelSeat, type CouncilSeatId } from "../src/quant/council";
import { active } from "../src/quant/discipline";
import { PAPER_PAIRS } from "../src/quant/paper";
import { MINUTE } from "../src/quant/performance";
import { PERIOD, parseReview, stillValid, type Setup } from "../src/quant/swing";
import { readPerformance } from "../src/data/performance";
import { renderCouncilVisualArtifacts } from "../src/notify/pdf-report";
import { shareSwing } from "../src/notify/dispatch";
import { swingPdf, ticket } from "../src/notify/swing";
import { klines, scan } from "./futures";

type Ask=(args:string[],cwd:string)=>Promise<{ok:boolean;answer?:string;model?:string;error?:string}>;
const roles={gemini:"trend and trigger",claude:"reversal and gap risk",codex:"execution and costs"};
const ids=Object.keys(roles) as CouncilSeatId[];

export async function review(id:CouncilSeatId,items:Setup[],dir:string,ask:Ask){
  const brief=path.join(dir,id+".txt");
  fs.writeFileSync(brief,[
    "Independent paper futures review. Focus on "+roles[id]+". Use supplied numbers only. No tools or files.",
    "Approve or veto each fixed setup independently. Never alter the levels. Veto uncertainty or a poor setup.",
    "Closed 1h and 4h EMA20/50 must agree. Recent is 12 completed 4h closes oldest first. ATR14, stop 2 ATR, target 2R.",
    "Entry touch within two hours after delivery, max hold five days. Net includes 7 bps per side before funding.",
    "Return ONLY a JSON array, one object per symbol. Copy symbol and direction exactly. Keep reason and risk under 140 characters each.",
    '[{"symbol":"...","direction":"...","approve":false,"confidence":60,"reason":"specific evidence","risk":"specific risk"}]',
    JSON.stringify(items)
  ].join("\n"));

  for(let n=0;n<(id==="gemini"?2:1);n++){
    const model=id==="gemini"?["--model",n?"gemini-4-neon-low":process.env.COUNCIL_GEMINI_MODEL||"gemini-4-neon-medium"]:[];
    const started=Date.now();
    const res=await ask([id,...model,"--host","gemini","--room","swing-"+started+"-"+id,
      "--brief",brief,"--cwd",process.cwd(),"--timeout",String(id==="gemini"?(n?180:330):240)],process.cwd());
    const timedOut=/timed?\s*out|timeout/i.test(res.error??"");
    console.log(id,"attempt",n+1,Math.round((Date.now()-started)/1000)+"s",res.ok?"returned":timedOut?"timeout":"unavailable");
    if(!res.ok && timedOut && n===0 && id==="gemini") continue;
    const raw=res.ok&&res.answer?fs.readFileSync(res.answer,"utf8"):"";
    return items.map(s=>{
      let vote;
      try{vote=parseReview(raw,s);}catch{console.warn(id,s.symbol,"no valid review");}
      const pick={symbol:s.symbol,direction:vote?.approve?s.direction:"WAIT" as const,confidence:vote?.confidence??0};
      return {seatId:id,family:{gemini:"Gemini",claude:"Claude",codex:"Codex"}[id],modelReported:res.model||model[1]||id,
        role:roles[id],status:vote?"participated":"unavailable",initialPick:pick,finalPick:pick,confidence:pick.confidence,
        signedOff:vote?.approve===true,technicalAnalysis:vote?.reason??"Unavailable",otherAnalysis:vote?.risk??"Unknown",
        proposedModifications:[],keyObjections:vote?[vote.risk]:[]} satisfies CouncilModelSeat;
    });
  }
  throw Error("Review attempts exhausted");
}

export function makeReport(s:Setup,seats:CouncilModelSeat[],runId:string){
  const approved=ids.every(id=>seats.filter(v=>v.seatId===id&&v.status==="participated"&&v.signedOff&&
    v.finalPick.symbol===s.symbol&&v.finalPick.direction===s.direction).length===1)&&seats.length===3;
  const {plan:p}=s;
  const price=(x:number)=>"$"+Number(x.toFixed(8));
  const returns=s.recent.slice(1).map((x,i)=>Math.log(x/s.recent[i]!));
  const annualizedVol=Math.sqrt(returns.reduce((a,b)=>a+b*b,0)/returns.length*365*6);
  const r=buildCouncilReport({runId,generatedAt:new Date().toISOString(),interval:"4h",universeCount:4,
    shortlistSymbols:[s.symbol],dataMode:"live",annualizedVol,seats,rounds:[{roundNumber:1,title:"Independent review",
      summary:s.reason,positions:seats.map(v=>({...v.finalPick,seatId:v.seatId,note:v.technicalAnalysis})),modifications:[]}],
    recommendedPair:{symbol:s.symbol,name:s.symbol,assetClass:"crypto",direction:s.direction,setupStyle:s.rule,
      currentPrice:s.last,entryZone:price(p.entry),targetZone:price(p.target),takeProfit1:price(p.target),
      invalidationLevel:price(p.stop),riskRewardEstimate:p.net.toFixed(2)+" net before funding",timeHorizon:"5 days maximum",
      executionTrigger:"Entry touch within 2h after Slack delivery",timeStopRule:"Exit after five days",
      positionSizeGuidance:"Paper only",expected14dMovePct:annualizedVol*Math.sqrt(14/365)},
    technicalAnalysisSummary:s.reason,otherAnalysisSummary:s.rule,strongestDissent:seats.find(v=>!v.signedOff)?.technicalAnalysis??""});
  r.consensus.reached=approved;
  r.nextScheduledRunAt=new Date(s.closeAt+PERIOD+2*MINUTE).toISOString();
  r.paperReview={plan:p,barTime:new Date(s.closeAt).toISOString(),blocked:approved?null:
    seats.some(v=>v.status==="unavailable")?"Council review unavailable":"Council veto"};
  return r;
}

export async function runSwing(args:string[],ask:Ask){
  const closeAt=Math.floor(Date.now()/PERIOD)*PERIOD;
  const probe=args.includes("--review-test");
  const dry=probe||args.includes("--no-notify");
  const root=path.resolve("data/council");
  const history=path.join(root,"history");
  fs.mkdirSync(history,{recursive:true});
  const batch=await Promise.allSettled(PAPER_PAIRS.map(symbol=>scan(symbol,closeAt)));
  const candidates:Setup[]=[];
  for(const result of batch){
    if(result.status==="rejected") console.error("Scan failed",result.reason);
    else if(result.value) candidates.push(result.value);
  }
  if(batch.every(r=>r.status==="rejected") || (probe && batch.some(r=>r.status==="rejected"))) throw Error("No futures data");
  if(args.includes("--scan-only")) return;
  const runId=(s:Setup)=>(dry?"test":"council")+"-4h-"+s.symbol+"-"+closeAt;
  const ledger=await readPerformance();
  if(!dry&&!ledger) throw Error("Missing paper ledger");
  const items=candidates.filter(s=>dry||(
    Date.now()<closeAt+15*MINUTE&&!active(ledger!.rows,s.symbol,Date.now())&&
    !fs.existsSync(path.join(history,runId(s)+".json"))));
  if(probe){
    items.splice(0,items.length,{symbol:"BTC-USD",closeAt,direction:"LONG",rule:"7-day momentum",last:100,
      reason:"Synthetic review only. Seven-day return crossed zero from -0.2% to 0.3%.",atr:2,
      recent:[96,97,97,98,97,98,99,98,99,99,99,100],
      plan:{entry:100,stop:96,target:108,alignment:{"1h":"LONG","4h":"LONG"},net:1.9,version:2}});
  }
  if(!items.length) return;
  const dir=path.join(root,"tmp","swing-"+Date.now());
  fs.mkdirSync(dir,{recursive:true});
  const votes=await Promise.all(ids.map(id=>review(id,items,dir,ask)));
  for(const [i,s] of items.entries()){
    const report=makeReport(s,votes.map(v=>v[i]!),runId(s));
    const gate=report.paperReview!;
    console.log(s.symbol,gate.blocked??"approved");
    if(dry||!gate.blocked){
      const outputDir=dry?dir:root;
      const pdf=await renderCouncilVisualArtifacts({report,snapshot:null,outputDir,swingHtml:swingPdf(s,report)});
      if(!pdf.ok||!pdf.pdfPath||fs.readFileSync(pdf.pdfPath).subarray(0,5).toString()!=="%PDF-") throw Error(pdf.error??"Missing swing PDF");
      if(dry){
        console.log("Dry run PDF",pdf.pdfPath,pdf.pdfBytes);
        if(probe&&report.seats.some(v=>v.status==="unavailable")) throw Error("Incomplete review test");
        continue;
      }
      const bars=await klines(s.symbol,"1m",closeAt,16);
      if(!stillValid(s,bars,Date.now())) gate.blocked="Expired setup or exit reached before delivery";
      if(active((await readPerformance())!.rows,s.symbol,Date.now())) gate.blocked="Pair already active";
    }
    const file=path.join(history,report.runId+".json");
    // Reserve the pair and close before sharing. Never retry an uncertain Slack delivery.
    fs.writeFileSync(file,JSON.stringify(report),{flag:"wx"});
    if(!gate.blocked){
      report.delivery.slack=await shareSwing(path.join(history,report.runId+".pdf"),ticket(s));
      console.log(s.symbol,"Slack PDF",report.delivery.slack.status);
      fs.writeFileSync(file+".tmp",JSON.stringify(report));
      fs.renameSync(file+".tmp",file);
    }
  }
}
