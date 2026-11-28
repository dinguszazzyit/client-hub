import type { Connector } from "@/lib/connectors/types";

/**
 * Fireflies connector stub.
 *
 * TODO: Pull call transcripts with the Fireflies GraphQL API.
 * - Env: FIREFLIES_API_KEY. Endpoint: https://api.fireflies.ai/graphql
 * - Query transcripts(fromDate, toDate) and map each transcript to one thread
 *   (platform=fireflies, externalId=transcript id) plus one message per transcript
 *   (or per sentence, if we want a finer timeline).
 * - Match the client from attendee email domains, using the same generic-domain rules
 *   as Missive. Organizer on the agency domain is outbound; client attendees inbound.
 * - Fireflies is a recording, not a send channel. createDraft should stay unimplemented.
 */
export const firefliesConnector: Connector = {
  platform: "fireflies",
  async sync() {
    return {
      platform: "fireflies",
      implemented: false,
      ok: true,
      skipped: true,
      message: "Fireflies sync is not implemented yet. Push transcripts through POST /api/ingest.",
    };
  },
};
