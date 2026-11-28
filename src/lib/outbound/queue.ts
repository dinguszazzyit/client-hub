import { prisma } from "@/lib/prisma";
import type { Viewer } from "@/lib/access";
import { canApproveClient, isAgencyEmail } from "@/lib/access";
import { draftRecipients } from "@/lib/missive/draft";
import { channelForPlatform, isDzEmail } from "@/lib/outbound/policy";

export async function queueOutbound(input: {
  viewer: Viewer;
  threadId: string;
  clientId: string;
  body: string;
  subject?: string;
  fromAddress?: string;
  action: "draft" | "approve";
}) {
  if (input.viewer.kind === "anonymous" || input.viewer.kind === "unassigned") {
    return { ok: false as const, status: 403, error: "Ask an admin to assign you to a client." };
  }
  if (!isAgencyEmail(input.viewer.email)) {
    return { ok: false as const, status: 403, error: "Only a Dingus & Zazzy account can approve a send." };
  }
  if (!canApproveClient(input.viewer, input.clientId)) {
    return { ok: false as const, status: 403, error: "You can only approve sends for clients assigned to you." };
  }

  const thread = await prisma.thread.findUnique({
    where: { id: input.threadId },
    include: { messages: true },
  });
  if (!thread || thread.clientId !== input.clientId) {
    return { ok: false as const, status: 404, error: "Thread not found for this client" };
  }
  const channel = channelForPlatform(thread.platform);
  if (!channel) {
    return { ok: false as const, status: 400, error: "ClickUp and other internal tools are not client channels." };
  }

  const prepared = prepareEnvelope(channel, thread, input.fromAddress);
  if (!prepared.ok) return prepared;

  const approved = input.action === "approve";
  const row = await prisma.outboundMessage.create({
    data: {
      threadId: thread.id,
      clientId: input.clientId,
      channel,
      fromAddress: prepared.fromAddress,
      toAddress: prepared.toAddress,
      subject: input.subject?.trim() || thread.subject,
      body: input.body,
      status: approved ? "approved" : "draft",
      approvedByEmail: approved ? input.viewer.email : null,
      approvedAt: approved ? new Date() : null,
    },
  });
  return { ok: true as const, status: 201, id: row.id, outboundStatus: row.status, channel };
}

function prepareEnvelope(
  channel: string,
  thread: {
    replyFromAddress: string | null;
    quoPhoneNumberId: string | null;
    messages: { direction: string; senderAddress: string | null; senderName: string | null; recipients: unknown; sentAt: Date }[];
  },
  requestedFrom?: string,
): { ok: true; fromAddress: string; toAddress: string } | { ok: false; status: number; error: string } {
  if (channel === "missive_email") {
    const from = (thread.replyFromAddress || requestedFrom || "").trim().toLowerCase();
    if (!from || !isDzEmail(from)) {
      return { ok: false, status: 400, error: "Refusing to send from a non-D&Z address" };
    }
    if (thread.replyFromAddress && from !== thread.replyFromAddress.trim().toLowerCase()) {
      return { ok: false, status: 400, error: "Refusing to send from an address other than the thread's D&Z reply-from address" };
    }
    const recipients = draftRecipients(thread.messages);
    const to = recipients.find((recipient) => recipient.address && !isDzEmail(recipient.address))?.address;
    if (!to) return { ok: false, status: 400, error: "This thread has no client address to send to." };
    return { ok: true, fromAddress: from, toAddress: to.toLowerCase() };
  }
  if (channel === "quo_sms") {
    const from = thread.quoPhoneNumberId?.trim() || "";
    if (!from) return { ok: false, status: 400, error: "This Quo thread has no D&Z phone number id." };
    const inbound = [...thread.messages]
      .filter((message) => message.direction === "inbound" && message.senderAddress)
      .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime())[0];
    if (!inbound?.senderAddress) return { ok: false, status: 400, error: "This thread has no client phone number." };
    return { ok: true, fromAddress: from, toAddress: inbound.senderAddress };
  }
  return { ok: true, fromAddress: (requestedFrom || "unassigned").trim(), toAddress: "client" };
}
