import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getSiteUrl } from "../lib/site-url";
import type { CouncilReport, DeliveryChannelStatus } from "../quant/council";
import { buildEmailDigest, buildSlackPayload } from "./formatters";

export type SlackCliPostFn = (params: {
  slackBin: string;
  projectDir: string;
  appId: string;
  teamId?: string;
  channelId: string;
  text: string;
  blocks: Array<Record<string, unknown>>;
}) => Promise<{ ok: boolean; ts?: string; channel?: string; error?: string }>;

export interface SlackUploadFileSpec {
  filePath: string;
  filename: string;
  title: string;
  contentType: string;
}

export type SlackCliUploadFn = (params: {
  slackBin: string;
  projectDir: string;
  appId: string;
  teamId?: string;
  channelId: string;
  files: SlackUploadFileSpec[];
  initialComment: string;
  fetchImpl: typeof fetch;
}) => Promise<{ ok: boolean; fileIds?: string[]; error?: string }>;

export interface DispatchOptions {
  env?: Record<string, string | undefined>;
  siteUrl?: string;
  fetchImpl?: typeof fetch;
  slackCliPostImpl?: SlackCliPostFn;
  slackCliUploadImpl?: SlackCliUploadFn;
  emailTarget?: string;
  pdfPath?: string;
  chartImagePath?: string;
}

function resolveSlackCliBin(env: Record<string, string | undefined>): string {
  const fromEnv = env.SLACK_CLI_BIN?.trim();
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;
  const home = os.homedir();
  const candidates = [
    path.join(home, "AppData", "Local", "slack-cli", "bin", "slack.exe"),
    path.join(home, ".slack-cli", "bin", "slack.exe"),
    path.join(home, ".slack", "bin", "slack"),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return "slack";
}

function runSlackCliJson(
  slackBin: string,
  projectDir: string,
  args: string[],
): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    const child = spawn(slackBin, args, {
      cwd: projectDir,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => {
      stdout += d.toString("utf8");
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString("utf8");
    });
    child.on("error", (err) => {
      resolve({ ok: false, error: `Failed to spawn Slack CLI: ${err.message}` });
    });
    child.on("close", () => {
      const lines = stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      for (let i = lines.length - 1; i >= 0; i--) {
        try {
          const parsed = JSON.parse(lines[i]!) as Record<string, unknown>;
          if (typeof parsed.ok === "boolean") {
            resolve(parsed);
            return;
          }
        } catch {
          // continue scanning upward for JSON output
        }
      }
      resolve({
        ok: false,
        error: `Slack CLI returned non-JSON: ${(stderr || stdout).slice(0, 220)}`,
      });
    });
  });
}

async function runSlackCliPost(params: {
  slackBin: string;
  projectDir: string;
  appId: string;
  teamId?: string;
  channelId: string;
  text: string;
  blocks: Array<Record<string, unknown>>;
}): Promise<{ ok: boolean; ts?: string; channel?: string; error?: string }> {
  const postChunk = async (payload: Record<string, unknown>) => {
    const args = ["api", "chat.postMessage", `--app=${params.appId}`];
    if (params.teamId) args.push(`--team=${params.teamId}`);
    args.push("--json", JSON.stringify(payload));
    const parsed = await runSlackCliJson(params.slackBin, params.projectDir, args);
    return {
      ok: Boolean(parsed.ok),
      ts: typeof parsed.ts === "string" ? parsed.ts : undefined,
      channel: typeof parsed.channel === "string" ? parsed.channel : undefined,
      error: typeof parsed.error === "string" ? parsed.error : undefined,
    };
  };

  // Stay well below Windows's 32 KiB CreateProcess command-line ceiling by threading overflow blocks if large
  const fullPayload = {
    channel: params.channelId,
    text: params.text,
    blocks: params.blocks,
  };
  if (JSON.stringify(fullPayload).length <= 24_000) {
    return postChunk(fullPayload);
  }

  const primaryBlocks: Array<Record<string, unknown>> = [];
  const overflowBlocks: Array<Record<string, unknown>> = [];
  let runningLen = params.text.length + 256;
  for (const blk of params.blocks) {
    const blkLen = JSON.stringify(blk).length + 2;
    if (overflowBlocks.length === 0 && runningLen + blkLen <= 22_000) {
      primaryBlocks.push(blk);
      runningLen += blkLen;
    } else {
      overflowBlocks.push(blk);
    }
  }

  const primaryRes = await postChunk({
    channel: params.channelId,
    text: params.text,
    blocks: primaryBlocks,
  });
  if (!primaryRes.ok || !primaryRes.ts || overflowBlocks.length === 0) {
    return primaryRes;
  }

  let chunk: Array<Record<string, unknown>> = [];
  let chunkLen = 256;
  for (const blk of overflowBlocks) {
    const blkLen = JSON.stringify(blk).length + 2;
    if (chunk.length > 0 && chunkLen + blkLen > 22_000) {
      await postChunk({
        channel: params.channelId,
        thread_ts: primaryRes.ts,
        text: "Continued council details",
        blocks: chunk,
      });
      chunk = [blk];
      chunkLen = 256 + blkLen;
    } else {
      chunk.push(blk);
      chunkLen += blkLen;
    }
  }
  if (chunk.length > 0) {
    await postChunk({
      channel: params.channelId,
      thread_ts: primaryRes.ts,
      text: "Continued council details",
      blocks: chunk,
    });
  }

  return primaryRes;
}

/**
 * Official Slack 3-step External File Upload (`files.getUploadURLExternal` -> binary POST -> `files.completeUploadExternal`)
 * via authenticated local Slack CLI app (`files:write` bot scope).
 */
async function runSlackCliFileUpload(params: {
  slackBin: string;
  projectDir: string;
  appId: string;
  teamId?: string;
  channelId: string;
  files: SlackUploadFileSpec[];
  initialComment: string;
  fetchImpl: typeof fetch;
}): Promise<{ ok: boolean; fileIds?: string[]; error?: string }> {
  const uploaded: Array<{ id: string; title: string }> = [];

  for (const file of params.files) {
    if (!fs.existsSync(file.filePath)) continue;
    const bytes = fs.readFileSync(file.filePath);
    if (bytes.length === 0) continue;

    // Step 1: Request pre-signed edge upload URL (form-encoded positional key=value)
    const getArgs = ["api", "files.getUploadURLExternal", `--app=${params.appId}`];
    if (params.teamId) getArgs.push(`--team=${params.teamId}`);
    getArgs.push(`filename=${file.filename}`, `length=${bytes.length}`);

    const urlRes = await runSlackCliJson(params.slackBin, params.projectDir, getArgs);
    const uploadUrl = typeof urlRes.upload_url === "string" ? urlRes.upload_url : "";
    const fileId = typeof urlRes.file_id === "string" ? urlRes.file_id : "";
    if (!urlRes.ok || !uploadUrl || !fileId) {
      return {
        ok: false,
        error: `files.getUploadURLExternal failed for ${file.filename}: ${String(urlRes.error ?? "missing upload_url")}`,
      };
    }

    // Step 2: Upload raw binary file bytes to Slack's edge upload URL
    const putRes = await params.fetchImpl(uploadUrl, {
      method: "POST",
      headers: { "Content-Type": file.contentType },
      body: bytes,
    });
    if (!putRes.ok) {
      const errBody = await putRes.text().catch(() => "");
      return {
        ok: false,
        error: `Slack file binary POST HTTP ${putRes.status} for ${file.filename}: ${errBody.slice(0, 140)}`,
      };
    }

    uploaded.push({ id: fileId, title: file.title });
  }

  if (uploaded.length === 0) {
    return { ok: false, error: "No readable PDF or chart files to upload." };
  }

  // Step 3: Complete external upload and share directly into the Slack channel
  const completeArgs = ["api", "files.completeUploadExternal", `--app=${params.appId}`];
  if (params.teamId) completeArgs.push(`--team=${params.teamId}`);
  completeArgs.push(
    "--json",
    JSON.stringify({
      files: uploaded,
      channel_id: params.channelId,
      initial_comment: params.initialComment,
    }),
  );

  const compRes = await runSlackCliJson(params.slackBin, params.projectDir, completeArgs);
  if (!compRes.ok) {
    return {
      ok: false,
      error: `files.completeUploadExternal failed: ${String(compRes.error ?? "unknown")}`,
    };
  }

  return { ok: true, fileIds: uploaded.map((u) => u.id) };
}

/**
 * Official Slack 3-step External File Upload via Bot Token HTTPS (`SLACK_BOT_TOKEN`).
 */
async function runSlackBotTokenFileUpload(params: {
  botToken: string;
  channelId: string;
  files: SlackUploadFileSpec[];
  initialComment: string;
  fetchImpl: typeof fetch;
}): Promise<{ ok: boolean; fileIds?: string[]; error?: string }> {
  const uploaded: Array<{ id: string; title: string }> = [];

  for (const file of params.files) {
    if (!fs.existsSync(file.filePath)) continue;
    const bytes = fs.readFileSync(file.filePath);
    if (bytes.length === 0) continue;

    const form = new URLSearchParams({
      filename: file.filename,
      length: String(bytes.length),
    });
    const urlHttp = await params.fetchImpl("https://slack.com/api/files.getUploadURLExternal", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.botToken}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
    });
    const urlJson = (await urlHttp.json()) as {
      ok?: boolean;
      upload_url?: string;
      file_id?: string;
      error?: string;
    };
    if (!urlHttp.ok || !urlJson.ok || !urlJson.upload_url || !urlJson.file_id) {
      return {
        ok: false,
        error: `files.getUploadURLExternal failed: ${urlJson.error ?? `HTTP ${urlHttp.status}`}`,
      };
    }

    const putRes = await params.fetchImpl(urlJson.upload_url, {
      method: "POST",
      headers: { "Content-Type": file.contentType },
      body: bytes,
    });
    if (!putRes.ok) {
      return { ok: false, error: `Slack file binary POST HTTP ${putRes.status}` };
    }

    uploaded.push({ id: urlJson.file_id, title: file.title });
  }

  if (uploaded.length === 0) {
    return { ok: false, error: "No readable PDF or chart files to upload." };
  }

  const compHttp = await params.fetchImpl("https://slack.com/api/files.completeUploadExternal", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${params.botToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      files: uploaded,
      channel_id: params.channelId,
      initial_comment: params.initialComment,
    }),
  });
  const compJson = (await compHttp.json()) as { ok?: boolean; error?: string };
  if (!compHttp.ok || !compJson.ok) {
    return {
      ok: false,
      error: `files.completeUploadExternal failed: ${compJson.error ?? `HTTP ${compHttp.status}`}`,
    };
  }

  return { ok: true, fileIds: uploaded.map((u) => u.id) };
}

// One Slack file share carries both the ticket and its PDF. Never send a text-only swing.
export async function shareSwing(pdf:string, initialComment:string, env:Record<string,string|undefined>=process.env, upload:SlackCliUploadFn=runSlackCliFileUpload):Promise<DeliveryChannelStatus>{
  const {SLACK_CLI_PROJECT_DIR:projectDir,SLACK_CLI_APP_ID:appId,SLACK_CHANNEL_ID:channelId}=env;
  if(!channelId || !fs.existsSync(pdf) || fs.statSync(pdf).size===0) return {status:"failed",error:"Missing PDF or channel"};
  const args={channelId,initialComment,files:[{filePath:pdf,filename:"TapeAndChalk_4H_"+path.basename(pdf),title:"4H swing analysis",contentType:"application/pdf"}],fetchImpl:fetch};
  const result=projectDir&&appId?await upload({...args,slackBin:resolveSlackCliBin(env),projectDir,appId,teamId:env.SLACK_CLI_TEAM_ID}):
    env.SLACK_BOT_TOKEN?await runSlackBotTokenFileUpload({...args,botToken:env.SLACK_BOT_TOKEN}):undefined;
  if(!result?.ok||!result.fileIds?.[0]) return {status:"failed",error:"Slack PDF upload incomplete"};
  return {status:"sent",deliveredAt:new Date().toISOString(),pdfUploaded:true,pdfFileId:result.fileIds[0],pdfPath:pdf};
}

function buildUploadSpecs(
  report: CouncilReport,
  pdfPath?: string,
  chartImagePath?: string,
): { specs: SlackUploadFileSpec[]; comment: string } {
  const pick = report.consensus.recommendedPair;
  const stamp = report.generatedAt.replace(/[:.]/g, "-").slice(0, 16);
  const safeSym = (report.runId.startsWith("test-") ? "TEST_" : "") + pick.symbol.replace(/[^A-Za-z0-9_-]/g, "_");
  const specs: SlackUploadFileSpec[] = [];

  // Upload Hero Chart PNG first (inline preview) + Full 4-Page PDF Dossier right beside it
  if (chartImagePath && fs.existsSync(chartImagePath)) {
    specs.push({
      filePath: chartImagePath,
      filename: `TapeAndChalk_${safeSym}_${report.interval}_Chart_${stamp}.png`,
      title: `${pick.symbol} ${pick.direction} Day-Trade Technical Chart (${report.interval.toUpperCase()})`,
      contentType: "image/png",
    });
  }
  if (pdfPath && fs.existsSync(pdfPath)) {
    specs.push({
      filePath: pdfPath,
      filename: `TapeAndChalk_DayTrade_${safeSym}_${pick.direction}_${stamp}.pdf`,
      title: `Tape & Chalk Day-Trade Technical Analysis Dossier — ${pick.symbol} ${pick.direction} (${report.consensus.combinedConfidence}%)`,
      contentType: "application/pdf",
    });
  }

  const comment = `📊 *Full Day-Trading Technical Analysis Dossier & Annotated Chart* — *${pick.symbol} ${pick.direction}* (${report.consensus.combinedConfidence}% Combined Confidence · ${report.interval.toUpperCase()} Closed Bars). Open the PDF for candlesticks, EMA 9/21/50 + Session VWAP, RSI/MACD, pair comparison, decision rationale, risk arithmetic, 3-model debate & execution checklist.`;
  if (report.runId.startsWith("test-")) {
    for (const file of specs) file.title = "TEST · Historical replay · " + file.title;
    return { specs, comment: "*TEST ONLY · Do not trade.* Historical replay. See the attached decision review and simulated outcome." };
  }
  return { specs, comment };
}

/**
 * Seam 11: Honest notification dispatcher.
 * - Slack supports 3 transports:
 *   1. `SLACK_WEBHOOK_URL` (Incoming Webhook — message only; webhooks cannot upload files)
 *   2. `SLACK_BOT_TOKEN` + `SLACK_CHANNEL_ID` (`chat.postMessage` + external PDF/PNG upload)
 *   3. `SLACK_CLI_APP_ID` + `SLACK_CLI_PROJECT_DIR` + `SLACK_CHANNEL_ID` (authenticated local Slack CLI app + PDF/PNG upload)
 * - Email (optional secondary channel): sends via `RESEND_API_KEY` + explicit `COUNCIL_EMAIL_TO`.
 * Never reports "sent" or "pdfUploaded" without verified HTTP 200 / `{ ok: true }` confirmation.
 */
export async function dispatchCouncilNotifications(
  report: CouncilReport,
  options?: DispatchOptions,
): Promise<CouncilReport["delivery"]> {
  const env = options?.env ?? process.env;
  const fetchFn = options?.fetchImpl ?? fetch;
  const slackCliPost = options?.slackCliPostImpl ?? runSlackCliPost;
  const slackCliUpload = options?.slackCliUploadImpl ?? runSlackCliFileUpload;
  const siteUrl = options?.siteUrl ?? env.NEXT_PUBLIC_SITE_URL ?? getSiteUrl();
  const emailTarget = (options?.emailTarget ?? env.COUNCIL_EMAIL_TO ?? "").trim();

  // 1. Slack Channel Delivery
  let slack: DeliveryChannelStatus = {
    status: "unconfigured",
    error:
      "Set SLACK_WEBHOOK_URL, SLACK_BOT_TOKEN + SLACK_CHANNEL_ID, or SLACK_CLI_APP_ID + SLACK_CLI_PROJECT_DIR + SLACK_CHANNEL_ID in .env.local.",
  };

  const webhookUrl = env.SLACK_WEBHOOK_URL?.trim();
  const botToken = env.SLACK_BOT_TOKEN?.trim();
  const channelId = env.SLACK_CHANNEL_ID?.trim();
  const cliAppId = env.SLACK_CLI_APP_ID?.trim();
  const cliTeamId = env.SLACK_CLI_TEAM_ID?.trim();
  const cliProjectDir = env.SLACK_CLI_PROJECT_DIR?.trim();

  if (webhookUrl || (botToken && channelId) || (cliAppId && cliProjectDir && channelId)) {
    const payload = buildSlackPayload(report, siteUrl);
    const { specs: uploadSpecs, comment: uploadComment } = buildUploadSpecs(
      report,
      options?.pdfPath,
      options?.chartImagePath,
    );

    try {
      if (webhookUrl) {
        const res = await fetchFn(webhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const bodyText = await res.text();
        if (!res.ok) {
          slack = { status: "failed", error: `Slack webhook HTTP ${res.status}: ${bodyText.slice(0, 160)}` };
        } else {
          slack = {
            status: "sent",
            deliveredAt: new Date().toISOString(),
            channel: "incoming-webhook",
            pdfUploaded: false,
            pdfPath: options?.pdfPath,
          };
        }
      } else if (botToken && channelId) {
        const res = await fetchFn("https://slack.com/api/chat.postMessage", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${botToken}`,
          },
          body: JSON.stringify({
            channel: channelId,
            text: payload.text,
            blocks: payload.blocks,
          }),
        });
        const json = (await res.json()) as { ok?: boolean; error?: string; ts?: string; channel?: string };
        if (!res.ok || !json.ok) {
          slack = {
            status: "failed",
            channel: channelId,
            error: `Slack API error: ${json.error ?? `HTTP ${res.status}`}`,
          };
        } else {
          let pdfUploaded = false;
          let pdfFileId: string | undefined;
          let chartFileId: string | undefined;
          let uploadErr: string | undefined;

          if (uploadSpecs.length > 0) {
            const up = await runSlackBotTokenFileUpload({
              botToken,
              channelId: json.channel ?? channelId,
              files: uploadSpecs,
              initialComment: uploadComment,
              fetchImpl: fetchFn,
            });
            if (up.ok && up.fileIds && up.fileIds.length > 0) {
              const hasChart = uploadSpecs.some((s) => s.contentType === "image/png");
              const hasPdf = uploadSpecs.some((s) => s.contentType === "application/pdf");
              if (hasChart) chartFileId = up.fileIds[0];
              if (hasPdf) {
                pdfFileId = hasChart ? up.fileIds[1] : up.fileIds[0];
                pdfUploaded = Boolean(pdfFileId);
              }
            } else {
              uploadErr = up.error;
            }
          }

          slack = {
            status: "sent",
            deliveredAt: new Date().toISOString(),
            channel: json.channel ?? channelId,
            messageId: json.ts,
            pdfUploaded,
            pdfFileId,
            pdfPath: options?.pdfPath,
            chartFileId,
            chartPath: options?.chartImagePath,
            ...(uploadErr ? { error: `Message posted, PDF upload warning: ${uploadErr}` } : {}),
          };
        }
      } else if (cliAppId && cliProjectDir && channelId) {
        const slackBin = resolveSlackCliBin(env);
        const res = await slackCliPost({
          slackBin,
          projectDir: cliProjectDir,
          appId: cliAppId,
          teamId: cliTeamId,
          channelId,
          text: payload.text,
          blocks: payload.blocks,
        });
        if (!res.ok) {
          slack = {
            status: "failed",
            channel: channelId,
            error: `Slack CLI chat.postMessage error: ${res.error ?? "unknown"}`,
          };
        } else {
          let pdfUploaded = false;
          let pdfFileId: string | undefined;
          let chartFileId: string | undefined;
          let uploadErr: string | undefined;

          if (uploadSpecs.length > 0) {
            const up = await slackCliUpload({
              slackBin,
              projectDir: cliProjectDir,
              appId: cliAppId,
              teamId: cliTeamId,
              channelId: res.channel ?? channelId,
              files: uploadSpecs,
              initialComment: uploadComment,
              fetchImpl: fetchFn,
            });
            if (up.ok && up.fileIds && up.fileIds.length > 0) {
              const hasChart = uploadSpecs.some((s) => s.contentType === "image/png");
              const hasPdf = uploadSpecs.some((s) => s.contentType === "application/pdf");
              if (hasChart) chartFileId = up.fileIds[0];
              if (hasPdf) {
                pdfFileId = hasChart ? up.fileIds[1] : up.fileIds[0];
                pdfUploaded = Boolean(pdfFileId);
              }
            } else {
              uploadErr = up.error;
            }
          }

          slack = {
            status: "sent",
            deliveredAt: new Date().toISOString(),
            channel: res.channel ?? channelId,
            messageId: res.ts,
            pdfUploaded,
            pdfFileId,
            pdfPath: options?.pdfPath,
            chartFileId,
            chartPath: options?.chartImagePath,
            ...(uploadErr ? { error: `Message posted, PDF upload warning: ${uploadErr}` } : {}),
          };
        }
      }
    } catch (err) {
      slack = {
        status: "failed",
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  // 2. Optional Email Delivery (Resend HTTPS API — requires BOTH RESEND_API_KEY and explicit COUNCIL_EMAIL_TO)
  let email: DeliveryChannelStatus & { target: string } = {
    target: emailTarget ? "configured" : "",
    status: "unconfigured",
    error: "Optional: set RESEND_API_KEY + COUNCIL_EMAIL_TO in .env.local to also email digests.",
  };

  const resendKey = env.RESEND_API_KEY?.trim();
  if (resendKey && emailTarget) {
    const digest = buildEmailDigest(report, { to: emailTarget, siteUrl });
    const fromAddr = env.COUNCIL_EMAIL_FROM?.trim() || "Tape & Chalk Council <onboarding@resend.dev>";
    try {
      const res = await fetchFn("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${resendKey}`,
        },
        body: JSON.stringify({
          from: fromAddr,
          to: [digest.to],
          subject: digest.subject,
          html: digest.html,
          text: digest.text,
        }),
      });
      const json = (await res.json()) as { id?: string; message?: string };
      if (!res.ok || !json.id) {
        email = {
          target: "configured",
          status: "failed",
          error: `Resend HTTP ${res.status}: ${json.message ?? "Unknown error"}`,
        };
      } else {
        email = {
          target: "configured",
          status: "sent",
          deliveredAt: new Date().toISOString(),
          messageId: json.id,
        };
      }
    } catch (err) {
      email = {
        target: "configured",
        status: "failed",
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  return { slack, email };
}
