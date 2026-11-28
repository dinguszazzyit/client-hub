import type { Connector } from "@/lib/connectors/types";

/**
 * ClickUp connector stub.
 *
 * TODO: Sync task comments for client spaces.
 * - Env: CLICKUP_API_TOKEN, CLICKUP_TEAM_ID.
 * - Map a ClickUp list or space onto a client via channels (platform=clickup, externalId=list id).
 * - GET /api/v2/list/{id}/task and GET /api/v2/task/{id}/comment. Each task is a thread;
 *   each comment is a message. Respect the ClickUp rate limit (100 req/min on most plans).
 * - Direction: comments from members whose email is on the agency domain are outbound.
 * - Drafts: ClickUp comments post immediately. Do not call the comment create endpoint
 *   until there is an explicit draft/hold design. createDraft stays refused.
 */
export const clickupConnector: Connector = {
  platform: "clickup",
  async sync() {
    return {
      platform: "clickup",
      implemented: false,
      ok: true,
      skipped: true,
      message: "ClickUp sync is not implemented yet. Push comments through POST /api/ingest.",
    };
  },
  async createDraft() {
    return {
      ok: false,
      implemented: false,
      error: "ClickUp drafts are not implemented. Nothing was sent.",
    };
  },
};
