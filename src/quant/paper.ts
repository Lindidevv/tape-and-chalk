import { evaluateCouncilAgreement, extractNumericLevels, type CouncilReport, type ParsedModelVote } from "./council";
import type { PairScanItem } from "./scanner";

export const PAPER_PAIRS = ["BTC-USD", "ETH-USD", "SOL-USD", "LINK-USD"];

export function distances(p: Pick<ParsedModelVote, "entryZone" | "invalidationLevel" | "targetZone" | "direction">) {
  const entry = extractNumericLevels(p.entryZone);
  const stops = extractNumericLevels(p.invalidationLevel);
  const targets = extractNumericLevels(p.targetZone);
  if (p.direction === "WAIT" || !entry.length || entry.length > 2 || stops.length !== 1 ||
      !targets.length || targets.length > 2) return null;
  const side = p.direction === "LONG" ? 1 : -1;
  const mid = (Math.min(...entry) + Math.max(...entry)) / 2;
  const stop = stops[0]!;
  const first = side === 1 ? Math.min(...targets) : Math.max(...targets);
  const risk = side * (mid - stop);
  const reward = side * (first - mid);
  if (!entry.every(x => side * (x - stop) > 0 && side * (first - x) > 0)) return null;
  return { mid, stop, first, risk, reward, ratio: reward / risk };
}

export function validVotes(votes: ParsedModelVote[]) {
  if (votes.length !== 3) return false;
  const ranges = votes.map(v => extractNumericLevels(v.entryZone));
  return votes.every(v => distances(v) !== null) &&
    Math.max(...ranges.map(a => Math.min(...a))) <= Math.min(...ranges.map(a => Math.max(...a)));
}

export function rejection(report: CouncilReport, item?: PairScanItem, now = Date.now()) {
  const p = report.consensus.recommendedPair;
  const vote = evaluateCouncilAgreement(report.seats);
  if (!vote.reached || !report.consensus.reached || vote.agreedSymbol !== p.symbol ||
      vote.agreedDirection !== p.direction || p.direction === "WAIT") return "No unanimous directional decision";
  if (!item || !PAPER_PAIRS.includes(p.symbol) || item.symbol !== p.symbol ||
      item.mode !== "live" || report.dataMode !== "live" || item.interval !== report.interval)
    return "Missing live four-pair scan";
  const duration = ({ "15m": 15, "1h": 60 } as Record<string, number>)[report.interval];
  const age = now - Date.parse(item.asOf);
  if (!duration || !Number.isFinite(age) || age < 0 || age >= duration * 120000)
    return "Bar expired or unsupported interval";
  if (item.bias !== p.direction) return "Scanner disagrees with direction";
  if (!p.executionTrigger?.trim() || !p.timeStopRule?.trim()) return "Missing trigger or expiry";
  if (!distances(p)) return "Invalid entry, stop or target";
  return null;
}
