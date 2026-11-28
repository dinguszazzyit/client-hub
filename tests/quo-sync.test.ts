import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma";
import { markThreadAsClient, quoParticipantPhones } from "../src/lib/quo/assign";
import { quoFetch } from "../src/lib/quo/client";
import { matchQuoParticipant, matchQuoParticipants, type QuoMatchIndex } from "../src/lib/quo/match";
import { QuoRateLimiter } from "../src/lib/quo/rate-limit";
import { syncQuo } from "../src/lib/quo/sync";

const now = new Date("2026-11-28T18:00:00.000Z");
const prefix = `quo-${Date.now()}`;
const ourNumber = "+15550001111";

function index(partial: Partial<QuoMatchIndex> = {}): QuoMatchIndex {
  return {
    clientIdByPhone: partial.clientIdByPhone ?? new Map(),
    clientIdByEmail: partial.clientIdByEmail ?? new Map(),
    clientIdsByDomain: partial.clientIdsByDomain ?? new Map(),
    clientIdByName: partial.clientIdByName ?? new Map(),
  };
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers });
}

describe("Quo matching and rate limit", () => {
  it("spaces requests at about 10 per second", async () => {
    let t = 0;
    const limiter = new QuoRateLimiter(100, async (ms) => {
      t += ms;
    }, () => t);
    for (let i = 0; i < 11; i += 1) await limiter.acquire();
    expect(t).toBe(1000);
  });

  it("retries a 429 before succeeding", async () => {
    const previous = process.env.QUO_API_KEY;
    process.env.QUO_API_KEY = "test-key";
    let calls = 0;
    const limiter = new QuoRateLimiter(0, async () => undefined, () => 0);
    try {
      const body = await quoFetch<{ data: { id: string }[] }>(
        "/v1/phone-numbers",
        undefined,
        async () => {
          calls += 1;
          if (calls === 1) return json({ message: "slow down" }, 429, { "retry-after": "0" });
          return json({ data: [{ id: "PN1" }] });
        },
        limiter,
      );
      expect(calls).toBe(2);
      expect(body.data[0]?.id).toBe("PN1");
    } finally {
      if (previous === undefined) delete process.env.QUO_API_KEY;
      else process.env.QUO_API_KEY = previous;
    }
  });

  it("matches a phone, then a contact email or domain, then the company name", () => {
    expect(matchQuoParticipant("+1 (555) 222-0000", null, index({ clientIdByPhone: new Map([["+15552220000", "client-phone"]]) }))).toMatchObject({
      clientId: "client-phone",
      reason: "matched by phone",
    });
    expect(
      matchQuoParticipant("+15553330000", { emails: ["pat@acme.test"], company: "Other" }, index({ clientIdByEmail: new Map([["pat@acme.test", "client-email"]]) })),
    ).toMatchObject({ clientId: "client-email", reason: "matched by contact email" });
    expect(
      matchQuoParticipant("+15553330000", { emails: ["pat@acme.test"], company: null }, index({ clientIdsByDomain: new Map([["acme.test", ["client-domain"]]]) })),
    ).toMatchObject({ clientId: "client-domain", reason: "matched by contact domain" });
    expect(
      matchQuoParticipant("+15554440000", { emails: [], company: "Acme Dental, LLC." }, index({ clientIdByName: new Map([["acme dental llc", "client-name"]]) })),
    ).toMatchObject({ clientId: "client-name", reason: "matched by company" });
    expect(matchQuoParticipant("+15556660000", null, index()).reason).toBe("unmatched");
    expect(
      matchQuoParticipants(
        ["+15553330000", "+15554440000"],
        new Map([
          ["+15553330000", { emails: ["a@one.test"], company: null }],
          ["+15554440000", { emails: ["b@two.test"], company: null }],
        ]),
        index({ clientIdsByDomain: new Map([["one.test", ["c1"]], ["two.test", ["c2"]]]) }),
      ).reason,
    ).toBe("unmatched");
  });
});

describe("Quo sync", () => {
  const previousKey = process.env.QUO_API_KEY;

  beforeEach(async () => {
    process.env.QUO_API_KEY = "test-key";
    await prisma.message.deleteMany({ where: { externalId: { startsWith: prefix } } });
    await prisma.thread.deleteMany({ where: { externalId: { startsWith: prefix } } });
    await prisma.clientPhone.deleteMany({ where: { client: { name: { startsWith: prefix } } } });
    await prisma.clientContact.deleteMany({ where: { client: { name: { startsWith: prefix } } } });
    await prisma.clientDomain.deleteMany({ where: { client: { name: { startsWith: prefix } } } });
    await prisma.client.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.syncState.upsert({
      where: { id: "quo" },
      create: { id: "quo", backfillComplete: false, backfillUntil: null, lockedAt: null, cursor: null, metadata: {} },
      update: { backfillComplete: false, backfillUntil: null, lockedAt: null, cursor: null, metadata: {} },
    });
  });

  afterAll(async () => {
    if (previousKey === undefined) delete process.env.QUO_API_KEY;
    else process.env.QUO_API_KEY = previousKey;
    await prisma.message.deleteMany({ where: { externalId: { startsWith: prefix } } });
    await prisma.thread.deleteMany({ where: { externalId: { startsWith: prefix } } });
    await prisma.clientPhone.deleteMany({ where: { client: { name: { startsWith: prefix } } } });
    await prisma.clientContact.deleteMany({ where: { client: { name: { startsWith: prefix } } } });
    await prisma.clientDomain.deleteMany({ where: { client: { name: { startsWith: prefix } } } });
    await prisma.client.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.syncState.update({ where: { id: "quo" }, data: { lockedAt: null, backfillComplete: false, metadata: {} } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it("imports every D&Z number even when client_phones is empty", async () => {
    const calls: string[] = [];
    const participant = "+15557770001";
    const result = await syncQuo({
      now,
      budgetMs: 60_000,
      clock: () => 0,
      limiter: fastLimiter(),
      fetchImpl: fakeQuo({
        calls,
        contacts: [],
        pages: {
          start: {
            data: [conversation(`${prefix}-unmatched`, hoursAgo(2), [participant])],
            nextPageToken: null,
          },
        },
        participant,
      }),
    });

    expect(result.skipped).toBe(false);
    expect(result.backfillComplete).toBe(true);
    expect(result.unmatched).toBe(1);
    expect(calls.some((call) => call.startsWith("/v1/phone-numbers"))).toBe(true);
    expect(calls.some((call) => call.startsWith("/v1/conversations?") && call.includes("phoneNumbers=PN1"))).toBe(true);
    expect(calls.some((call) => call.startsWith("/v1/messages?") && call.includes("participants="))).toBe(true);
    expect(calls.some((call) => call.startsWith("/v1/calls?") && call.includes("participants="))).toBe(true);
    const thread = await prisma.thread.findUnique({
      where: { platform_externalId: { platform: "quo", externalId: `${prefix}-unmatched` } },
    });
    expect(thread?.classification).toBe("not_client");
    expect(thread?.classificationReason).toBe("unmatched");
    expect(thread?.clientId).toBeNull();
    expect(await prisma.message.count({ where: { threadId: thread?.id } })).toBe(2);
  });

  it("matches by phone, contact domain, and company, and skips an unchanged conversation", async () => {
    const phoneClient = await prisma.client.create({ data: { name: `${prefix} Phone`, squad: "Test" } });
    const domainClient = await prisma.client.create({ data: { name: `${prefix} Domain`, squad: "Test" } });
    const companyClient = await prisma.client.create({ data: { name: `${prefix} Dental`, squad: "Test" } });
    await prisma.clientPhone.create({ data: { clientId: phoneClient.id, phone: "+15552220002" } });
    await prisma.clientContact.create({ data: { clientId: domainClient.id, email: `owner@${prefix}.example` } });

    const calls: string[] = [];
    const pages = {
      start: {
        data: [
          conversation(`${prefix}-phone`, hoursAgo(1), ["+15552220002"]),
          conversation(`${prefix}-domain`, hoursAgo(3), ["+15553330002"]),
          conversation(`${prefix}-company`, hoursAgo(4), ["+15554440002"]),
        ],
        nextPageToken: null,
      },
    };
    const contacts = [
      { defaultFields: { phoneNumbers: [{ value: "+15553330002" }], emails: [{ value: `pat@${prefix}.example` }], company: "" } },
      { defaultFields: { phoneNumbers: [{ value: "+15554440002" }], emails: [], company: `${prefix} Dental` } },
    ];
    const first = await syncQuo({
      now,
      budgetMs: 60_000,
      clock: () => 0,
      limiter: fastLimiter(),
      fetchImpl: fakeQuo({ calls, contacts, pages, participant: "+15552220002" }),
    });
    expect(first.matched).toBe(3);
    const stored = await prisma.thread.findMany({
      where: { externalId: { startsWith: prefix } },
      select: { externalId: true, clientId: true, classification: true, classificationReason: true },
    });
    const byId = new Map(stored.map((thread) => [thread.externalId, thread]));
    expect(byId.get(`${prefix}-phone`)).toMatchObject({ clientId: phoneClient.id, classification: "client", classificationReason: "matched by phone" });
    expect(byId.get(`${prefix}-domain`)).toMatchObject({ clientId: domainClient.id, classificationReason: "matched by contact domain" });
    expect(byId.get(`${prefix}-company`)).toMatchObject({ clientId: companyClient.id, classificationReason: "matched by company" });

    calls.length = 0;
    const second = await syncQuo({
      now,
      budgetMs: 60_000,
      clock: () => 0,
      limiter: fastLimiter(),
      fetchImpl: fakeQuo({ calls, contacts, pages, participant: "+15552220002" }),
    });
    expect(second.conversations).toBe(0);
    expect(calls.some((call) => call.startsWith("/v1/messages?"))).toBe(false);
  });

  it("resumes the next conversation page after the time budget", async () => {
    const clock = { t: 0 };
    const calls: string[] = [];
    const pages = {
      start: { data: [conversation(`${prefix}-a`, hoursAgo(1), ["+15558880001"])], nextPageToken: "page-2" },
      "page-2": { data: [conversation(`${prefix}-b`, hoursAgo(2), ["+15558880002"])], nextPageToken: null },
    };
    const partial = await syncQuo({
      now,
      budgetMs: 1_000,
      clock: () => clock.t,
      limiter: fastLimiter(),
      fetchImpl: fakeQuo({
        calls,
        contacts: [],
        pages,
        participant: "+15558880001",
        onCall(path) {
          if (path.startsWith("/v1/calls?")) clock.t = 5_000;
        },
      }),
    });
    expect(partial.stoppedForBudget).toBe(true);
    expect(partial.backfillComplete).toBe(false);
    expect(partial.conversations).toBe(1);
    expect(calls.filter((call) => call.startsWith("/v1/conversations?"))).toEqual([
      expect.stringContaining("phoneNumbers=PN1"),
    ]);
    expect(calls.some((call) => call.includes("pageToken=page-2"))).toBe(false);
    const state = await prisma.syncState.findUnique({ where: { id: "quo" } });
    expect(state?.lockedAt).toBeNull();
    expect(state?.metadata).toMatchObject({ pageToken: "page-2", phoneIndex: 0 });

    calls.length = 0;
    const rest = await syncQuo({
      now,
      budgetMs: 60_000,
      clock: () => 0,
      limiter: fastLimiter(),
      fetchImpl: fakeQuo({ calls, contacts: [], pages, participant: "+15558880002" }),
    });
    expect(rest.backfillComplete).toBe(true);
    expect(rest.conversations).toBe(1);
    expect(calls.some((call) => call.includes("pageToken=page-2"))).toBe(true);
    expect(calls.some((call) => call.startsWith("/v1/conversations?") && !call.includes("pageToken="))).toBe(false);
    const ids = await prisma.thread.findMany({
      where: { externalId: { in: [`${prefix}-a`, `${prefix}-b`] } },
      select: { externalId: true, classification: true },
    });
    expect(ids.map((thread) => thread.externalId).sort()).toEqual([`${prefix}-a`, `${prefix}-b`]);
  });

  it("saves the Quo number when an admin assigns the thread", async () => {
    const client = await prisma.client.create({ data: { name: `${prefix} Assigned`, squad: "Test" } });
    const phone = "+15559990001";
    const thread = await prisma.thread.create({
      data: {
        platform: "quo",
        externalId: `${prefix}-assign`,
        subject: "Quo +15559990001",
        classification: "not_client",
        classificationReason: "unmatched",
        quoPhoneNumberId: "PN1",
        raw: { participants: [phone], ourNumber, phoneNumberId: "PN1" },
      },
    });
    expect(quoParticipantPhones(thread)).toEqual([phone]);
    const marked = await markThreadAsClient({ threadId: thread.id, clientId: client.id });
    expect(marked.ok).toBe(true);
    if (marked.ok) expect(marked.phones).toEqual([phone]);
    const saved = await prisma.clientPhone.findUnique({ where: { phone } });
    expect(saved?.clientId).toBe(client.id);
    const updated = await prisma.thread.findUnique({ where: { id: thread.id } });
    expect(updated?.classification).toBe("client");
    expect(updated?.classificationLocked).toBe(true);
    expect(updated?.clientId).toBe(client.id);
  });
});

function fastLimiter() {
  return new QuoRateLimiter(0, async () => undefined, () => 0);
}

function hoursAgo(hours: number) {
  return new Date(now.getTime() - hours * 60 * 60 * 1000).toISOString();
}

function conversation(id: string, lastActivityAt: string, participants: string[]) {
  return { id, phoneNumberId: "PN1", participants, lastActivityAt, name: id };
}

function fakeQuo(input: {
  calls: string[];
  contacts: unknown[];
  pages: Record<string, { data: unknown[]; nextPageToken: string | null }>;
  participant: string;
  onCall?: (path: string) => void;
}): typeof fetch {
  return (async (url: RequestInfo | URL) => {
    const path = String(url).replace(/^https?:\/\/[^/]+/, "");
    input.calls.push(path);
    input.onCall?.(path);
    if (path.startsWith("/v1/phone-numbers")) return json({ data: [{ id: "PN1", number: ourNumber }] });
    if (path.startsWith("/v1/contacts")) return json({ data: input.contacts, nextPageToken: null });
    if (path.startsWith("/v1/conversations")) {
      const token = new URL(String(url)).searchParams.get("pageToken") ?? "start";
      return json(input.pages[token] ?? { data: [], nextPageToken: null });
    }
    if (path.startsWith("/v1/messages") || path.startsWith("/v1/calls")) {
      const kind = path.startsWith("/v1/calls") ? "call" : "sms";
      const params = new URL(String(url)).searchParams;
      const peer = params.get("participants") || input.participant;
      return json({
        data: [
          {
            id: `${prefix}-${kind}-${peer.replace(/\D/g, "")}`,
            direction: "incoming",
            createdAt: hoursAgo(1),
            text: "hello",
            status: "completed",
          },
        ],
        nextPageToken: null,
      });
    }
    return json({});
  }) as typeof fetch;
}
