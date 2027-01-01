import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { decisionPage, decisionStyle, safe } from "../src/notify/decision";
import { resolveHeadlessBrowserBin, runBrowserCommand } from "../src/notify/pdf-report";
import type { CouncilReport } from "../src/quant/council";

function notes(report: CouncilReport) {
  const p = report.consensus.recommendedPair;
  const sections = report.seats.filter(s => s.status !== "unavailable").map(s =>
    `<h3>${safe(s.family)} · ${safe(s.finalPick.symbol)} ${safe(s.finalPick.direction)}</h3>
    <p>${safe(s.technicalAnalysis)}</p><p>${safe(s.otherAnalysis)}</p>`);
  return `<article><b>TAPE &amp; CHALK &nbsp; / &nbsp; ORIGINAL NOTES &nbsp; / &nbsp; ${safe(report.runId)}</b>
    <h2>${safe(p.symbol)} · ${safe(p.direction)} &nbsp; / &nbsp; Historical analysis</h2>
    <p>These are the models’ original assessments. Their claims and proposed levels may differ from the final plan.</p>
    ${p.executionTrigger ? "<h3>Entry conditions</h3><p>"+safe(p.executionTrigger)+"</p>" : ""}
    <p>${safe(p.timeStopRule || p.timeHorizon || "")}</p>
    ${sections.join("")}<h3>Counterargument</h3><p>${safe(report.consensus.strongestDissent || "None saved")}</p></article>`;
}

async function review() {
  const dir = path.resolve("data/council/history");
  const reports = fs.readdirSync(dir).filter(f => f.endsWith(".json")).sort()
    .map(f => JSON.parse(fs.readFileSync(path.join(dir,f),"utf8")) as CouncilReport)
    .filter(r => r.delivery.slack.status === "sent" && r.consensus.recommendedPair.direction !== "WAIT");
  const browser = resolveHeadlessBrowserBin();
  if (!browser || !reports.length) throw new Error("Requires Chrome or Edge and saved Slack alerts");
  const html = path.join(dir,"reviews.html");
  const pdf = path.join(dir,"reviews.pdf");
  fs.writeFileSync(html, `<!doctype html><meta charset="utf-8"><style>
    @page{size:letter;margin:0}body{margin:0;print-color-adjust:exact;-webkit-print-color-adjust:exact}
    article{padding:.42in .53in;font:13px/1.45 Arial;color:#152c3a;break-after:page}
    article:last-child{break-after:auto}article h3{color:#056357;break-after:avoid}article b{font-size:11px}
    ${decisionStyle}</style><body>${reports.map(r=>decisionPage(r,null,true)+notes(r)).join("")}</body>`);
  const result = await runBrowserCommand(browser, ["--headless=new","--disable-gpu","--no-pdf-header-footer",
    "--print-to-pdf="+pdf,pathToFileURL(html).href]);
  if (!result.ok) throw new Error(result.error);
  console.log(reports.length, "alerts reviewed in", pdf);
}
review().catch(e => {console.error(e);process.exitCode=1;});
