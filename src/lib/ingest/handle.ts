import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { buildMatcher } from "@/lib/matching/clients";
import { upsertNormalizedMessage } from "@/lib/messages/upsert";
import type { IngestPayload } from "@/lib/ingest/schema";

export type IngestResult =
  | {
      ok: true;
      status: 200;
      messageId: string;
      threadId: string;
      clientId: string | null;
      upserted: "created" | "updated";
    }
  | { ok: false; status: number; error: string };

export async function handleIngest(payload: IngestPayload): Promise<IngestResult> {
  let clientId = payload.clientId ?? null;
  if (clientId) {
    const client = await prisma.client.findUnique({ where: { id: clientId }, select: { id: true } });
    if (!client) return { ok: false, status: 400, error: "Unknown clientId" };
  } else {
    clientId = await resolveClient(payload);
  }

  let assigneeAmId: string | null = null;
  if (payload.thread.assigneeEmail) {
    const am = await prisma.am.findUnique({
      where: { email: payload.thread.assigneeEmail.toLowerCase() },
      select: { id: true },
    });
    assigneeAmId = am?.id ?? null;
  }

  const saved = await upsertNormalizedMessage({
    platform: payload.platform,
    externalId: payload.externalId,
    direction: payload.direction,
    sentAt: new Date(payload.sentAt),
    subject: payload.subject,
    bodyText: payload.bodyText,
    bodyHtml: payload.bodyHtml,
    senderName: payload.sender?.name,
    senderAddress: payload.sender?.address?.toLowerCase(),
    recipients: payload.recipients?.map((recipient) => ({
      name: recipient.name,
      address: recipient.address?.toLowerCase(),
      field: recipient.field,
    })),
    sourceUrl: payload.sourceUrl,
    clientId,
    raw: payload.raw as Prisma.InputJsonValue | undefined,
    thread: {
      externalId: payload.thread.externalId,
      subject: payload.thread.subject ?? payload.subject,
      status: payload.thread.status,
      sourceUrl: payload.thread.sourceUrl ?? payload.sourceUrl,
      assigneeAmId,
    },
  });

  return {
    ok: true,
    status: 200,
    messageId: saved.messageId,
    threadId: saved.threadId,
    clientId: saved.clientId,
    upserted: saved.created ? "created" : "updated",
  };
}

async function resolveClient(payload: IngestPayload) {
  const clients = await prisma.client.findMany({
    select: {
      id: true,
      name: true,
      missiveLabelName: true,
      missiveLabelId: true,
      domains: { select: { domain: true } },
    },
  });
  const matcher = buildMatcher({
    clients: clients.map((client) => ({
      client,
      domains: client.domains.map((domain) => domain.domain),
    })),
  });
  const emails = [
    payload.sender?.address,
    payload.clientHint?.domain ? `someone@${payload.clientHint.domain}` : undefined,
    ...(payload.recipients ?? []).map((recipient) => recipient.address),
  ].filter((email): email is string => Boolean(email));
  const hintDomain = payload.clientHint?.domain?.replace(/^@/, "");
  if (hintDomain) emails.push(`hint@${hintDomain}`);
  const match = matcher.match({
    labels: payload.clientHint?.label ? [{ name: payload.clientHint.label }] : [],
    emails,
    name: payload.clientHint?.name,
  });
  return match?.client.id ?? null;
}
