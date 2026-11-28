import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { upsertNormalizedMessage } from "@/lib/messages/upsert";
import {
  BACKFILL_WINDOW_MS,
  INCREMENTAL_OVERLAP_MS,
  LOCK_STALE_MS,
  SYNC_BUDGET_MS,
  needsHistoricalBackfill,
} from "@/lib/missive/checkpoint";
import {
  listQuoCallPage,
  listQuoContacts,
  listQuoConversations,
  listQuoMessagePage,
  listQuoPhoneNumbers,
  parseQuoContact,
  quoConfigured,
} from "@/lib/quo/client";
import { matchQuoParticipants, normalizeClientName, type QuoContactInfo, type QuoMatch, type QuoMatchIndex } from "@/lib/quo/match";
import { normalizePhone } from "@/lib/quo/phone";
import { QuoRateLimiter } from "@/lib/quo/rate-limit";

const SYNC_ID = "quo";

type Checkpoint = {
  phoneIndex: number;
  pageToken: string | null;
  since: string | null;
  conversationId: string | null;
  phase: "messages" | "calls" | null;
  itemPageToken: string | null;
  contactPageToken: string | null;
  contacts: StoredContact[];
};

type StoredContact = { phone: string; emails: string[]; company: string | null };

type QuoConversation = {
  id: string;
  phoneNumberId: string;
  participants: string[];
  lastActivityAt: string | null;
  name: string | null;
};

export type QuoSyncResult = {
  ok: boolean;
  skipped: boolean;
  reason?: string;
  mode: "backfill" | "incremental";
  messages: number;
  conversations: number;
  matched: number;
  unmatched: number;
  finished: boolean;
  backfillComplete: boolean;
  nextCheckpoint: string | null;
  stoppedForBudget: boolean;
};

type SyncOptions = {
  fetchImpl?: typeof fetch;
  now?: Date;
  budgetMs?: number;
  clock?: () => number;
  limiter?: QuoRateLimiter;
};

export async function syncQuo(opts?: typeof fetch | SyncOptions): Promise<QuoSyncResult> {
  const options: SyncOptions = typeof opts === "function" ? { fetchImpl: opts } : (opts ?? {});
  const now = options.now ?? new Date();
  const clock = options.clock ?? Date.now;
  const deadline = clock() + (options.budgetMs ?? SYNC_BUDGET_MS);
  const outOfTime = () => clock() >= deadline;
  const limiter = options.limiter ?? new QuoRateLimiter();
  const fetchImpl = options.fetchImpl ?? fetch;

  const empty = (partial: Partial<QuoSyncResult>): QuoSyncResult => ({
    ok: partial.ok ?? true,
    skipped: partial.skipped ?? false,
    reason: partial.reason,
    mode: partial.mode ?? "backfill",
    messages: partial.messages ?? 0,
    conversations: partial.conversations ?? 0,
    matched: partial.matched ?? 0,
    unmatched: partial.unmatched ?? 0,
    finished: partial.finished ?? false,
    backfillComplete: partial.backfillComplete ?? false,
    nextCheckpoint: partial.nextCheckpoint ?? null,
    stoppedForBudget: partial.stoppedForBudget ?? false,
  });

  if (!quoConfigured()) {
    return empty({ skipped: true, reason: "QUO_API_KEY is not set", finished: true });
  }

  const claimed = await claimLock(now);
  if (!claimed) {
    const state = await prisma.syncState.findUnique({ where: { id: SYNC_ID } });
    return empty({
      skipped: true,
      reason: "Another Quo sync is already running",
      backfillComplete: state?.backfillComplete ?? false,
      nextCheckpoint: checkpointLabel(readCheckpoint(state?.metadata)),
    });
  }

  const state = await prisma.syncState.findUnique({ where: { id: SYNC_ID } });
  const historical = needsHistoricalBackfill(state, now, "incremental");
  const checkpoint = readCheckpoint(state?.metadata);
  const computedSince = historical
    ? new Date(now.getTime() - BACKFILL_WINDOW_MS)
    : new Date((state?.cursor ?? now).getTime() - INCREMENTAL_OVERLAP_MS);
  const resuming = checkpoint.phoneIndex > 0 || Boolean(checkpoint.pageToken) || Boolean(checkpoint.conversationId);
  const since = resuming && checkpoint.since ? new Date(checkpoint.since) : computedSince;
  const result = empty({
    mode: historical ? "backfill" : "incremental",
    backfillComplete: !historical,
  });

  try {
    const index = await loadMatchIndex();
    const contacts = await loadContacts(fetchImpl, limiter, outOfTime, checkpoint);
    if (contacts.stopped) {
      const next = { ...checkpoint, since: since.toISOString(), contactPageToken: contacts.pageToken, contacts: contacts.stored };
      result.stoppedForBudget = true;
      result.nextCheckpoint = checkpointLabel(next);
      await persist(next, { backfillComplete: !historical, lockedAt: null });
      return result;
    }

    const numbers = (await listQuoPhoneNumbers(fetchImpl, limiter)).sort((a, b) => a.id.localeCompare(b.id));
    let phoneIndex = Math.min(checkpoint.phoneIndex, numbers.length);
    let pageToken = checkpoint.pageToken;
    let pending = checkpoint.conversationId ? checkpoint : null;

    for (; phoneIndex < numbers.length; phoneIndex += 1) {
      const number = numbers[phoneIndex];
      if (phoneIndex !== checkpoint.phoneIndex) {
        pageToken = null;
        pending = null;
      }
      let requestToken = pageToken;
      while (!outOfTime()) {
        const page = await listQuoConversations(
          {
            phoneNumberId: number.id,
            pageToken: requestToken,
            updatedAfter: since.toISOString(),
          },
          fetchImpl,
          limiter,
        );
        let reachedFloor = false;
        for (const row of page.items) {
          const conversation = asConversation(row, number.id);
          if (!conversation) continue;
          const activity = parseDate(conversation.lastActivityAt);
          if (activity && activity < since) {
            reachedFloor = true;
            break;
          }
          if (outOfTime()) {
            return await stopForBudget(result, {
              phoneIndex,
              pageToken: requestToken,
              since: since.toISOString(),
              conversationId: null,
              phase: null,
              itemPageToken: null,
              contactPageToken: null,
              contacts: [],
            }, historical);
          }
          try {
            const resume = pending?.conversationId === conversation.id ? pending : null;
            pending = null;
            const imported = await importConversation({
              conversation,
              number,
              contacts: contacts.map,
              index,
              since,
              fetchImpl,
              limiter,
              outOfTime,
              resume,
            });
            if (imported.partial) {
              return await stopForBudget(result, {
                phoneIndex,
                pageToken: requestToken,
                since: since.toISOString(),
                conversationId: conversation.id,
                phase: imported.phase,
                itemPageToken: imported.itemPageToken,
                contactPageToken: null,
                contacts: [],
              }, historical);
            }
            if (!imported.skipped) {
              result.conversations += 1;
              result.messages += imported.messages;
              if (imported.matched) result.matched += 1;
              else result.unmatched += 1;
            }
          } catch (error) {
            result.ok = false;
            result.reason = error instanceof Error ? error.message : "Quo import failed";
          }
        }

        if (reachedFloor || !page.nextPageToken) {
          requestToken = null;
          break;
        }
        requestToken = page.nextPageToken;
        pageToken = requestToken;
        const next: Checkpoint = {
          phoneIndex,
          pageToken: requestToken,
          since: since.toISOString(),
          conversationId: null,
          phase: null,
          itemPageToken: null,
          contactPageToken: null,
          contacts: [],
        };
        result.nextCheckpoint = checkpointLabel(next);
        await persist(next, { backfillComplete: !historical, lockedAt: now });
        if (outOfTime()) {
          return await stopForBudget(result, next, historical);
        }
      }

      if (outOfTime()) {
        return await stopForBudget(result, {
          phoneIndex,
          pageToken: requestToken,
          since: since.toISOString(),
          conversationId: null,
          phase: null,
          itemPageToken: null,
          contactPageToken: null,
          contacts: [],
        }, historical);
      }
    }

    const done: Checkpoint = {
      phoneIndex: 0,
      pageToken: null,
      since: null,
      conversationId: null,
      phase: null,
      itemPageToken: null,
      contactPageToken: null,
      contacts: [],
    };
    result.backfillComplete = true;
    result.finished = true;
    result.nextCheckpoint = null;
    result.stoppedForBudget = false;
    await persist(done, { backfillComplete: true, cursor: now, lockedAt: null });
    return result;
  } catch (error) {
    result.ok = false;
    result.reason = error instanceof Error ? error.message : "Quo sync failed";
    result.finished = false;
    await prisma.syncState.update({ where: { id: SYNC_ID }, data: { lockedAt: null } }).catch(() => undefined);
    return result;
  } finally {
    await prisma.syncState.update({ where: { id: SYNC_ID }, data: { lockedAt: null } }).catch(() => undefined);
  }
}

async function stopForBudget(result: QuoSyncResult, checkpoint: Checkpoint, historical: boolean) {
  result.stoppedForBudget = true;
  result.finished = false;
  result.backfillComplete = !historical;
  result.nextCheckpoint = checkpointLabel(checkpoint);
  await persist(checkpoint, { backfillComplete: !historical, lockedAt: null });
  return result;
}

async function importConversation(input: {
  conversation: QuoConversation;
  number: { id: string; number: string };
  contacts: Map<string, QuoContactInfo>;
  index: QuoMatchIndex;
  since: Date;
  fetchImpl: typeof fetch;
  limiter: QuoRateLimiter;
  outOfTime: () => boolean;
  resume: Checkpoint | null;
}) {
  const ourNumber = normalizePhone(input.number.number);
  const participants = input.conversation.participants
    .map((participant) => normalizePhone(participant))
    .filter((participant): participant is string => Boolean(participant && participant !== ourNumber));
  const match = matchQuoParticipants(participants, input.contacts, input.index);
  const activity = parseDate(input.conversation.lastActivityAt);
  const existing = await prisma.thread.findUnique({
    where: { platform_externalId: { platform: "quo", externalId: input.conversation.id } },
    select: { lastMessageAt: true },
  });
  const unchanged =
    !input.resume &&
    Boolean(existing?.lastMessageAt && activity && existing.lastMessageAt.getTime() === activity.getTime());
  if (unchanged) {
    await applyClassification({
      conversation: input.conversation,
      phoneNumberId: input.number.id,
      participants,
      ourNumber,
      match,
      lastMessageAt: activity,
    });
    return { skipped: true, partial: false, messages: 0, matched: Boolean(match.clientId), phase: null as "messages" | "calls" | null, itemPageToken: null as string | null };
  }

  let phase: "messages" | "calls" = input.resume?.phase === "calls" ? "calls" : "messages";
  let itemPageToken = input.resume?.conversationId === input.conversation.id ? input.resume.itemPageToken : null;
  let messages = 0;
  const subject = input.conversation.name || `Quo ${participants.join(", ") || input.conversation.id}`;

  if (phase === "messages") {
    let token = itemPageToken;
    if (participants.length > 0) {
      for (;;) {
        if (input.outOfTime()) {
          return { skipped: false, partial: true, messages, matched: Boolean(match.clientId), phase: "messages" as const, itemPageToken: token };
        }
        const page = await listQuoMessagePage(
          {
            phoneNumberId: input.number.id,
            participants,
            createdAfter: input.since.toISOString(),
            pageToken: token,
          },
          input.fetchImpl,
          input.limiter,
        );
        for (const item of page.items) {
          if (await importItem({ item, kind: "sms", conversation: input.conversation, phoneNumberId: input.number.id, participants, ourNumber, match, since: input.since, subject })) {
            messages += 1;
          }
        }
        if (!page.nextPageToken) break;
        token = page.nextPageToken;
      }
    }
    phase = "calls";
    itemPageToken = null;
  }

  if (participants.length > 0) {
    let token = phase === "calls" ? itemPageToken : null;
    for (;;) {
      if (input.outOfTime()) {
        return { skipped: false, partial: true, messages, matched: Boolean(match.clientId), phase: "calls" as const, itemPageToken: token };
      }
      const page = await listQuoCallPage(
        {
          phoneNumberId: input.number.id,
          participants,
          createdAfter: input.since.toISOString(),
          pageToken: token,
        },
        input.fetchImpl,
        input.limiter,
      );
      for (const item of page.items) {
        if (await importItem({ item, kind: "call", conversation: input.conversation, phoneNumberId: input.number.id, participants, ourNumber, match, since: input.since, subject })) {
          messages += 1;
        }
      }
      if (!page.nextPageToken) break;
      token = page.nextPageToken;
    }
  }

  await applyClassification({
    conversation: input.conversation,
    phoneNumberId: input.number.id,
    participants,
    ourNumber,
    match,
    lastMessageAt: activity,
    subject,
  });
  return { skipped: false, partial: false, messages, matched: Boolean(match.clientId), phase: null, itemPageToken: null };
}

async function importItem(input: {
  item: Record<string, unknown>;
  kind: "sms" | "call";
  conversation: QuoConversation;
  phoneNumberId: string;
  participants: string[];
  ourNumber: string | null;
  match: QuoMatch;
  since: Date;
  subject: string;
}) {
  const id = stringField(input.item, "id");
  if (!id) return false;
  const sentAt = dateField(input.item, "createdAt") || dateField(input.item, "created_at") || new Date();
  if (sentAt < input.since) return false;
  const direction = quoDirection(input.item, input.ourNumber);
  const peer = input.participants[0] || "";
  await upsertNormalizedMessage({
    platform: "quo",
    externalId: id,
    direction,
    sentAt,
    subject: input.kind === "call" ? "Quo call" : "Quo SMS",
    bodyText: input.kind === "sms" ? textBody(input.item) : callBody(input.item),
    senderAddress: direction === "inbound" ? peer : input.ourNumber || input.phoneNumberId,
    recipients: [{ address: direction === "inbound" ? input.ourNumber || input.phoneNumberId : peer }],
    clientId: input.match.clientId,
    raw: input.item as Prisma.InputJsonValue,
    thread: {
      externalId: input.conversation.id,
      subject: input.subject,
      raw: threadRaw(input.phoneNumberId, input.participants, input.ourNumber),
    },
  });
  return true;
}

async function applyClassification(input: {
  conversation: QuoConversation;
  phoneNumberId: string;
  participants: string[];
  ourNumber: string | null;
  match: QuoMatch;
  lastMessageAt: Date | null;
  subject?: string;
}) {
  const key = { platform: "quo", externalId: input.conversation.id };
  const existing = await prisma.thread.findUnique({ where: { platform_externalId: key } });
  const locked = existing?.classificationLocked ?? false;
  const subject = input.subject || input.conversation.name || existing?.subject || `Quo ${input.participants.join(", ") || input.conversation.id}`;
  const classification = input.match.clientId ? "client" : "not_client";
  const shared = {
    quoPhoneNumberId: input.phoneNumberId,
    subject,
    raw: threadRaw(input.phoneNumberId, input.participants, input.ourNumber),
    ...(input.lastMessageAt ? { lastMessageAt: input.lastMessageAt, lastActivityAt: input.lastMessageAt } : {}),
    ...(locked
      ? {}
      : {
          clientId: input.match.clientId,
          classification,
          classificationReason: input.match.reason,
        }),
  };
  const thread = await prisma.thread.upsert({
    where: { platform_externalId: key },
    create: {
      ...key,
      ...shared,
      clientId: locked ? null : input.match.clientId,
      classification: locked ? classification : classification,
      classificationReason: locked ? input.match.reason : input.match.reason,
    },
    update: shared,
  });
  if (!locked) {
    await prisma.message.updateMany({
      where: { threadId: thread.id },
      data: { clientId: input.match.clientId },
    });
  }
}

function threadRaw(phoneNumberId: string, participants: string[], ourNumber: string | null): Prisma.InputJsonValue {
  return { phoneNumberId, participants, ourNumber };
}

async function loadMatchIndex(): Promise<QuoMatchIndex> {
  const [phones, contacts, domains, clients] = await Promise.all([
    prisma.clientPhone.findMany({ select: { phone: true, clientId: true } }),
    prisma.clientContact.findMany({ select: { email: true, clientId: true } }),
    prisma.clientDomain.findMany({ select: { domain: true, clientId: true } }),
    prisma.client.findMany({ select: { id: true, name: true } }),
  ]);
  const clientIdByPhone = new Map<string, string>();
  for (const row of phones) {
    const phone = normalizePhone(row.phone);
    if (phone && !clientIdByPhone.has(phone)) clientIdByPhone.set(phone, row.clientId);
  }
  const clientIdByEmail = new Map<string, string>();
  const clientIdsByDomain = new Map<string, string[]>();
  const addDomain = (domain: string, clientId: string) => {
    const key = domain.trim().toLowerCase().replace(/^@/, "");
    if (!key) return;
    const list = clientIdsByDomain.get(key) ?? [];
    if (!list.includes(clientId)) list.push(clientId);
    clientIdsByDomain.set(key, list);
  };
  for (const row of contacts) {
    const email = row.email.trim().toLowerCase();
    if (email) clientIdByEmail.set(email, row.clientId);
    const domain = email.split("@")[1];
    if (domain) addDomain(domain, row.clientId);
  }
  for (const row of domains) addDomain(row.domain, row.clientId);
  const clientIdByName = new Map<string, string>();
  for (const client of clients) {
    const name = normalizeClientName(client.name);
    if (name && !clientIdByName.has(name)) clientIdByName.set(name, client.id);
  }
  return { clientIdByPhone, clientIdByEmail, clientIdsByDomain, clientIdByName };
}

async function loadContacts(
  fetchImpl: typeof fetch,
  limiter: QuoRateLimiter,
  outOfTime: () => boolean,
  checkpoint: Checkpoint,
) {
  const stored = [...checkpoint.contacts];
  const map = new Map<string, QuoContactInfo>();
  for (const contact of stored) map.set(contact.phone, { emails: contact.emails, company: contact.company });
  let pageToken = checkpoint.contactPageToken;
  for (;;) {
    if (outOfTime()) return { map, stored, pageToken, stopped: true };
    const page = await listQuoContacts({ pageToken }, fetchImpl, limiter);
    for (const row of page.items) {
      const contact = parseQuoContact(row);
      for (const phone of contact.phones) {
        const key = normalizePhone(phone);
        if (!key || map.has(key)) continue;
        const info = { emails: contact.emails, company: contact.company };
        map.set(key, info);
        stored.push({ phone: key, ...info });
      }
    }
    if (!page.nextPageToken) return { map, stored, pageToken: null, stopped: false };
    pageToken = page.nextPageToken;
  }
}

async function persist(
  checkpoint: Checkpoint,
  data: { backfillComplete: boolean; cursor?: Date; lockedAt: Date | null },
) {
  await prisma.syncState.update({
    where: { id: SYNC_ID },
    data: {
      backfillComplete: data.backfillComplete,
      ...(data.cursor ? { cursor: data.cursor } : {}),
      lockedAt: data.lockedAt,
      metadata: checkpoint as unknown as Prisma.InputJsonValue,
    },
  });
}

function readCheckpoint(metadata: Prisma.JsonValue | null | undefined): Checkpoint {
  const blank: Checkpoint = {
    phoneIndex: 0,
    pageToken: null,
    since: null,
    conversationId: null,
    phase: null,
    itemPageToken: null,
    contactPageToken: null,
    contacts: [],
  };
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return blank;
  const row = metadata as Record<string, unknown>;
  const phoneIndex = typeof row.phoneIndex === "number" && row.phoneIndex >= 0 ? Math.floor(row.phoneIndex) : 0;
  const phase = row.phase === "messages" || row.phase === "calls" ? row.phase : null;
  const contacts = Array.isArray(row.contacts)
    ? row.contacts.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const contact = item as { phone?: unknown; emails?: unknown; company?: unknown };
        if (typeof contact.phone !== "string") return [];
        const emails = Array.isArray(contact.emails) ? contact.emails.filter((email): email is string => typeof email === "string") : [];
        return [{ phone: contact.phone, emails, company: typeof contact.company === "string" ? contact.company : null }];
      })
    : [];
  return {
    phoneIndex,
    pageToken: typeof row.pageToken === "string" ? row.pageToken : null,
    since: typeof row.since === "string" ? row.since : null,
    conversationId: typeof row.conversationId === "string" ? row.conversationId : null,
    phase,
    itemPageToken: typeof row.itemPageToken === "string" ? row.itemPageToken : null,
    contactPageToken: typeof row.contactPageToken === "string" ? row.contactPageToken : null,
    contacts,
  };
}

function checkpointLabel(checkpoint: Checkpoint) {
  if (!checkpoint.pageToken && !checkpoint.conversationId && !checkpoint.contactPageToken && checkpoint.phoneIndex === 0) {
    return null;
  }
  return `phone:${checkpoint.phoneIndex}:page:${checkpoint.pageToken ?? "start"}`;
}

function asConversation(row: Record<string, unknown>, fallbackNumberId: string): QuoConversation | null {
  const id = stringField(row, "id");
  if (!id) return null;
  const participants = Array.isArray(row.participants) ? row.participants.filter((item): item is string => typeof item === "string") : [];
  return {
    id,
    phoneNumberId: stringField(row, "phoneNumberId") || fallbackNumberId,
    participants,
    lastActivityAt: stringField(row, "lastActivityAt") || stringField(row, "updatedAt") || null,
    name: stringField(row, "name") || null,
  };
}

async function claimLock(now: Date) {
  await prisma.syncState.upsert({
    where: { id: SYNC_ID },
    create: { id: SYNC_ID },
    update: {},
  });
  const claimed = await prisma.syncState.updateMany({
    where: {
      id: SYNC_ID,
      OR: [{ lockedAt: null }, { lockedAt: { lt: new Date(now.getTime() - LOCK_STALE_MS) } }],
    },
    data: { lockedAt: now },
  });
  return claimed.count === 1;
}

function quoDirection(item: Record<string, unknown>, ourNumber: string | null): "inbound" | "outbound" {
  const direction = String(item.direction || "").toLowerCase();
  if (direction.includes("out")) return "outbound";
  if (direction.includes("in")) return "inbound";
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
  return parseDate(value);
}

function parseDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function stringField(row: Record<string, unknown>, key: string) {
  const value = row[key];
  return typeof value === "string" && value.trim() ? value.trim() : "";
}
