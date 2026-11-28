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
  });
}

async function recomputeThread(
  tx: Prisma.TransactionClient,
  threadId: string,
  status: string,
) {
  const [latest, lastInbound, lastOutbound] = await Promise.all([
    tx.message.findFirst({ where: { threadId }, orderBy: { sentAt: "desc" } }),
    tx.message.findFirst({ where: { threadId, direction: "inbound" }, orderBy: { sentAt: "desc" } }),
    tx.message.findFirst({ where: { threadId, direction: "outbound" }, orderBy: { sentAt: "desc" } }),
  ]);
  const replyFromAddress = lastInbound
    ? selectReplyFromAddress({
        recipients: readRecipients(lastInbound.recipients),
        bodyText: lastInbound.bodyText,
        subject: lastInbound.subject,
        agencyDomain: agencyDomain(),
        aliases: configuredAliases(),
      })
    : null;
  await tx.thread.update({
    where: { id: threadId },
    data: {
      lastActivityAt: latest?.sentAt ?? null,
      lastInboundAt: lastInbound?.sentAt ?? null,
      lastOutboundAt: lastOutbound?.sentAt ?? null,
      needsReply: status === "open" && latest?.direction === "inbound",
      replyFromAddress,
    },
  });
}
