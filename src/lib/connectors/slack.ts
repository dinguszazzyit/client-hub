import type { Connector } from "@/lib/connectors/types";

/**
 * Slack connector stub.
 *
 * TODO: Sync with the Slack Web API once a bot is installed for the workspace.
 * - Env: SLACK_BOT_TOKEN. Scopes: channels:history, groups:history, channels:read,
 *   groups:read, users:read, users:read.email.
 * - Store each Slack channel as a channels row (platform=slack, externalId=channel id)
 *   linked to a client. Seed does not know channel ids; add them in the hub or by name.
 * - Page conversations.history and conversations.replies with cursor, and honor Retry-After.
 * - Direction: workspace members are outbound, external Slack Connect users are inbound.
 * - Drafts: Slack has no Missive-style unsent draft. Do not call chat.postMessage from this
 *   hub. createDraft stays refused until a human explicitly chooses a send flow outside sync.
 */
export const slackConnector: Connector = {
  platform: "slack",
  async sync() {
    return {
      platform: "slack",
      implemented: false,
      ok: true,
      skipped: true,
      message: "Slack sync is not implemented yet. Push Slack messages through POST /api/ingest.",
    };
  },
  async createDraft() {
    return {
      ok: false,
      implemented: false,
      error: "Slack drafts are not implemented. Nothing was sent.",
    };
  },
};
