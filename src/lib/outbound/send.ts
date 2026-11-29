import { prisma } from "@/lib/prisma";
import { upsertNormalizedMessage } from "@/lib/messages/upsert";
import { createMissiveClient } from "@/lib/missive/client";
import { plainTextToHtml, replySubject } from "@/lib/text";
import { replyFromName } from "@/lib/missive/reply-from";
import { NOT_CONNECTED, assertMissiveSendFrom } from "@/lib/outbound/policy";
import { splitAddresses } from "@/lib/outbound/addresses";
import { writeBackSentReply } from "@/lib/missive/writeback";
import { removeMissiveDraft } from "@/lib/missive/mirror-draft";
import { sendQuoMessage } from "@/lib/quo/client";

const STALE_SENDING_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 3;

export type OutboundSendResult = { externalId: string };

export type OutboundSender = (row: {
  id: string;
  channel: string;
  fromAddress: string;
  toAddress: string;
  cc?: unknown;
  subject: string | null;
  body: string;
  thread: { externalId: string; subject: string | null; replyFromAddress: string | null; platform: string };
}) => Promise<OutboundSendResult>;

export async function claimOutboundSend(id: string, now = new Date()) {
  const stale = new Date(now.getTime() - STALE_SENDING_MS);
  return prisma.outboundMessage.updateMany({
    where: {
      id,
      attempts: { lt: MAX_ATTEMPTS },
      OR: [
        { status: "approved" },
        { status: "sending", externalId: null, updatedAt: { lt: stale } },
      ],
    },
    data: { status: "sending", attempts: { increment: 1 } },
  });
}

export async function sendApprovedOutbound(sender: OutboundSender = defaultSender, now = new Date()) {
  const stale = new Date(now.getTime() - STALE_SENDING_MS);
  const due = await prisma.outboundMessage.findMany({
    where: {
      attempts: { lt: MAX_ATTEMPTS },
      OR: [
        { status: "approved" },
        { status: "sending", externalId: null, updatedAt: { lt: stale } },
      ],
    },
    orderBy: { approvedAt: "asc" },
    take: 10,
    include: { thread: true },
  });

  let sent = 0;
  let failed = 0;
  let skipped = 0;
  for (const row of due) {
    if (row.externalId) {
      await prisma.outboundMessage.update({
        where: { id: row.id },
        data: { status: "sent", sentAt: row.sentAt ?? now, error: null },
      });
      skipped += 1;
      continue;
    }
    const claimed = await claimOutboundSend(row.id, now);
    if (claimed.count !== 1) {
      skipped += 1;
      continue;
    }
    const attempts = row.attempts + 1;
    try {
      assertRow(row);
      const result = await sender({
        id: row.id,
        channel: row.channel,
        fromAddress: row.fromAddress,
        toAddress: row.toAddress,
        cc: row.cc,
        subject: row.subject,
        body: row.body,
        thread: row.thread,
      });
      await prisma.outboundMessage.update({
        where: { id: row.id },
        data: { status: "sent", sentAt: now, externalId: result.externalId, error: null },
      });
      if (row.channel === "missive_email") {
        await removeMissiveDraft(row.id);
        await writeBackSentReply({
          conversationId: row.thread.externalId,
          actor: row.approvedByEmail || "an account manager",
          at: now,
        });
      }
      const to = splitAddresses(row.toAddress);
      const cc = splitAddresses(row.cc);
      await upsertNormalizedMessage({
        platform: platformForChannel(row.channel),
        externalId: result.externalId,
        direction: "outbound",
        sentAt: now,
        subject: row.subject,
        bodyText: row.body,
        senderAddress: row.fromAddress,
        recipients: [...to.map((address) => ({ address, field: "to" as const })), ...cc.map((address) => ({ address, field: "cc" as const }))],
        clientId: row.clientId,
        thread: {
          externalId: row.thread.externalId,
          subject: row.thread.subject,
          sourceUrl: row.thread.sourceUrl,
        },
      });
      sent += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Send failed";
      await prisma.outboundMessage.update({
        where: { id: row.id },
        data: {
          status: attempts >= MAX_ATTEMPTS ? "failed" : "approved",
          error: message,
        },
      });
      failed += 1;
    }
  }
  return { sent, failed, skipped };
}

function assertRow(row: {
  channel: string;
  fromAddress: string;
  thread: { replyFromAddress: string | null };
}) {
  if (row.channel === "missive_email") {
    assertMissiveSendFrom({ fromAddress: row.fromAddress, replyFromAddress: row.thread.replyFromAddress });
  }
}

async function defaultSender(row: {
  channel: string;
  fromAddress: string;
  toAddress: string;
  cc?: unknown;
  subject: string | null;
  body: string;
  thread: { externalId: string; subject: string | null; replyFromAddress: string | null };
}): Promise<OutboundSendResult> {
  if (row.channel === "missive_email") {
    const from = assertMissiveSendFrom({ fromAddress: row.fromAddress, replyFromAddress: row.thread.replyFromAddress });
    const client = createMissiveClient();
    const to = splitAddresses(row.toAddress);
    const cc = splitAddresses(row.cc);
    const payload = {
      drafts: {
        subject: row.subject?.trim() || replySubject(row.thread.subject),
        body: plainTextToHtml(row.body),
        from_field: { address: from, name: replyFromName(from, { fallbackAddress: from, fallbackName: "Dingus & Zazzy" }) },
        to_fields: to.map((address) => ({ address })),
        ...(cc.length ? { cc_fields: cc.map((address) => ({ address })) } : {}),
        conversation: row.thread.externalId,
        send: true,
        quote_previous_message: false,
      },
    };
    const response = await client.post<unknown>("/v1/drafts", payload);
    const externalId = readId(response) || `missive-send-${row.thread.externalId}`;
    return { externalId };
  }
  if (row.channel === "quo_sms") {
    const sent = await sendQuoMessage({ from: row.fromAddress, to: row.toAddress, content: row.body });
    return { externalId: sent.id };
  }
  if (row.channel === "slack" || row.channel === "teams" || row.channel === "monday") {
    throw new Error(NOT_CONNECTED);
  }
  throw new Error(NOT_CONNECTED);
}

function readId(json: unknown) {
  if (!json || typeof json !== "object") return "";
  const root = json as Record<string, unknown>;
  const drafts = root.drafts ?? root.messages ?? root;
  const record = Array.isArray(drafts) ? drafts[0] : drafts;
  if (!record || typeof record !== "object") return "";
  const id = (record as { id?: unknown }).id;
  return typeof id === "string" ? id : "";
}

function platformForChannel(channel: string) {
  if (channel === "missive_email") return "missive";
  if (channel === "quo_sms") return "quo";
  return channel;
}
