import { createHmac, timingSafeEqual } from "crypto";
import { createMissiveClient } from "@/lib/missive/client";
import { loadMissiveContext } from "@/lib/missive/import";
import { importConversation } from "@/lib/missive/sync";
import type { MissiveConversation, MissiveHttp } from "@/lib/missive/types";

export function verifyMissiveSignature(rawBody: string, header: string | null, secret: string | undefined) {
  if (!secret || !header) return false;
  const expected = `sha256=${createHmac("sha256", secret).update(rawBody, "utf8").digest("hex")}`;
  const presented = Buffer.from(header.trim().toLowerCase());
  const computed = Buffer.from(expected);
  if (presented.length !== computed.length) return false;
  return timingSafeEqual(presented, computed);
}

export function isDuplicateWrite(error: unknown) {
  return Boolean(error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "P2002");
}

export type WebhookDecision = {
  status: number;
  body: { ok?: boolean; error?: string; handshake?: boolean };
  conversationId?: string;
};

/** Authenticate the raw body. A signed payload with no conversation id is Missive's save-time check. */
export function decideMissiveWebhook(rawBody: string, signature: string | null): WebhookDecision {
  const secret = process.env.MISSIVE_WEBHOOK_SECRET?.trim();
  if (!secret) return { status: 401, body: { error: "MISSIVE_WEBHOOK_SECRET is not set" } };
  if (!verifyMissiveSignature(rawBody, signature, secret)) {
    return { status: 401, body: { error: "Invalid signature" } };
  }
  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return { status: 400, body: { error: "Invalid JSON" } };
  }
  const conversationId = readConversationId(payload);
  if (!conversationId) return { status: 200, body: { ok: true, handshake: true } };
  return { status: 200, body: { ok: true }, conversationId };
}

export async function ingestMissiveWebhookConversation(conversationId: string, client?: MissiveHttp) {
  const http = client ?? createMissiveClient();
  try {
    const fetched = await http.get<{ conversations?: MissiveConversation | MissiveConversation[] }>(
      `/v1/conversations/${encodeURIComponent(conversationId)}`,
    );
    const conversation = Array.isArray(fetched.conversations) ? fetched.conversations[0] : fetched.conversations;
    if (!conversation?.id) {
      console.error("missive webhook: conversation not found", conversationId);
      return { ok: true, missing: true };
    }
    const ctx = await loadMissiveContext();
    const imported = await importConversation(
      http,
      conversation,
      ctx,
      0,
      process.env.MISSIVE_FETCH_BODIES !== "false",
      () => false,
    );
    return { ok: true, ...imported };
  } catch (error) {
    if (isDuplicateWrite(error)) {
      console.error("missive webhook: duplicate write ignored", conversationId);
      return { ok: true, duplicate: true };
    }
    console.error("missive webhook ingest failed", conversationId, error instanceof Error ? error.message : error);
    throw error;
  }
}

function readConversationId(payload: unknown) {
  if (!payload || typeof payload !== "object") return "";
  const conversation = (payload as { conversation?: { id?: unknown } }).conversation;
  return typeof conversation?.id === "string" ? conversation.id : "";
}
