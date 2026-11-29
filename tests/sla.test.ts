import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma";
import { adminStatus } from "../src/lib/access";
import { discardOutbound } from "../src/lib/outbound/queue";
import { getAdminAnalytics } from "../src/lib/sla/analytics";
import {
  businessMinutesBetween,
  resolveSlaHours,
  slaStatus,
  STUDIO_SLA,
  zonedTimeToUtc,
  type SlaClock,
} from "../src/lib/sla/clock";
import { validateSlaSettings } from "../src/lib/sla/settings";

const clock: SlaClock = {
  timezone: "America/Cancun",
  businessDays: [1, 2, 3, 4, 5],
  startMinute: 9 * 60,
  endMinute: 18 * 60,
};

const at = (year: number, month: number, day: number, minute: number, zone = clock.timezone) =>
  zonedTimeToUtc(year, month, day, minute, zone);

describe("business hours", () => {
  it("counts only the open part of a weekday", () => {
    expect(businessMinutesBetween(at(2026, 11, 23, 10 * 60), at(2026, 11, 23, 12 * 60), clock)).toBe(120);
    expect(businessMinutesBetween(at(2026, 11, 27, 17 * 60), at(2026, 11, 27, 19 * 60), clock)).toBe(60);
    expect(businessMinutesBetween(at(2026, 11, 23, 8 * 60), at(2026, 11, 23, 8 * 60 + 30), clock)).toBe(0);
  });

  it("skips nights and weekends", () => {
    expect(businessMinutesBetween(at(2026, 11, 28, 10 * 60), at(2026, 11, 28, 12 * 60), clock)).toBe(0);
    expect(businessMinutesBetween(at(2026, 11, 27, 17 * 60 + 30), at(2026, 11, 30, 10 * 60), clock)).toBe(90);
  });

  it("uses real elapsed time across a daylight-saving jump", () => {
    const york: SlaClock = { ...clock, timezone: "America/New_York", businessDays: [7], startMinute: 60, endMinute: 240 };
    expect(businessMinutesBetween(at(2026, 3, 8, 60, "America/New_York"), at(2026, 3, 8, 240, "America/New_York"), york)).toBe(120);
  });

  it("matches the database clock", async () => {
    const cases = [
      [at(2026, 11, 23, 10 * 60), at(2026, 11, 23, 12 * 60), 120],
      [at(2026, 11, 27, 17 * 60 + 30), at(2026, 11, 30, 10 * 60), 90],
      [at(2026, 11, 28, 10 * 60), at(2026, 11, 28, 12 * 60), 0],
    ] as const;
    for (const [start, end, expected] of cases) {
      const rows = await prisma.$queryRaw<{ minutes: number }[]>`
        SELECT business_minutes(
          ${start}::timestamptz,
          ${end}::timestamptz,
          'America/Cancun',
          ARRAY[1, 2, 3, 4, 5]::int[],
          540,
          1080
        )::int AS minutes
      `;
      expect(rows[0]?.minutes).toBe(expected);
      expect(businessMinutesBetween(start, end, clock)).toBe(expected);
    }
  });
});

describe("SLA resolution", () => {
  it("lets a client window win over the account manager, then the studio default", () => {
    expect(resolveSlaHours({ defaultHours: 4, amHours: [], clientHours: null })).toBe(4);
    expect(resolveSlaHours({ defaultHours: 4, amHours: [6], clientHours: null })).toBe(6);
    expect(resolveSlaHours({ defaultHours: 4, amHours: [6, 8], clientHours: null })).toBe(6);
    expect(resolveSlaHours({ defaultHours: 4, amHours: [6], clientHours: 2 })).toBe(2);
    expect(resolveSlaHours({ defaultHours: 4, amHours: [6], clientHours: 8 })).toBe(8);
  });

  it("marks due soon at 75 percent of the window", () => {
    expect(slaStatus(179, 240, 75)).toBe("on_time");
    expect(slaStatus(180, 240, 75)).toBe("due_soon");
    expect(slaStatus(239, 240, 75)).toBe("due_soon");
    expect(slaStatus(240, 240, 75)).toBe("overdue");
  });

  it("rejects a clock that does not run", () => {
    expect(validateSlaSettings({ ...input(), timezone: "Not/AZone" }).ok).toBe(false);
    expect(validateSlaSettings({ ...input(), businessDays: [] }).ok).toBe(false);
    expect(validateSlaSettings({ ...input(), start: "18:00", end: "09:00" }).ok).toBe(false);
    expect(validateSlaSettings(input()).ok).toBe(true);
  });

  it("counts a first reply against the resolved window", async () => {
    const prefix = `sla-${Date.now()}`;
    const client = await prisma.client.create({ data: { name: `${prefix} Client`, squad: "Test" } });
    const am = await prisma.am.create({ data: { name: `${prefix} AM`, email: `${prefix}@dingusandzazzy.com`, role: "am" } });
    await prisma.clientAm.create({ data: { clientId: client.id, amId: am.id } });
    const early = await thread(prefix, client.id, "early");
    const late = await thread(prefix, client.id, "late");
    await pair(prefix, early, client.id, at(2026, 11, 23, 10 * 60), at(2026, 11, 23, 12 * 60));
    await pair(prefix, late, client.id, at(2026, 11, 23, 10 * 60), at(2026, 11, 23, 16 * 60));
    const filters = {
      from: at(2026, 11, 23, 0),
      to: at(2026, 11, 24, 0),
      clientId: client.id,
      amId: null,
    };

    try {
      const studio = await getAdminAnalytics(filters);
      expect(studio.replies).toBe(2);
      expect(studio.onTime).toBe(1);
      expect(studio.medianMinutes).toBe(240);

      await prisma.slaOverride.create({ data: { clientId: client.id, hours: 1 } });
      const tight = await getAdminAnalytics(filters);
      expect(tight.onTime).toBe(0);

      await prisma.slaOverride.deleteMany({ where: { clientId: client.id } });
      await prisma.slaOverride.create({ data: { amId: am.id, hours: 1 } });
      const amTight = await getAdminAnalytics(filters);
      expect(amTight.onTime).toBe(0);

      await prisma.slaOverride.create({ data: { clientId: client.id, hours: 8 } });
      const clientWins = await getAdminAnalytics(filters);
      expect(clientWins.onTime).toBe(2);

      const mine = await getAdminAnalytics({ ...filters, amId: am.id });
      expect(mine.replies).toBe(2);
      expect(mine.scorecard.find((row) => row.id === am.id)?.replies).toBe(2);
    } finally {
      await prisma.slaOverride.deleteMany({ where: { OR: [{ clientId: client.id }, { amId: am.id }] } });
      await prisma.message.deleteMany({ where: { externalId: { startsWith: prefix } } });
      await prisma.thread.deleteMany({ where: { externalId: { startsWith: prefix } } });
      await prisma.clientAm.deleteMany({ where: { clientId: client.id } });
      await prisma.client.delete({ where: { id: client.id } });
      await prisma.am.delete({ where: { id: am.id } });
    }
  });
});

describe("admin gate and discarded drafts", () => {
  const prefix = `sla-discard-${Date.now()}`;

  afterAll(async () => {
    await prisma.outboundMessage.deleteMany({ where: { client: { name: { startsWith: prefix } } } });
    await prisma.thread.deleteMany({ where: { externalId: { startsWith: prefix } } });
    await prisma.client.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  it("refuses admin pages to anyone who is not an admin", () => {
    expect(adminStatus({ kind: "anonymous" })).toBe(401);
    expect(adminStatus({ kind: "unassigned", email: "a@dingusandzazzy.com" })).toBe(403);
    expect(adminStatus({ kind: "am", email: "a@dingusandzazzy.com", amId: "am", clientIds: [] })).toBe(403);
    expect(adminStatus({ kind: "admin", email: "it@dingusandzazzy.com", amId: null })).toBe(200);
  });

  it("keeps a discarded bot draft so the outcome can be counted", async () => {
    const client = await prisma.client.create({ data: { name: `${prefix} Client`, squad: "Test" } });
    const thread = await prisma.thread.create({
      data: { platform: "missive", externalId: `${prefix}-thread`, clientId: client.id, subject: "Draft" },
    });
    const draft = await prisma.outboundMessage.create({
      data: {
        threadId: thread.id,
        clientId: client.id,
        channel: "missive_email",
        fromAddress: "hi@dingusandzazzy.com",
        toAddress: "ada@client.test",
        body: "Hello",
        originalBody: "Hello",
        source: "bot",
        status: "draft",
      },
    });
    const result = await discardOutbound({
      viewer: { kind: "admin", email: "it@dingusandzazzy.com", amId: null },
      clientId: client.id,
      threadId: thread.id,
      outboundId: draft.id,
    });
    expect(result.ok).toBe(true);
    const saved = await prisma.outboundMessage.findUnique({ where: { id: draft.id } });
    expect(saved?.status).toBe("discarded");
    expect(saved?.originalBody).toBe("Hello");
  });
});

function input() {
  return {
    hours: STUDIO_SLA.hours,
    nearBreachPercent: STUDIO_SLA.nearBreachPercent,
    businessDays: [...STUDIO_SLA.businessDays],
    start: "09:00",
    end: "18:00",
    timezone: STUDIO_SLA.timezone,
    amOverrides: [],
    clientOverrides: [],
  };
}

async function thread(prefix: string, clientId: string, name: string) {
  const row = await prisma.thread.create({
    data: {
      platform: "missive",
      externalId: `${prefix}-${name}`,
      clientId,
      subject: name,
      classification: "client",
    },
  });
  return row.id;
}

async function pair(prefix: string, threadId: string, clientId: string, inbound: Date, outbound: Date) {
  await prisma.message.create({
    data: {
      platform: "missive",
      externalId: `${prefix}-${threadId}-in`,
      threadId,
      clientId,
      direction: "inbound",
      recipients: [],
      bodyText: "Hello",
      sentAt: inbound,
    },
  });
  await prisma.message.create({
    data: {
      platform: "missive",
      externalId: `${prefix}-${threadId}-out`,
      threadId,
      clientId,
      direction: "outbound",
      recipients: [],
      bodyText: "Reply",
      sentAt: outbound,
    },
  });
}
