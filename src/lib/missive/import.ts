import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { agencyDomain } from "@/lib/env";
import { buildMatcher, type MatchResult } from "@/lib/matching/clients";
import { upsertNormalizedMessage } from "@/lib/messages/upsert";
import {
  assigneeEmails,
  collectEmails,
  conversationStatus,
  fieldAddress,
  fieldName,
  messageBody,
  messageRecipients,
  messageTimestamp,
  missiveDirection,
} from "@/lib/missive/map";
import { classifyThread } from "@/lib/classify";
import type { MissiveConversation, MissiveMessage } from "@/lib/missive/types";

export async function loadMissiveContext() {
  const [clients, ams] = await Promise.all([
    prisma.client.findMany({
      select: {
        id: true,
        name: true,
        missiveLabelName: true,
        missiveLabelId: true,
        domains: { select: { domain: true } },
      },
    }),
    prisma.am.findMany(),
  ]);
  const matcher = buildMatcher({
    clients: clients.map((client) => ({
      client,
      domains: client.domains.map((domain) => domain.domain),
    })),
  });
  const amByEmail = new Map(ams.map((am) => [am.email.toLowerCase(), am]));
  return { matcher, amByEmail };
}

export async function importMissiveConversation(
  conversation: MissiveConversation,
  messages: MissiveMessage[],
  ctx: Awaited<ReturnType<typeof loadMissiveContext>>,
) {
  const labels = [
    ...(conversation.shared_labels ?? []),
    ...(conversation.shared_label_names || "")
      .split(",")
      .map((name) => name.trim())
      .filter(Boolean)
      .map((name) => ({ name })),
  ];
  const emails = collectEmails(conversation, messages);
  const match = ctx.matcher.match({ labels, emails });
  if (match?.via === "label" && match.labelId) {
    await rememberLabel(match);
  }

  const amEmails = new Set(ctx.amByEmail.keys());
  const assigneeAmId = await resolveAssignee(conversation, ctx.amByEmail, amEmails);
  const status = conversationStatus(conversation);
  let imported = 0;
  for (const message of messages) {
    if (!message.id) continue;
    const direction = missiveDirection(message, amEmails);
    const bodies = messageBody(message);
    await upsertNormalizedMessage({
      platform: "missive",
      externalId: message.id,
      direction,
      sentAt: messageTimestamp(message),
      subject: message.subject || conversation.latest_message_subject || conversation.subject,
      bodyText: bodies.bodyText,
      bodyHtml: bodies.bodyHtml,
      senderName: fieldName(message.from_field) || message.author?.name || null,
      senderAddress: fieldAddress(message.from_field) || message.author?.email?.toLowerCase() || null,
      recipients: messageRecipients(message),
      sourceUrl: conversation.web_url,
      clientId: match?.client.id ?? null,
        raw: JSON.parse(JSON.stringify(message)) as Prisma.InputJsonValue,
      thread: {
        externalId: conversation.id,
        subject: conversation.subject || conversation.latest_message_subject,
        status,
        sourceUrl: conversation.web_url,
        assigneeAmId,
        raw: {
          id: conversation.id,
          shared_labels: conversation.shared_labels ?? [],
          assignee_emails: conversation.assignee_emails ?? null,
          matched: match ? { via: match.via, clientId: match.client.id } : null,
        },
      },
    });
    imported += 1;
  }

  if (imported === 0) {
    await prisma.thread.upsert({
      where: { platform_externalId: { platform: "missive", externalId: conversation.id } },
      create: {
        platform: "missive",
        externalId: conversation.id,
        clientId: match?.client.id ?? null,
        subject: conversation.subject || conversation.latest_message_subject,
        status,
        sourceUrl: conversation.web_url,
        assigneeAmId,
        lastActivityAt: new Date(conversation.last_activity_at * 1000),
      },
      update: {
        clientId: match?.client.id ?? undefined,
        subject: conversation.subject || conversation.latest_message_subject || undefined,
        status,
        sourceUrl: conversation.web_url || undefined,
        assigneeAmId: assigneeAmId ?? undefined,
      },
    });
  }

  const existing = await prisma.thread.findUnique({
    where: { platform_externalId: { platform: "missive", externalId: conversation.id } },
    select: { id: true, clientId: true, classificationLocked: true, classification: true },
  });
  const clientId = match?.client.id ?? existing?.clientId ?? null;
  let classification = existing?.classification ?? null;
  if (existing && !existing.classificationLocked) {
    const [domains, contacts] = await Promise.all([
      prisma.clientDomain.findMany({ select: { domain: true } }),
      prisma.clientContact.findMany({ select: { email: true } }),
    ]);
    const decision = classifyThread({
      clientId,
      emails,
      clientDomains: domains.map((row) => row.domain),
      contactEmails: contacts.map((row) => row.email),
      subject: conversation.subject || conversation.latest_message_subject,
      preview: messages.map((message) => message.preview || message.subject || "").join("\n"),
    });
    classification = decision.classification;
    await prisma.thread.update({
      where: { id: existing.id },
      data: { clientId, classification: decision.classification, classificationReason: decision.reason },
    });
  }
  return { matched: Boolean(match) || Boolean(clientId), messages: imported, clientId, classification };
}

async function rememberLabel(match: MatchResult) {
  if (!match.labelId) return;
  await prisma.client.updateMany({
    where: { id: match.client.id, OR: [{ missiveLabelId: null }, { missiveLabelId: { not: match.labelId } }] },
    data: { missiveLabelId: match.labelId },
  });
  match.client.missiveLabelId = match.labelId;
}

async function resolveAssignee(
  conversation: MissiveConversation,
  amByEmail: Awaited<ReturnType<typeof loadMissiveContext>>["amByEmail"],
  amEmails: Set<string>,
) {
  const emails = assigneeEmails(conversation);
  for (const email of emails) {
    const existing = amByEmail.get(email);
    if (existing) return existing.id;
  }
  const domain = agencyDomain();
  const agencyEmail = emails.find((email) => email.endsWith(`@${domain}`));
  if (!agencyEmail) return null;
  const assignee = (conversation.assignees ?? []).find((user) => user.email?.toLowerCase() === agencyEmail);
  const am = await prisma.am.upsert({
    where: { email: agencyEmail },
    create: {
      email: agencyEmail,
      name: assignee?.name?.trim() || agencyEmail,
      missiveUserId: assignee?.id,
    },
    update: {
      ...(assignee?.name ? { name: assignee.name } : {}),
      ...(assignee?.id ? { missiveUserId: assignee.id } : {}),
    },
  });
  amByEmail.set(agencyEmail, am);
  amEmails.add(agencyEmail);
  return am.id;
}
