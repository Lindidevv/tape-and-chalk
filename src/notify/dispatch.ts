import { getSiteUrl } from "../lib/site-url";
import type { CouncilReport, DeliveryChannelStatus } from "../quant/council";
import { buildEmailDigest, buildSlackPayload } from "./formatters";

export interface DispatchOptions {
  env?: Record<string, string | undefined>;
  siteUrl?: string;
  fetchImpl?: typeof fetch;
  emailTarget?: string;
}

/**
 * Seam 11: Honest notification dispatcher.
 * - Slack: sends via `SLACK_WEBHOOK_URL` (Incoming Webhook) OR `SLACK_BOT_TOKEN` + `SLACK_CHANNEL_ID` (`chat.postMessage`).
 * - Email (optional secondary channel): sends via `RESEND_API_KEY` + explicit `COUNCIL_EMAIL_TO` (never hardcodes personal PII).
 * Never reports "sent" without verified HTTP 200 / `{ ok: true }` confirmation.
 */
export async function dispatchCouncilNotifications(
  report: CouncilReport,
  options?: DispatchOptions,
): Promise<CouncilReport["delivery"]> {
  const env = options?.env ?? process.env;
  const fetchFn = options?.fetchImpl ?? fetch;
  const siteUrl = options?.siteUrl ?? env.NEXT_PUBLIC_SITE_URL ?? getSiteUrl();
  const emailTarget = (options?.emailTarget ?? env.COUNCIL_EMAIL_TO ?? "").trim();

  // 1. Slack Channel Delivery
  let slack: DeliveryChannelStatus = {
    status: "unconfigured",
    error: "Set SLACK_WEBHOOK_URL (or SLACK_BOT_TOKEN + SLACK_CHANNEL_ID) in .env.local to post automatically.",
  };

  const webhookUrl = env.SLACK_WEBHOOK_URL?.trim();
  const botToken = env.SLACK_BOT_TOKEN?.trim();
  const channelId = env.SLACK_CHANNEL_ID?.trim();

  if (webhookUrl || (botToken && channelId)) {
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
