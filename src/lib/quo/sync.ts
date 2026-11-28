import { prisma } from "@/lib/prisma";
import { upsertNormalizedMessage } from "@/lib/messages/upsert";
import { listQuoCalls, listQuoMessages, listQuoPhoneNumbers, quoConfigured } from "@/lib/quo/client";
import { normalizePhone } from "@/lib/quo/phone";

const MAX_REQUESTS = 40;

export async function syncQuo(fetchImpl?: typeof fetch) {
  if (!quoConfigured()) {
    return { ok: true, skipped: true, reason: "QUO_API_KEY is not set", messages: 0 };
  }
  const state = await prisma.syncState.upsert({
    where: { id: "quo" },
    create: { id: "quo" },
    update: {},
  });
  const since = state.cursor ?? new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
  const numbers = await listQuoPhoneNumbers(fetchImpl);
  const phones = await prisma.clientPhone.findMany();
  const byPhone = new Map<string, string>();
  for (const row of phones) {
    const key = normalizePhone(row.phone);
    if (key && !byPhone.has(key)) byPhone.set(key, row.clientId);
  }
  let requests = 1;
  let messages = 0;
  let finished = true;
  for (const number of numbers) {
    for (const [participant, clientId] of byPhone) {
      if (requests >= MAX_REQUESTS) {
        finished = false;
        break;
      }
      const listed = await listQuoMessages(
        { phoneNumberId: number.id, participant, createdAfter: since.toISOString() },
        fetchImpl,
      );
      requests += 1;
      const calls = requests < MAX_REQUESTS
        ? await listQuoCalls({ phoneNumberId: number.id, participant, createdAfter: since.toISOString() }, fetchImpl)
        : [];
      if (requests < MAX_REQUESTS) requests += 1;
      const ourNumber = normalizePhone(number.number);
      for (const item of listed) {
        const saved = await importQuoItem({ item, kind: "sms", clientId, phoneNumberId: number.id, participant, ourNumber });
        if (saved) messages += 1;
      }
      for (const item of calls) {
        const saved = await importQuoItem({ item, kind: "call", clientId, phoneNumberId: number.id, participant, ourNumber });
        if (saved) messages += 1;
      }
    }
    if (!finished) break;
  }
  if (finished) {
    await prisma.syncState.update({ where: { id: "quo" }, data: { cursor: new Date() } });
  }
  return { ok: true, skipped: false, messages, finished };
}

async function importQuoItem(input: {
  item: Record<string, unknown>;
  kind: "sms" | "call";
  clientId: string;
  phoneNumberId: string;
  participant: string;
  ourNumber: string | null;
}) {
  const id = typeof input.item.id === "string" ? input.item.id : "";
  if (!id) return false;
  const direction = quoDirection(input.item, input.ourNumber);
  const sentAt = dateField(input.item, "createdAt") || dateField(input.item, "created_at") || new Date();
  const body = input.kind === "sms" ? textBody(input.item) : callBody(input.item);
  await upsertNormalizedMessage({
    platform: "quo",
    externalId: id,
    direction,
    sentAt,
    subject: input.kind === "call" ? "Quo call" : "Quo SMS",
    bodyText: body,
    senderAddress: direction === "inbound" ? input.participant : input.ourNumber || input.phoneNumberId,
    recipients: [{ address: direction === "inbound" ? input.phoneNumberId : input.participant }],
    clientId: input.clientId,
    raw: input.item as object,
    thread: {
      externalId: `quo:${input.phoneNumberId}:${input.participant}`,
      subject: `Quo ${input.participant}`,
    },
  });
  await prisma.thread.update({
    where: { platform_externalId: { platform: "quo", externalId: `quo:${input.phoneNumberId}:${input.participant}` } },
    data: { quoPhoneNumberId: input.phoneNumberId, clientId: input.clientId },
  });
  return true;
}

function quoDirection(item: Record<string, unknown>, ourNumber: string | null): "inbound" | "outbound" {
  const direction = String(item.direction || item.status || "").toLowerCase();
  if (direction.includes("out") || direction.includes("sent")) return "outbound";
  if (direction.includes("in") || direction.includes("receiv")) return "inbound";
  const from = normalizePhone(typeof item.from === "string" ? item.from : "");
  if (ourNumber && from && from === ourNumber) return "outbound";
  return "inbound";
}

function textBody(item: Record<string, unknown>) {
  for (const key of ["text", "body", "content"]) {
    const value = item[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function callBody(item: Record<string, unknown>) {
  const bits = ["Quo call"];
  if (typeof item.status === "string") bits.push(item.status);
  if (typeof item.duration === "number") bits.push(`${item.duration}s`);
  for (const key of ["summary", "transcript", "callTranscript", "dialogue"]) {
    const value = item[key];
    if (typeof value === "string" && value.trim()) bits.push(value.trim());
  }
  return bits.join("\n");
}

function dateField(item: Record<string, unknown>, key: string) {
  const value = item[key];
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}
