import { prisma } from "@/lib/prisma";
import { isValidTimeZone, parseClock, STUDIO_SLA, type SlaClock } from "@/lib/sla/clock";

export type SlaSettingsView = SlaClock & {
  hours: number;
  nearBreachPercent: number;
  amOverrides: { amId: string; name: string; hours: number }[];
  clientOverrides: { clientId: string; name: string; hours: number }[];
};

export type SlaSettingsInput = {
  hours: number;
  nearBreachPercent: number;
  businessDays: number[];
  start: string;
  end: string;
  timezone: string;
  amOverrides: { amId: string; hours: number }[];
  clientOverrides: { clientId: string; hours: number }[];
};

const DAY_SET = new Set([1, 2, 3, 4, 5, 6, 7]);

export async function ensureSlaSettings() {
  await prisma.slaSettings.upsert({
    where: { id: "studio" },
    update: {},
    create: {
      id: "studio",
      hours: STUDIO_SLA.hours,
      nearBreachPercent: STUDIO_SLA.nearBreachPercent,
      businessDays: STUDIO_SLA.businessDays,
      startMinute: STUDIO_SLA.startMinute,
      endMinute: STUDIO_SLA.endMinute,
      timezone: STUDIO_SLA.timezone,
    },
  });
}

export async function getSlaSettings(): Promise<SlaSettingsView> {
  await ensureSlaSettings();
  const [row, overrides] = await Promise.all([
    prisma.slaSettings.findUniqueOrThrow({ where: { id: "studio" } }),
    prisma.slaOverride.findMany({ include: { am: true, client: true }, orderBy: { createdAt: "asc" } }),
  ]);
  return {
    hours: row.hours,
    nearBreachPercent: row.nearBreachPercent,
    businessDays: [...row.businessDays].sort((a, b) => a - b),
    startMinute: row.startMinute,
    endMinute: row.endMinute,
    timezone: row.timezone,
    amOverrides: overrides
      .filter((override) => override.am)
      .map((override) => ({ amId: override.amId!, name: override.am!.name, hours: override.hours }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    clientOverrides: overrides
      .filter((override) => override.client)
      .map((override) => ({ clientId: override.clientId!, name: override.client!.name, hours: override.hours }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export function validateSlaSettings(input: SlaSettingsInput): { ok: true; clock: SlaClock; hours: number; nearBreachPercent: number } | { ok: false; error: string } {
  if (!Number.isInteger(input.hours) || input.hours < 1 || input.hours > 80) {
    return { ok: false, error: "The studio reply window has to be between 1 and 80 business hours." };
  }
  if (!Number.isInteger(input.nearBreachPercent) || input.nearBreachPercent < 1 || input.nearBreachPercent > 99) {
    return { ok: false, error: "The warning has to be between 1% and 99% of the window." };
  }
  const days = [...new Set(input.businessDays)].filter((day) => DAY_SET.has(day)).sort((a, b) => a - b);
  if (days.length === 0) return { ok: false, error: "Pick at least one day when the clock runs." };
  const startMinute = parseClock(input.start);
  const endMinute = parseClock(input.end);
  if (startMinute == null || endMinute == null) return { ok: false, error: "Start and end need a time like 9:00." };
  if (endMinute <= startMinute) return { ok: false, error: "The end of the day has to be after the start." };
  const timezone = input.timezone.trim();
  if (!isValidTimeZone(timezone)) return { ok: false, error: "That timezone is not recognized." };
  return { ok: true, clock: { timezone, businessDays: days, startMinute, endMinute }, hours: input.hours, nearBreachPercent: input.nearBreachPercent };
}

export async function saveSlaSettings(input: SlaSettingsInput) {
  const parsed = validateSlaSettings(input);
  if (!parsed.ok) return parsed;

  const amRows = input.amOverrides.filter((row) => row.amId);
  const clientRows = input.clientOverrides.filter((row) => row.clientId);
  if (new Set(amRows.map((row) => row.amId)).size !== amRows.length) {
    return { ok: false as const, error: "Each account manager can only have one window." };
  }
  if (new Set(clientRows.map((row) => row.clientId)).size !== clientRows.length) {
    return { ok: false as const, error: "Each client can only have one window." };
  }
  for (const row of [...amRows, ...clientRows]) {
    if (!Number.isInteger(row.hours) || row.hours < 1 || row.hours > 80) {
      return { ok: false as const, error: "A custom window has to be between 1 and 80 business hours." };
    }
  }

  const [ams, clients] = await Promise.all([
    prisma.am.findMany({ where: { id: { in: amRows.map((row) => row.amId) } }, select: { id: true } }),
    prisma.client.findMany({ where: { id: { in: clientRows.map((row) => row.clientId) } }, select: { id: true } }),
  ]);
  if (ams.length !== amRows.length || clients.length !== clientRows.length) {
    return { ok: false as const, error: "One of those people or clients is no longer on the hub." };
  }

  await prisma.$transaction(async (tx) => {
    await tx.slaSettings.update({
      where: { id: "studio" },
      data: {
        hours: parsed.hours,
        nearBreachPercent: parsed.nearBreachPercent,
        businessDays: parsed.clock.businessDays,
        startMinute: parsed.clock.startMinute,
        endMinute: parsed.clock.endMinute,
        timezone: parsed.clock.timezone,
      },
    });
    await tx.slaOverride.deleteMany();
    if (amRows.length || clientRows.length) {
      await tx.slaOverride.createMany({
        data: [
          ...amRows.map((row) => ({ amId: row.amId, hours: row.hours })),
          ...clientRows.map((row) => ({ clientId: row.clientId, hours: row.hours })),
        ],
      });
    }
  });
  return { ok: true as const };
}
