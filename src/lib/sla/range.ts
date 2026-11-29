import { zonedTimeToUtc } from "@/lib/sla/clock";

export type RangeKey = "7" | "30" | "90" | "custom";

export function parseAnalyticsRange(input: { range?: string; from?: string; to?: string; timezone: string }, now = new Date()) {
  if (input.range === "custom" && input.from && input.to && input.from <= input.to) {
    const start = dateOnly(input.from);
    const end = dateOnly(input.to);
    if (start && end) {
      const from = zonedTimeToUtc(start.year, start.month, start.day, 0, input.timezone);
      const endNext = nextDate(end);
      const to = zonedTimeToUtc(endNext.year, endNext.month, endNext.day, 0, input.timezone);
      const span = to.getTime() - from.getTime();
      if (span > 0 && span <= 366 * 24 * 60 * 60 * 1000) {
        return { key: "custom" as const, from, to, fromInput: input.from, toInput: input.to };
      }
    }
  }
  const key: RangeKey = input.range === "30" || input.range === "90" ? input.range : "7";
  const days = key === "30" ? 30 : key === "90" ? 90 : 7;
  return { key, from: new Date(now.getTime() - days * 24 * 60 * 60 * 1000), to: now, fromInput: "", toInput: "" };
}

function dateOnly(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function nextDate(date: { year: number; month: number; day: number }) {
  const next = new Date(Date.UTC(date.year, date.month - 1, date.day));
  next.setUTCDate(next.getUTCDate() + 1);
  return { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() };
}
