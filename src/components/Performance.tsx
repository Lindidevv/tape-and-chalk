"use client";
import { useEffect, useState } from "react";
import { PAPER_PAIRS } from "@/quant/paper";
import { stats, type Result } from "@/quant/performance";

import study from "../../research/results/study.json";
import type { aggregate } from "@/quant/attribution";

import type { impact } from "@/quant/council-impact";
type Impact=ReturnType<typeof impact>;
type Audit = {
  impact?:Impact;
  comparisons?:ReturnType<typeof aggregate>;
  blocks?:Record<string,number>;
  shadows?:ReturnType<typeof stats> & {count:number};
};
const ranked=[...study].sort((a,b)=>b.test.pct-a.test.pct);
const pct=(v:number)=>v.toFixed(2)+"%";
const bps=(v:number|null)=>v===null?"—":v.toFixed(1);
type Row = Pick<Result,"symbol"|"start"|"direction"|"state"|"legacy"|"netR">;
const formatR = (r?:number) => r===undefined?"—":(r>0?"+":"")+r.toFixed(2)+"R";
const date = (time:string|number) => new Date(time).toISOString().slice(0,16).replace("T"," ");

function CouncilImpact({report:r}:{report:Impact}){
  const outcomes={target:"TP hit",stop:"SL hit",open:"Open",pending:"Awaiting entry",expired:"No fill",
    cancelled:"Cancelled",timeout:"5-day exit",ambiguous:"Unclear entry",missing:"Missing data"};
  const groups=[["Approved only",r.approved],["Vetoed only",r.veto],["All reviewed",r.all]] as const;
  return <section className="mt-5 border-t border-[var(--line)] pt-4 text-sm" aria-label="Council impact">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-display text-xl font-semibold">Council impact · 4H</h3>
      <strong className="tabular-nums">{r.change===null?"Awaiting a closed veto":formatR(r.change)+" from vetoes"}</strong>
    </div>
    <p className="mt-2 text-xs leading-relaxed">{r.change===null?
      "Vetoes count only after a simulated entry and exit. Open positions and unfilled setups contribute no profit or loss.":
      "Losses avoided "+formatR(r.saved)+" · Gains missed "+formatR(r.missed)+" · Based on "+r.veto.closed+" closed vetoes."}
      {" "}Positive means vetoes improved the net result so far. Negative means taking every reviewed setup did better.</p>
    <div className="my-3 overflow-auto"><table className="w-full min-w-[625px] text-right tabular-nums">
      <thead className="text-xs text-[var(--muted)]"><tr>{["Decision","Setups","Closed","TP","SL","5d exit","Win rate","Avg R","Net R"].map((v,i)=>
        <th key={v} className={i?"pb-2":"pb-2 text-left"}>{v}</th>)}</tr></thead>
      <tbody>{groups.map(([label,g])=><tr key={label} className="border-t border-[var(--line)]">
        <th className="py-2 text-left">{label}</th><td>{g.setups}</td><td>{g.closed}</td><td>{g.tp}</td><td>{g.sl}</td><td>{g.timeout}</td>
        <td>{g.closed?pct(100*g.wins/g.closed):"—"}</td><td>{formatR(g.mean??undefined)}</td><td>{formatR(g.closed?g.total:undefined)}</td>
      </tr>)}</tbody>
    </table></div>
    <p className="text-xs leading-relaxed text-[var(--muted)]">Both groups start at the first full minute after the verdict. Each setup uses the same 2h entry window, 5-day limit, fees, slippage and funding. Missing votes and technical blocks are excluded. Setups can overlap. Totals measure equal initial risk per decision, not portfolio returns or actual Slack fills.</p>
    <h4 className="mb-2 mt-4 font-semibold">Decision history · UTC</h4>
    <div className="max-h-72 overflow-auto text-xs tabular-nums">
      {!r.history.length && "Waiting for the first review."}
      {r.history.map(v=><div key={v.symbol+v.start+v.review} className="flex flex-wrap justify-between gap-2 border-t border-[var(--line)] py-3">
        <div><b>{v.symbol} {v.direction}</b> · {v.review==="example"?"Historical veto · excluded":v.review==="approved"?"Approved":"Vetoed"}
          <div className="mt-1 text-[var(--muted)]">Start {date(v.start)}{v.filled?" · Filled "+date(v.filled):""}{v.end?" · End "+date(v.end):""}</div>
        </div>
        <strong>{outcomes[v.state]} · {formatR(v.netR)}</strong>
      </div>)}
    </div>
    {r.history.some(v=>v.review==="example") && <p className="text-xs text-[var(--muted)]">Historical examples start three minutes after the bar close, assuming the scheduled scan. The review happened later.</p>}
  </section>;
}

export function Performance() {
  const [data,setData] = useState<Audit & {updated:string;rows:Row[]}>();
  const [error,setError] = useState(false);
  const [legacy,setLegacy] = useState(false);
  useEffect(()=>{
    const controller = new AbortController();
    const load = async () => {
      try {
        const res=await fetch("/api/performance",{cache:"no-store",signal:controller.signal});
        if(!res.ok) throw Error();
        setData(await res.json());
        setError(false);
      } catch { if(!controller.signal.aborted) setError(true); }
    };
    void load();
    const timer=setInterval(load,300000);
    return ()=>{controller.abort();clearInterval(timer);};
  },[]);
  const rows=data?.rows.filter(r=>r.legacy===legacy)??[];
  return <section className="glass-panel mb-6 p-5 sm:p-6" aria-label="Paper performance">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="font-display text-2xl font-semibold tracking-tight">Paper performance</h2>
        <p className="mt-1 text-xs text-[var(--muted)]">{error?"Update unavailable. ":null}
          {data?"Updated "+date(data.updated)+" UTC":!error?"Loading results…":null}</p></div>
      <div className="flex rounded-full border border-[var(--line)] p-1">
        {[false,true].map(v=><button key={String(v)} type="button" aria-pressed={legacy===v}
          className={"rounded-full px-3 py-2 text-xs font-semibold "+(legacy===v?"bg-[var(--ink)] text-[var(--ground)]":"")}
          onClick={()=>setLegacy(v)}>{v?"Historical replay":"New alerts"} · {data?.rows.filter(r=>r.legacy===v).length??"—"}</button>)}
      </div>
    </div>
    {data && <>
    <div className="mt-4 overflow-x-auto">
      <table className="w-full min-w-[530px] text-right text-sm tabular-nums">
        <thead className="text-xs text-[var(--muted)]"><tr>
          {["Pair","Alerts","Closed","Win rate","Avg. net R","Total net R"].map((h,i)=><th key={h} className={i?"pb-2":"pb-2 text-left"}>{h}</th>)}
        </tr></thead>
        <tbody>{PAPER_PAIRS.map(symbol=>{
          const pair=rows.filter(r=>r.symbol===symbol);
          const s=stats(pair);
          return <tr className="border-t border-[var(--line)]" key={symbol}>
            <th className="py-3 text-left">{symbol}</th><td>{pair.length}</td><td>{s.closed}</td>
            <td>{s.closed?Math.round(100*s.wins/s.closed)+"%":"—"}</td>
            <td>{formatR(s.mean??undefined)}</td><td>{formatR(s.closed?s.total:undefined)}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    {!rows.length?<p className="py-2 text-sm">Waiting for the first qualifying Slack alert. Tests are excluded.</p>:
      <details open={legacy} className="mt-2 text-sm"><summary className="cursor-pointer font-semibold">Alert history · UTC</summary>
      <div className="mt-2 max-h-64 overflow-auto">{rows.map(r=><div key={r.symbol+r.start+r.direction}
        className="flex flex-wrap justify-between gap-2 border-t border-[var(--line)] py-2 text-xs tabular-nums">
        <span>{date(r.start)} · {r.symbol} {r.direction}</span><span>{r.state} · {formatR(r.netR)}</span>
      </div>)}</div></details>}
    </>}
    <p className="mt-3 text-xs leading-relaxed text-[var(--muted)]">
      {legacy?"Older alerts replayed under the new rules. ":""}New 4h alerts use Binance USDT perpetuals. BTC and LINK trade seven-day momentum, SOL trades 20-bar breakouts and ETH is watch only.
      Checks run every four hours after the UTC close. Gemini, Claude and Codex must all approve.
      Simulation starts after Slack delivery on one-minute bars.
      Entry on a touch within 2h. Exit at target, stop or five days after entry, including funding. Earlier spot alerts use a 6h limit.
      Costs per side assume 0.05% fees and 0.02% slippage. 1R equals the planned entry-to-stop distance.
      Only resolved fills count. Missing bars and ambiguous entries are excluded. Swing exits favor the stop in a tie. Manual triggers and actual fills can differ.
    </p>
    {data?.impact && <CouncilImpact report={data.impact} />}
    {data?.comparisons && <details className="mt-5 border-t border-[var(--line)] pt-4 text-sm">
      <summary className="cursor-pointer font-semibold">Model accuracy and rejected setups · 1h</summary>
      <p className="my-3 text-xs leading-relaxed">Each first vote is scored for one hour from the verdict or delivery, excluding abstentions. Average net basis points include costs. Comparisons use the same pair and hour with a 1-minute EMA 20/50 rule and an always-long position. These hypothetical entries ignore fill conditions.</p>
      <div className="overflow-auto"><table className="w-full min-w-[540px] text-right tabular-nums">
        <thead><tr>{["Source","Scored","Pending","Direction hits","Net bps","EMA bps","Long bps"].map((h,i)=><th key={h} className={i?"":"text-left"}>{h}</th>)}</tr></thead>
        <tbody>{data.comparisons.map(r=><tr className="border-t border-[var(--line)]" key={r.source}>
          <th className="py-2 text-left capitalize">{r.source}</th><td>{r.count}</td><td>{r.pending}</td>
          <td>{r.count?pct(100*r.hits/r.count):"—"}</td><td>{bps(r.meanBps)}</td><td>{bps(r.emaBps)}</td><td>{bps(r.longBps)}</td>
        </tr>)}</tbody></table></div>
      {data.shadows && <p className="my-3">Earlier spot rejections · {data.shadows.count} candidates · {data.shadows.closed} closed · {data.shadows.wins} winners · {formatR(data.shadows.closed?data.shadows.total:undefined)}</p>}
      {Object.entries(data.blocks??{}).map(([reason,n])=><p key={reason} className="text-xs">{reason} · {n}</p>)}
    </details>}
    <details className="mt-5 border-t border-[var(--line)] pt-4 text-sm">
      <summary className="cursor-pointer font-semibold">Five-year backtest · {ranked.filter(r=>r.test.pct>0).length} of {ranked.length} positive in 2025–26</summary>
      <p className="my-3 text-xs leading-relaxed">Binance USDT perpetual futures · independent simulations, separate from Slack. Each risks up to 0.5% of equity per trade with exposure capped at 1×. Includes historical funding estimates and 7 bps per side. Stress doubles fees and slippage. Trade counts and closed-trade drawdowns cover 2025–26. All unmarked strategies use 15-minute bars.</p>
      <div className="max-h-96 overflow-auto"><table className="w-full min-w-[660px] text-right tabular-nums">
        <thead className="sticky top-0 bg-[var(--ground)]"><tr>{["Pair / rule","2022–24","2025–26","Stress","Trades","Drawdown","All years"].map((h,i)=><th key={h} className={i?"py-2":"text-left"}>{h}</th>)}</tr></thead>
        <tbody>{ranked.map(r=><tr className="border-t border-[var(--line)]" key={r.pair+r.name}>
          <th className="py-2 text-left">{r.pair} · {r.name}</th><td>{pct(r.train.pct)}</td><td className="font-bold">{pct(r.test.pct)}</td><td>{pct(r.test.stress)}</td><td>{r.test.n}</td><td>{pct(r.test.dd)}</td><td>{pct(r.all.pct)}</td>
        </tr>)}</tbody></table></div>
      <p className="mt-3 text-xs">The 4h channel trades breaks of the prior 20 bars. Momentum trades a change in the sign of the seven-day return. Both require 1h and 4h trend agreement. All three positive results include losses in their monthly resampling ranges. Historical simulations cannot establish future profitability.</p>
    </details>
  </section>;
}
