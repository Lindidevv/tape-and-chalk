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

export interface DispatchOptions {
  env?: Record<string, string | undefined>;
  siteUrl?: string;
  fetchImpl?: typeof fetch;
  slackCliPostImpl?: SlackCliPostFn;
  emailTarget?: string;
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

async function runSlackCliPost(params: {
  slackBin: string;
  projectDir: string;
  appId: string;
  teamId?: string;
  channelId: string;
  text: string;
  blocks: Array<Record<string, unknown>>;
}): Promise<{ ok: boolean; ts?: string; channel?: string; error?: string }> {
  const postChunk = (payload: Record<string, unknown>) =>
    new Promise<{ ok: boolean; ts?: string; channel?: string; error?: string }>((resolve) => {
      const args = ["api", "chat.postMessage", `--app=${params.appId}`];
      if (params.teamId) args.push(`--team=${params.teamId}`);
      args.push("--json", JSON.stringify(payload));

      const child = spawn(params.slackBin, args, {
        cwd: params.projectDir,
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
            const parsed = JSON.parse(lines[i]!) as {
              ok?: boolean;
              ts?: string;
              channel?: string;
              error?: string;
            };
            if (typeof parsed.ok === "boolean") {
              resolve({
                ok: parsed.ok,
                ts: parsed.ts,
                channel: parsed.channel,
                error: parsed.error,
              });
              return;
            }
          } catch {
            // scan upward for JSON payload
          }
        }
        resolve({
          ok: false,
          error: `Slack CLI returned non-JSON: ${(stderr || stdout).slice(0, 200)}`,
        });
      });
    });

  // Stay well below Windows's 32 KiB CreateProcess command-line ceiling by threading overflow blocks if large
  const fullPayload = {
    channel: params.channelId,
    text: params.text,
    blocks: params.blocks,
  };
  if (JSON.stringify(fullPayload).length <= 24_000) {
    return postChunk(fullPayload);
  }

  // Split into primary summary blocks + threaded follow-up blocks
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

  // Post overflow blocks cleanly in thread under the primary message
  let chunk: Array<Record<string, unknown>> = [];
  let chunkLen = 256;
  for (const blk of overflowBlocks) {
    const blkLen = JSON.stringify(blk).length + 2;
    if (chunk.length > 0 && chunkLen + blkLen > 22_000) {
      await postChunk({
        channel: params.channelId,
        thread_ts: primaryRes.ts,
        text: "Continued council modifications & details",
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
      text: "Continued council modifications & details",
      blocks: chunk,
    });
  }

  return primaryRes;
}

/**
 * Seam 11: Honest notification dispatcher.
 * - Slack supports 3 transports:
 *   1. `SLACK_WEBHOOK_URL` (Incoming Webhook)
 *   2. `SLACK_BOT_TOKEN` + `SLACK_CHANNEL_ID` (`chat.postMessage` HTTPS)
 *   3. `SLACK_CLI_APP_ID` + `SLACK_CLI_PROJECT_DIR` + `SLACK_CHANNEL_ID` (authenticated local Slack CLI app)
 * - Email (optional secondary channel): sends via `RESEND_API_KEY` + explicit `COUNCIL_EMAIL_TO`.
 * Never reports "sent" without verified HTTP 200 / `{ ok: true }` confirmation.
 */
export async function dispatchCouncilNotifications(
  report: CouncilReport,
  options?: DispatchOptions,
): Promise<CouncilReport["delivery"]> {
  const env = options?.env ?? process.env;
  const fetchFn = options?.fetchImpl ?? fetch;
  const slackCliPost = options?.slackCliPostImpl ?? runSlackCliPost;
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
          slack = {
            status: "sent",
            deliveredAt: new Date().toISOString(),
            channel: json.channel ?? channelId,
            messageId: json.ts,
          };
        }
      } else if (cliAppId && cliProjectDir && channelId) {
        const res = await slackCliPost({
          slackBin: resolveSlackCliBin(env),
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
          slack = {
            status: "sent",
            deliveredAt: new Date().toISOString(),
            channel: res.channel ?? channelId,
            messageId: res.ts,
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
