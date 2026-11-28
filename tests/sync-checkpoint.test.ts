import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma";
import {
  needsHistoricalBackfill,
  nextPageUntil,
  sameConversationActivity,
  unreadMessageIds,
} from "../src/lib/missive/checkpoint";
import { syncMissive } from "../src/lib/missive/sync";
import type { MissiveConversation, MissiveHttp, MissiveMessage } from "../src/lib/missive/types";

const now = new Date("2026-11-28T18:00:00.000Z");
const day = 86_400;

function unixDaysAgo(days: number) {
  return Math.floor(now.getTime() / 1000) - days * day;
}

function conversation(id: string, lastActivityAt: number): MissiveConversation {
  return {
    id,
    subject: id,
    last_activity_at: lastActivityAt,
    web_url: `https://example.com/sample/${id}`,
    users: [{ email: "dev@dingusandzazzy.com", closed: false }],
  };
}

function listedMessage(id: string, deliveredAt: number): MissiveMessage {
  return {
    id,
    preview: `preview ${id}`,
    delivered_at: deliveredAt,
    from_field: { name: "Pat Client", address: "pat@vitest-label.example" },
    to_fields: [{ name: "Studio", address: "hi@dingusandzazzy.com" }],
  };
}

describe("checkpoint helpers", () => {
  it("moves the page cursor to the oldest activity", () => {
    expect(nextPageUntil([{ last_activity_at: 50 }, { last_activity_at: 40 }], undefined)).toBe(40);
    expect(nextPageUntil([{ last_activity_at: 40 }, { last_activity_at: 40 }], 40)).toBe(39);
    expect(nextPageUntil([], undefined)).toBeNull();
  });

  it("treats an unchanged Missive activity timestamp as already stored", () => {
    const at = 1_700_000_000;
    expect(sameConversationActivity(new Date(at * 1000), at)).toBe(true);
    expect(sameConversationActivity(new Date(at * 1000), at + 5)).toBe(false);
    expect(sameConversationActivity(null, at)).toBe(false);
  });

  it("drops message ids that are already stored", () => {
    expect(unreadMessageIds(new Set(["a"]), [{ id: "a" }, { id: "b" }]).map((message) => message.id)).toEqual(["b"]);
  });

  it("keeps walking history while the cursor is still at the backfill floor", () => {
    const old = new Date(now.getTime() - 90 * day * 1000);
    expect(needsHistoricalBackfill({ backfillComplete: false, backfillUntil: null, cursor: old }, now, "incremental")).toBe(true);
    expect(
      needsHistoricalBackfill(
        { backfillComplete: true, backfillUntil: null, cursor: new Date(now.getTime() - 60 * 60 * 1000) },
        now,
        "incremental",
      ),
    ).toBe(false);
  });
});

describe("resumable Missive sync", () => {
  const previousTeam = process.env.MISSIVE_TEAM_ID;
  const previousLimit = process.env.MISSIVE_PAGE_LIMIT;
  const previousToken = process.env.MISSIVE_API_TOKEN;

  beforeEach(async () => {
    process.env.MISSIVE_TEAM_ID = "team-test";
    process.env.MISSIVE_PAGE_LIMIT = "2";
    delete process.env.MISSIVE_API_TOKEN;
    await prisma.message.deleteMany({
      where: { OR: [{ externalId: { startsWith: "resume-" } }, { externalId: { startsWith: "skip-" } }] },
    });
    await prisma.thread.deleteMany({
      where: { OR: [{ externalId: { startsWith: "resume-" } }, { externalId: { startsWith: "skip-" } }] },
    });
    await prisma.syncState.upsert({
      where: { id: "missive" },
      create: { id: "missive", backfillComplete: false, backfillUntil: null, lockedAt: null, cursor: null },
      update: { backfillComplete: false, backfillUntil: null, lockedAt: null, cursor: null, metadata: {} },
    });
  });

  afterAll(async () => {
    if (previousTeam === undefined) delete process.env.MISSIVE_TEAM_ID;
    else process.env.MISSIVE_TEAM_ID = previousTeam;
    if (previousLimit === undefined) delete process.env.MISSIVE_PAGE_LIMIT;
    else process.env.MISSIVE_PAGE_LIMIT = previousLimit;
    if (previousToken === undefined) delete process.env.MISSIVE_API_TOKEN;
    else process.env.MISSIVE_API_TOKEN = previousToken;
    await prisma.message.deleteMany({
      where: { OR: [{ externalId: { startsWith: "resume-" } }, { externalId: { startsWith: "skip-" } }] },
    });
    await prisma.thread.deleteMany({
      where: { OR: [{ externalId: { startsWith: "resume-" } }, { externalId: { startsWith: "skip-" } }] },
    });
    await prisma.syncState.update({
      where: { id: "missive" },
      data: { lockedAt: null, backfillUntil: null, backfillComplete: false },
    }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it("resumes from the saved page cursor instead of the newest conversations", async () => {
    const first = unixDaysAgo(1);
    const second = unixDaysAgo(2);
    const third = unixDaysAgo(3);
    const fourth = unixDaysAgo(4);
    const ancient = unixDaysAgo(100);
    const pages = new Map<string, MissiveConversation[]>([
      ["start", [conversation("resume-a", first), conversation("resume-b", second)]],
      [String(second), [conversation("resume-c", third), conversation("resume-d", fourth)]],
      [String(fourth), [conversation("resume-old", ancient)]],
    ]);
    const clock = { t: 1_000_000 };
    let bodies = 0;
    const firstCalls: string[] = [];
    const firstClient = clientFor(pages, firstCalls, () => {
      bodies += 1;
      if (bodies >= 2) clock.t = 9_000_000;
    });

    const partial = await syncMissive({
      mode: "incremental",
      now,
      client: firstClient,
      budgetMs: 5_000,
      clock: () => clock.t,
    });

    expect(partial.stoppedForBudget).toBe(true);
    expect(partial.backfillComplete).toBe(false);
    expect(partial.conversations).toBe(2);
    expect(partial.messages).toBe(2);
    expect(partial.nextCheckpoint).toBe(new Date(second * 1000).toISOString());
    expect(firstCalls.filter((call) => call.startsWith("/v1/conversations?"))).toEqual([
      "/v1/conversations?team_all=team-test&limit=2",
    ]);
    const stored = await prisma.syncState.findUnique({ where: { id: "missive" } });
    expect(stored?.lockedAt).toBeNull();
    expect(stored?.backfillUntil?.toISOString()).toBe(partial.nextCheckpoint);

    const secondCalls: string[] = [];
    const rest = await syncMissive({
      mode: "incremental",
      now,
      client: clientFor(pages, secondCalls),
      budgetMs: 60_000,
      clock: () => 0,
    });

    expect(rest.backfillComplete).toBe(true);
    expect(rest.nextCheckpoint).toBeNull();
    expect(rest.conversations).toBe(2);
    const conversationCalls = secondCalls.filter((call) => call.startsWith("/v1/conversations?"));
    expect(conversationCalls[0]).toContain(`until=${second}`);
    expect(conversationCalls.some((call) => !call.includes("until="))).toBe(false);
    expect(conversationCalls.some((call) => call.includes(`until=${fourth}`))).toBe(true);
    const threads = await prisma.thread.findMany({
      where: { externalId: { startsWith: "resume-" } },
      select: { externalId: true },
    });
    expect(threads.map((thread) => thread.externalId).sort()).toEqual(["resume-a", "resume-b", "resume-c", "resume-d"]);
  });

  it("skips message fetches when last_activity_at is unchanged and skips known message bodies", async () => {
    const activity = unixDaysAgo(0) - 3600;
    const newer = activity + 60;
    let activityAt = activity;
    let messages = [listedMessage("skip-m1", activity)];
    const calls: string[] = [];
    const client: MissiveHttp = {
      async get(path: string) {
        calls.push(path);
        if (path.startsWith("/v1/conversations?")) {
          return { conversations: [conversation("skip-thread", activityAt)] };
        }
        if (path.includes("/messages?")) return { messages };
        if (path.startsWith("/v1/messages/")) {
          const id = decodeURIComponent(path.split("/").pop() || "");
          const message = messages.find((item) => item.id === id);
          return { messages: { ...message, id, body: `<div>${id}</div>` } };
        }
        throw new Error(path);
      },
      async post() {
        throw new Error("drafts are not part of sync");
      },
      async patch() {
        return {};
      },
    };

    const first = await syncMissive({ mode: "incremental", now, client, budgetMs: 60_000, clock: () => 0 });
    expect(first.backfillComplete).toBe(true);
    expect(first.messages).toBe(1);
    const thread = await prisma.thread.findUnique({
      where: { platform_externalId: { platform: "missive", externalId: "skip-thread" } },
    });
    expect(thread?.lastMessageAt?.toISOString()).toBe(new Date(activity * 1000).toISOString());

    calls.length = 0;
    const second = await syncMissive({ mode: "incremental", now, client, budgetMs: 60_000, clock: () => 0 });
    expect(second.conversations).toBe(0);
    expect(calls.some((call) => call.includes("/messages"))).toBe(false);

    activityAt = newer;
    messages = [listedMessage("skip-m1", activity), listedMessage("skip-m2", newer)];
    calls.length = 0;
    const third = await syncMissive({ mode: "incremental", now, client, budgetMs: 60_000, clock: () => 0 });
    expect(third.messages).toBe(1);
    expect(calls.filter((call) => call.startsWith("/v1/messages/"))).toEqual(["/v1/messages/skip-m2"]);
  });

  it("does not start a second sync while the lock is fresh, and does once the lock is stale", async () => {
    await prisma.syncState.update({ where: { id: "missive" }, data: { lockedAt: now } });
    const calls: string[] = [];
    const blocked = await syncMissive({
      mode: "incremental",
      now,
      client: clientFor(new Map(), calls),
      budgetMs: 60_000,
      clock: () => 0,
    });
    expect(blocked.skipped).toBe(true);
    expect(calls).toEqual([]);

    await prisma.syncState.update({
      where: { id: "missive" },
      data: { lockedAt: new Date(now.getTime() - 7 * 60 * 1000) },
    });
    const resumed = await syncMissive({
      mode: "incremental",
      now,
      client: clientFor(new Map([["start", []]]), calls),
      budgetMs: 60_000,
      clock: () => 0,
    });
    expect(resumed.skipped).toBe(false);
    expect(resumed.backfillComplete).toBe(true);
    const state = await prisma.syncState.findUnique({ where: { id: "missive" } });
    expect(state?.lockedAt).toBeNull();
  });
});

function clientFor(
  pages: Map<string, MissiveConversation[]>,
  calls: string[],
  onBody?: () => void,
): MissiveHttp {
  return {
    async get(path: string) {
      calls.push(path);
      if (path.startsWith("/v1/conversations?")) {
        const until = new URL(path, "https://missive.test").searchParams.get("until");
        return { conversations: pages.get(until ?? "start") ?? [] };
      }
      if (path.includes("/messages?")) {
        const id = path.split("/conversations/")[1]?.split("/")[0];
        return { messages: [listedMessage(messageIdFor(id), unixDaysAgo(1))] };
      }
      if (path.startsWith("/v1/messages/")) {
        onBody?.();
        const id = decodeURIComponent(path.split("/").pop() || "");
        return { messages: { id, body: `<div>${id}</div>`, delivered_at: unixDaysAgo(1) } };
      }
      throw new Error(path);
    },
    async post() {
      throw new Error("drafts are not part of sync");
    },
    async patch() {
      return {};
    },
  };
}

function messageIdFor(conversationId: string | undefined) {
  if (conversationId === "resume-a") return "resume-m-a";
  if (conversationId === "resume-b") return "resume-m-b";
  if (conversationId === "resume-c") return "resume-m-c";
  if (conversationId === "resume-d") return "resume-m-d";
  if (conversationId === "resume-old") return "resume-m-old";
  return `resume-m-${conversationId}`;
}
