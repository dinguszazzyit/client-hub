import { Prisma } from "@prisma/client";
import { agencyDomain } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { configuredAliases, readRecipients, selectReplyFromAddress } from "@/lib/missive/reply-from";

export type NormalizedRecipient = {
  name?: string | null;
  address?: string | null;
  field?: "to" | "cc" | "bcc" | null;
};

export type NormalizedMessageInput = {
  platform: string;
  externalId: string;
  direction: "inbound" | "outbound";
  sentAt: Date;
  subject?: string | null;
  bodyText?: string | null;
  bodyHtml?: string | null;
  senderName?: string | null;
  senderAddress?: string | null;
  recipients?: NormalizedRecipient[];
  sourceUrl?: string | null;
  clientId?: string | null;
  sample?: boolean;
  raw?: Prisma.InputJsonValue | null;
  thread: {
    externalId: string;
    subject?: string | null;
    status?: "open" | "closed";
    sourceUrl?: string | null;
    assigneeAmId?: string | null;
    sample?: boolean;
    raw?: Prisma.InputJsonValue | null;
  };
};

function cleanRecipients(recipients: NormalizedRecipient[] | undefined) {
  return (recipients ?? [])
    .map((recipient) => ({
      ...(recipient.name ? { name: recipient.name } : {}),
      ...(recipient.address ? { address: recipient.address } : {}),
      ...(recipient.field === "to" || recipient.field === "cc" || recipient.field === "bcc"
        ? { field: recipient.field }
        : {}),
    }))
    .filter((recipient) => recipient.name || recipient.address);
}

export async function upsertNormalizedMessage(input: NormalizedMessageInput) {
  return prisma.$transaction(async (tx) => {
    const threadKey = { platform: input.platform, externalId: input.thread.externalId };
    const existingThread = await tx.thread.findUnique({
      where: { platform_externalId: threadKey },
    });
    const status = input.thread.status ?? (existingThread?.status as "open" | "closed" | undefined) ?? "open";
    const thread = await tx.thread.upsert({
      where: { platform_externalId: threadKey },
      create: {
        platform: input.platform,
        externalId: input.thread.externalId,
        clientId: input.clientId || null,
        subject: input.thread.subject || input.subject || null,
        status,
        sourceUrl: input.thread.sourceUrl || null,
        assigneeAmId: input.thread.assigneeAmId || null,
        sample: input.thread.sample ?? input.sample ?? false,
        ...(input.thread.raw !== undefined && input.thread.raw !== null ? { raw: input.thread.raw } : {}),
      },
      update: {
        clientId: input.clientId || existingThread?.clientId || null,
        subject: input.thread.subject || existingThread?.subject || input.subject || null,
        status,
        sourceUrl: input.thread.sourceUrl || existingThread?.sourceUrl || null,
        assigneeAmId: input.thread.assigneeAmId || existingThread?.assigneeAmId || null,
        sample: input.thread.sample ?? existingThread?.sample ?? false,
        ...(input.thread.raw !== undefined && input.thread.raw !== null ? { raw: input.thread.raw } : {}),
      },
    });

    const messageKey = { platform: input.platform, externalId: input.externalId };
    const existingMessage = await tx.message.findUnique({
      where: { platform_externalId: messageKey },
    });
    const recipients = cleanRecipients(input.recipients) as Prisma.InputJsonValue;
    const message = await tx.message.upsert({
      where: { platform_externalId: messageKey },
      create: {
        platform: input.platform,
        externalId: input.externalId,
        threadId: thread.id,
        clientId: input.clientId || thread.clientId,
        direction: input.direction,
        senderName: input.senderName || null,
        senderAddress: input.senderAddress || null,
        recipients,
        subject: input.subject || null,
        bodyText: input.bodyText || null,
        bodyHtml: input.bodyHtml || null,
        sentAt: input.sentAt,
        sourceUrl: input.sourceUrl || thread.sourceUrl,
        sample: input.sample ?? false,
        ...(input.raw ? { raw: input.raw } : {}),
      },
      update: {
        threadId: thread.id,
        clientId: input.clientId || thread.clientId,
        direction: input.direction,
        senderName: input.senderName || null,
        senderAddress: input.senderAddress || null,
        recipients,
        subject: input.subject || null,
        bodyText: input.bodyText || null,
        bodyHtml: input.bodyHtml || null,
        sentAt: input.sentAt,
        sourceUrl: input.sourceUrl || thread.sourceUrl,
        sample: input.sample ?? existingMessage?.sample ?? false,
        ...(input.raw ? { raw: input.raw } : {}),
      },
    });

    await recomputeThread(tx, thread.id, status);
    return {
      threadId: thread.id,
      messageId: message.id,
      created: !existingMessage,
      clientId: input.clientId || thread.clientId,
    };
  }, { maxWait: 2_000, timeout: 8_000 });
}

async function recomputeThread(
  tx: Prisma.TransactionClient,
  threadId: string,
  status: string,
) {
  const [summary] = await tx.$queryRaw<
    {
      latest: Date | null;
      direction: string | null;
      inbound: Date | null;
      outbound: Date | null;
      recipients: unknown;
      body: string | null;
      subject: string | null;
    }[]
  >`
    SELECT
      latest.sent_at AS latest,
      latest.direction AS direction,
      inbound.sent_at AS inbound,
      inbound.recipients AS recipients,
      inbound.body_text AS body,
      inbound.subject AS subject,
      outbound.sent_at AS outbound
    FROM (SELECT 1) AS anchor
    LEFT JOIN LATERAL (
      SELECT sent_at, direction FROM messages WHERE thread_id = ${threadId} ORDER BY sent_at DESC, id DESC LIMIT 1
    ) latest ON true
    LEFT JOIN LATERAL (
      SELECT sent_at, recipients, body_text, subject
      FROM messages WHERE thread_id = ${threadId} AND direction = 'inbound'
      ORDER BY sent_at DESC, id DESC LIMIT 1
    ) inbound ON true
    LEFT JOIN LATERAL (
      SELECT sent_at FROM messages WHERE thread_id = ${threadId} AND direction = 'outbound'
      ORDER BY sent_at DESC, id DESC LIMIT 1
    ) outbound ON true
  `;
  const replyFromAddress = summary?.inbound
    ? selectReplyFromAddress({
        recipients: readRecipients(summary.recipients),
        bodyText: summary.body,
        subject: summary.subject,
        agencyDomain: agencyDomain(),
        aliases: configuredAliases(),
      })
    : null;
  await tx.thread.update({
    where: { id: threadId },
    data: {
      lastActivityAt: summary?.latest ?? null,
      lastInboundAt: summary?.inbound ?? null,
      lastOutboundAt: summary?.outbound ?? null,
      needsReply: status === "open" && summary?.direction === "inbound",
      replyFromAddress,
    },
  });
}
