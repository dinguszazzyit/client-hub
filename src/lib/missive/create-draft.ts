import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { missiveConfigured } from "@/lib/env";
import { createMissiveClient } from "@/lib/missive/client";
import { assertDraftWillNotSend, buildMissiveDraftPayload, draftRecipients, extractDraftResult } from "@/lib/missive/draft";
import {
  configuredFallbackAddress,
  replyFromName,
  resolveDraftFrom,
} from "@/lib/missive/reply-from";
import { plainTextToHtml, replySubject } from "@/lib/text";

export async function createMissiveDraft(input: {
  actorEmail: string;
  actorName: string;
  clientId: string;
  threadId: string;
  body: string;
  subject?: string;
  fromAddress?: string;
}) {
  const thread = await prisma.thread.findUnique({
    where: { id: input.threadId },
    include: { messages: true, client: true },
  });
  if (!thread || thread.clientId !== input.clientId) {
    return { ok: false as const, status: 404, error: "Thread not found for this client" };
  }
  if (thread.platform !== "missive") {
    return {
      ok: false as const,
      status: 400,
      error: `Drafts for ${thread.platform} are not connected. Only Missive drafts can be created, and nothing is sent automatically.`,
    };
  }

  const recipients = draftRecipients(thread.messages);
  if (recipients.length === 0) {
    return { ok: false as const, status: 400, error: "This thread has no recipient address to draft to." };
  }

  const subject = input.subject?.trim() || replySubject(thread.subject);
  const bodyHtml = plainTextToHtml(input.body);
  const known = await prisma.thread.findMany({
    where: { clientId: input.clientId, replyFromAddress: { not: null } },
    select: { replyFromAddress: true },
    distinct: ["replyFromAddress"],
  });
  const resolved = resolveDraftFrom({
    threadReplyFrom: thread.replyFromAddress,
    requestedFrom: input.fromAddress,
    knownAliases: known.flatMap((row) => (row.replyFromAddress ? [row.replyFromAddress] : [])),
    fallback: configuredFallbackAddress(),
  });
  if (!resolved.ok) {
    return { ok: false as const, status: 400, error: resolved.error };
  }
  const fromAddress = resolved.address;
  const am = await prisma.am.findUnique({ where: { email: fromAddress } });
  const fromName = replyFromName(fromAddress, {
    fallbackAddress: configuredFallbackAddress(),
    fallbackName: process.env.MISSIVE_FROM_NAME,
    amName: am?.name,
  });

  const payload = buildMissiveDraftPayload({
    subject,
    bodyHtml,
    from: { name: fromName, address: fromAddress },
    to: recipients,
    conversationId: thread.externalId,
    organizationId: process.env.MISSIVE_ORGANIZATION_ID?.trim() || undefined,
  });
  assertDraftWillNotSend(payload.drafts);

  if (!missiveConfigured()) {
    const draft = await recordDraft({
      input,
      threadId: thread.id,
      subject,
      bodyHtml,
      recipients,
      status: "failed",
      error: "MISSIVE_API_TOKEN is not set",
      fromAddress,
    });
    return {
      ok: false as const,
      status: 503,
      error: "Missive is not configured (MISSIVE_API_TOKEN is unset). The attempt was written to the audit log. Nothing was sent.",
      draftId: draft.id,
    };
  }

  try {
    const client = createMissiveClient();
    const response = await client.post<unknown>("/v1/drafts", payload);
    const extracted = extractDraftResult(response);
    const draft = await recordDraft({
      input,
      threadId: thread.id,
      subject,
      bodyHtml,
      recipients,
      status: "created",
      externalId: extracted.externalId,
      sourceUrl: extracted.sourceUrl || thread.sourceUrl,
      raw: response,
      fromAddress,
    });
    return {
      ok: true as const,
      status: 201,
      draftId: draft.id,
      externalId: extracted.externalId,
      sourceUrl: extracted.sourceUrl || thread.sourceUrl,
      fromAddress,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Missive draft failed";
    const draft = await recordDraft({
      input,
      threadId: thread.id,
      subject,
      bodyHtml,
      recipients,
      status: "failed",
      error: message,
      fromAddress,
    });
    return {
      ok: false as const,
      status: 502,
      error: `${message} Nothing was sent.`,
      draftId: draft.id,
    };
  }
}

async function recordDraft(args: {
  input: { actorEmail: string; clientId: string; body: string };
  threadId: string;
  subject: string;
  bodyHtml: string;
  recipients: { address: string; name?: string }[];
  fromAddress: string;
  status: "created" | "failed";
  externalId?: string;
  sourceUrl?: string | null;
  error?: string;
  raw?: unknown;
}) {
  return prisma.$transaction(async (tx) => {
    const draft = await tx.draft.create({
      data: {
        platform: "missive",
        externalId: args.externalId,
        threadId: args.threadId,
        clientId: args.input.clientId,
        createdByEmail: args.input.actorEmail,
        subject: args.subject,
        bodyText: args.input.body,
        bodyHtml: args.bodyHtml,
        recipients: args.recipients,
        status: args.status,
        sourceUrl: args.sourceUrl || null,
        error: args.error,
        ...(args.raw ? { raw: args.raw as Prisma.InputJsonValue } : {}),
      },
    });
    await tx.auditLog.create({
      data: {
        action: "draft.create",
        actorEmail: args.input.actorEmail,
        entityType: "draft",
        entityId: draft.id,
        metadata: {
          platform: "missive",
          status: args.status,
          threadId: args.threadId,
          clientId: args.input.clientId,
          externalId: args.externalId ?? null,
          fromAddress: args.fromAddress,
          send: false,
          error: args.error ?? null,
        },
      },
    });
    return draft;
  });
}
