import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createMissiveClient } from "@/lib/missive/client";
import type { MissiveConversation, MissiveHttp } from "@/lib/missive/types";

export function shouldAssign(assignees: { email?: string | null }[] | null | undefined) {
  return !(assignees ?? []).some((assignee) => assignee.email?.includes("@"));
}

export function closeConversationPayload(conversationId: string) {
  return { conversations: [{ id: conversationId, close: true }] };
}

export function commentPayload(conversationId: string, text: string) {
  return {
    posts: {
      conversation: conversationId,
      username: "Client Hub",
      markdown: text,
      notification: { title: "Client Hub", body: text.slice(0, 180) },
    },
  };
}

export async function postMissiveComment(conversationId: string, text: string, client?: MissiveHttp) {
  const http = client ?? createMissiveClient();
  await http.post("/v1/posts", commentPayload(conversationId, text));
  await logWrite("missive.comment", conversationId, { text });
}

export async function closeMissiveConversation(conversationId: string, client?: MissiveHttp) {
  const http = client ?? createMissiveClient();
  await http.patch(`/v1/conversations/${encodeURIComponent(conversationId)}`, closeConversationPayload(conversationId));
  await logWrite("missive.close", conversationId, {});
}

/** Assign and label a newly ingested client thread. Never throws. */
export async function writeBackIngest(conversation: MissiveConversation, clientId: string | null, http?: MissiveHttp) {
  if (!clientId || !conversation.id) return;
  try {
    const client = http ?? createMissiveClient();
    const record = await prisma.client.findUnique({
      where: { id: clientId },
      include: { ams: { include: { am: true } } },
    });
    if (!record) return;
    if (shouldAssign(conversation.assignees)) {
      const am = record.ams.map((link) => link.am).find((am) => am.missiveUserId);
      if (am?.missiveUserId) {
        await client.patch(`/v1/conversations/${encodeURIComponent(conversation.id)}`, {
          conversations: [
            {
              id: conversation.id,
              organization: process.env.MISSIVE_ORGANIZATION_ID || conversation.organization?.id,
              add_assignees: [am.missiveUserId],
            },
          ],
        });
        await logWrite("missive.assign", conversation.id, { am: am.email });
      }
    }
    const labeled = (conversation.shared_labels ?? []).some((label) => label.id && label.id === record.missiveLabelId);
    if (record.missiveLabelId && !labeled) {
      await client.patch(`/v1/conversations/${encodeURIComponent(conversation.id)}`, {
        conversations: [
          {
            id: conversation.id,
            organization: process.env.MISSIVE_ORGANIZATION_ID || conversation.organization?.id,
            add_shared_labels: [record.missiveLabelId],
          },
        ],
      });
      await logWrite("missive.label", conversation.id, { label: record.missiveLabelId });
    }
  } catch (error) {
    console.error("missive write-back failed", conversation.id, error instanceof Error ? error.message : error);
    await logWrite("missive.writeback_failed", conversation.id, { error: error instanceof Error ? error.message : "failed" }).catch(() => undefined);
  }
}

export async function writeBackSentReply(input: { conversationId: string; actor: string; at: Date }, client?: MissiveHttp) {
  try {
    const http = client ?? createMissiveClient();
    const when = input.at.toISOString();
    await postMissiveComment(input.conversationId, `Sent from Client Hub by ${input.actor} at ${when}`, http);
    await closeMissiveConversation(input.conversationId, http);
  } catch (error) {
    console.error("missive sent-reply write-back failed", input.conversationId, error instanceof Error ? error.message : error);
    await logWrite("missive.writeback_failed", input.conversationId, {
      error: error instanceof Error ? error.message : "failed",
    }).catch(() => undefined);
  }
}

async function logWrite(action: string, conversationId: string, metadata: Record<string, unknown>) {
  await prisma.auditLog.create({
    data: {
      action,
      actorEmail: "system@dingusandzazzy.com",
      entityType: "missive_conversation",
      entityId: conversationId,
      metadata: metadata as Prisma.InputJsonValue,
    },
  });
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : "failed";
}
