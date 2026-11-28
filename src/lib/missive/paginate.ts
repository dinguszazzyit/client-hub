import { clampConversationLimit } from "@/lib/missive/rate-limit";
import type { MissiveConversation, MissiveHttp, MissiveMessage } from "@/lib/missive/types";

export async function listConversationsSince(
  client: MissiveHttp,
  opts: { mailbox: Record<string, string>; sinceUnix: number; limit?: number; maxPages?: number },
) {
  const limit = clampConversationLimit(opts.limit ?? Number(process.env.MISSIVE_PAGE_LIMIT || 25));
  const maxPages = opts.maxPages ?? 500;
  const out: MissiveConversation[] = [];
  const seen = new Set<string>();
  let until: number | undefined;

  for (let page = 0; page < maxPages; page++) {
    const params = new URLSearchParams({ ...opts.mailbox, limit: String(limit) });
    if (until !== undefined) params.set("until", String(until));
    const data = await client.get<{ conversations?: MissiveConversation[] }>(`/v1/conversations?${params.toString()}`);
    const conversations = data.conversations ?? [];
    if (conversations.length === 0) break;

    let reachedCutoff = false;
    for (const conversation of conversations) {
      if (!conversation?.id) continue;
      if (conversation.last_activity_at < opts.sinceUnix) {
        reachedCutoff = true;
        continue;
      }
      if (!seen.has(conversation.id)) {
        seen.add(conversation.id);
        out.push(conversation);
      }
    }

    const oldest = conversations.reduce(
      (min, conversation) => Math.min(min, conversation.last_activity_at),
      Number.POSITIVE_INFINITY,
    );
    if (conversations.length < limit || reachedCutoff) break;
    const allSame = conversations.every((conversation) => conversation.last_activity_at === conversations[0].last_activity_at);
    const nextUntil = allSame ? oldest - 1 : oldest;
    if (until !== undefined && nextUntil >= until) break;
    until = nextUntil;
  }

  return out;
}

export async function listConversationMessages(
  client: MissiveHttp,
  conversationId: string,
  sinceUnix: number,
) {
  const out: MissiveMessage[] = [];
  const seen = new Set<string>();
  let until: number | undefined;

  for (let page = 0; page < 40; page++) {
    const params = new URLSearchParams({ limit: "10" });
    if (until !== undefined) params.set("until", String(until));
    const data = await client.get<{ messages?: MissiveMessage[] }>(
      `/v1/conversations/${encodeURIComponent(conversationId)}/messages?${params.toString()}`,
    );
    const messages = data.messages ?? [];
    if (messages.length === 0) break;
    let reachedCutoff = false;
    for (const message of messages) {
      if (!message?.id) continue;
      const at = message.delivered_at || message.created_at || 0;
      if (at && at < sinceUnix) {
        reachedCutoff = true;
        continue;
      }
      if (!seen.has(message.id)) {
        seen.add(message.id);
        out.push(message);
      }
    }
    const oldest = messages.reduce(
      (min, message) => Math.min(min, message.delivered_at || message.created_at || min),
      Number.POSITIVE_INFINITY,
    );
    if (messages.length < 10 || reachedCutoff) break;
    const same = messages.every((message) => (message.delivered_at || 0) === (messages[0].delivered_at || 0));
    const nextUntil = same ? oldest - 1 : oldest;
    if (until !== undefined && nextUntil >= until) break;
    until = nextUntil;
  }

  return out;
}

export function mailboxFiltersFromEnv() {
  const team = process.env.MISSIVE_TEAM_ID?.trim();
  if (team) return [{ team_all: team }];
  const labels = (process.env.MISSIVE_SHARED_LABEL_ID || "")
    .split(",")
    .map((label) => label.trim())
    .filter(Boolean);
  if (labels.length) return labels.map((label) => ({ shared_label: label }));
  throw new Error(
    "Set MISSIVE_TEAM_ID or MISSIVE_SHARED_LABEL_ID. GET /v1/conversations requires a mailbox filter such as team_all or shared_label, and limit must be between 2 and 50.",
  );
}
