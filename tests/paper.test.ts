import { test } from "node:test";
import assert from "node:assert/strict";
import { extractNumericLevels, type CouncilReport, type ParsedModelVote } from "../src/quant/council";
import { distances, rejection, validVotes } from "../src/quant/paper";
import type { PairScanItem } from "../src/quant/scanner";

test("separates crypto prices from timeframes and indicator lengths", () => {
  assert.deepEqual(extractNumericLevels("15m close below $3456.78"), [3456.78]);
  assert.deepEqual(extractNumericLevels("EMA(21) $97,250 - $98000"), [97250, 98000]);
  assert.deepEqual(extractNumericLevels("15m close below 3456.78"), [3456.78]);
});

const plan = {symbol:"BTC-USD",direction:"LONG",entryZone:"$97000 - $97200",
  invalidationLevel:"$96900",targetZone:"$97500 - $98000",executionTrigger:"limit",timeStopRule:"1h"} as ParsedModelVote;

test("risk uses nearest target and rejects inverted or incompatible plans", () => {
  assert.equal(distances(plan)?.ratio, 2);
  assert.equal(distances({...plan,invalidationLevel:"$97010"}),null);
  assert.equal(distances({...plan,direction:"SHORT",invalidationLevel:"$97300",targetZone:"$96700 - $96500"})?.ratio,2);
  assert.equal(validVotes([plan,plan,{...plan,entryZone:"$97300"}]),false);
  assert.equal(validVotes([plan,plan,plan]),true);
});

test("only fresh, supported, three-seat live data can generate a paper alert", () => {
  const report = {interval:"15m",dataMode:"live",consensus:{reached:true,recommendedPair:plan},
    seats:["gemini","claude","codex"].map(seatId=>({seatId,status:"participated",signedOff:true,finalPick:plan}))} as unknown as CouncilReport;
  const item = {symbol:plan.symbol,interval:"15m",mode:"live",bias:"LONG",asOf:new Date(0).toISOString()} as PairScanItem;
  const now = 20*60000;
  assert.equal(rejection(report,item,now),null);
  assert.ok(rejection(report,item,30*60000));
  assert.ok(rejection(report,{...item,mode:"fixture"},now));
  assert.ok(rejection(report,{...item,bias:"WAIT"},now));
  assert.ok(rejection({...report,seats:report.seats.slice(1)},item,now));
  report.seats[0]!.status="fallback";
  assert.ok(rejection(report,item,now));
});
