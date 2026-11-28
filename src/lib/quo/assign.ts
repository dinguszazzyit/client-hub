import { isBlockedClientDomain } from "@/lib/constants";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { normalizePhone } from "@/lib/quo/phone";

type PhoneThread = {
  platform: string;
  raw: Prisma.JsonValue | null;
  messages?: { direction: string; senderAddress: string | null; recipients: Prisma.JsonValue }[];
};

export function quoParticipantPhones(thread: PhoneThread) {
  const ours = new Set<string>();
  const found = new Set<string>();
  if (thread.raw && typeof thread.raw === "object" && !Array.isArray(thread.raw)) {
    const raw = thread.raw as { participants?: unknown; ourNumber?: unknown };
    const our = normalizePhone(typeof raw.ourNumber === "string" ? raw.ourNumber : "");
    if (our) ours.add(our);
    if (Array.isArray(raw.participants)) {
      for (const item of raw.participants) {
        const phone = normalizePhone(typeof item === "string" ? item : "");
        if (phone) found.add(phone);
      }
    }
  }
  for (const message of thread.messages ?? []) {
    if (message.direction === "inbound") {
      const phone = normalizePhone(message.senderAddress);
      if (phone) found.add(phone);
    } else if (Array.isArray(message.recipients)) {
      for (const recipient of message.recipients) {
        if (!recipient || typeof recipient !== "object") continue;
        const address = (recipient as { address?: unknown }).address;
        const phone = normalizePhone(typeof address === "string" ? address : "");
        if (phone) found.add(phone);
      }
    }
  }
  for (const phone of ours) found.delete(phone);
  return [...found];
}

export async function markThreadAsClient(input: { threadId: string; clientId: string; addDomain?: boolean }) {
  const thread = await prisma.thread.findUnique({
    where: { id: input.threadId },
    include: { messages: { orderBy: { sentAt: "desc" }, take: 20 } },
  });
  if (!thread) return { ok: false as const, status: 404, error: "Thread not found" };

  await prisma.thread.update({
    where: { id: thread.id },
    data: {
      clientId: input.clientId,
      classification: "client",
      classificationReason: "marked by admin",
      classificationLocked: true,
    },
  });
  await prisma.message.updateMany({ where: { threadId: thread.id }, data: { clientId: input.clientId } });

  const phones = thread.platform === "quo" ? quoParticipantPhones(thread) : [];
  for (const phone of phones) {
    await prisma.clientPhone.upsert({
      where: { phone },
      create: { clientId: input.clientId, phone, label: "Quo" },
      update: { clientId: input.clientId },
    });
  }

  if (input.addDomain && thread.platform !== "quo") {
    const sender = thread.messages.find((message) => message.direction === "inbound" && message.senderAddress)?.senderAddress;
    const domain = sender?.split("@")[1]?.toLowerCase();
    if (sender && domain && isBlockedClientDomain(domain)) {
      const email = sender.trim().toLowerCase();
      await prisma.clientContact.upsert({
        where: { email },
        create: { clientId: input.clientId, email },
        update: { clientId: input.clientId },
      });
    } else if (domain && !isBlockedClientDomain(domain)) {
      await prisma.clientDomain.upsert({
        where: { clientId_domain: { clientId: input.clientId, domain } },
        create: { clientId: input.clientId, domain },
        update: {},
      });
    }
  }

  return { ok: true as const, phones };
}
