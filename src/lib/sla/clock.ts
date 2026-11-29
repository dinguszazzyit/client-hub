export type SlaClock = {
  timezone: string;
  businessDays: number[];
  startMinute: number;
  endMinute: number;
};

export type SlaStatus = "on_time" | "due_soon" | "overdue";

export const STUDIO_SLA = {
  hours: 4,
  nearBreachPercent: 75,
  businessDays: [1, 2, 3, 4, 5],
  startMinute: 9 * 60,
  endMinute: 18 * 60,
  timezone: "America/Cancun",
};

const DAY_NAMES = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function dayLengthMinutes(clock: SlaClock) {
  return Math.max(0, clock.endMinute - clock.startMinute);
}

export function formatClock(minuteOfDay: number) {
  const hour = Math.floor(minuteOfDay / 60);
  const minute = minuteOfDay % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function parseClock(value: string) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

export function isValidTimeZone(timeZone: string) {
  try {
    Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function clockSummary(clock: SlaClock) {
  const days = [...clock.businessDays].sort((a, b) => a - b).map((day) => DAY_NAMES[day]).filter(Boolean);
  const dayLabel = days.length === 5 && clock.businessDays.every((day) => day >= 1 && day <= 5)
    ? "Monday to Friday"
    : days.join(", ");
  return `${dayLabel}, ${formatClock(clock.startMinute)} to ${formatClock(clock.endMinute)}`;
}

type Ymd = { year: number; month: number; day: number };

function zonedParts(instant: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  let hour = value("hour");
  if (hour === 24) hour = 0;
  return {
    year: value("year"),
    month: value("month"),
    day: value("day"),
    hour,
    minute: value("minute"),
    second: value("second"),
  };
}

function offsetMs(instant: Date, timeZone: string) {
  const parts = zonedParts(instant, timeZone);
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return asUtc - instant.getTime();
}

export function zonedTimeToUtc(year: number, month: number, day: number, minuteOfDay: number, timeZone: string) {
  const hour = Math.floor(minuteOfDay / 60);
  const minute = minuteOfDay % 60;
  const guess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const utc = guess - offsetMs(new Date(guess - offsetMs(new Date(guess), timeZone)), timeZone);
  return new Date(utc);
}

function nextDay(date: Ymd): Ymd {
  const next = new Date(Date.UTC(date.year, date.month - 1, date.day));
  next.setUTCDate(next.getUTCDate() + 1);
  return { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() };
}

function isoDow(date: Ymd) {
  const js = new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay();
  return js === 0 ? 7 : js;
}

export function businessMinutesBetween(start: Date, end: Date, clock: SlaClock) {
  if (!(start instanceof Date) || !(end instanceof Date)) return 0;
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end.getTime() <= start.getTime()) return 0;
  if (!isValidTimeZone(clock.timezone)) return 0;
  const window = dayLengthMinutes(clock);
  if (window <= 0 || clock.businessDays.length === 0) return 0;

  const startParts = zonedParts(start, clock.timezone);
  const endParts = zonedParts(end, clock.timezone);
  let cursor: Ymd = { year: startParts.year, month: startParts.month, day: startParts.day };
  const last: Ymd = { year: endParts.year, month: endParts.month, day: endParts.day };
  let minutes = 0;

  for (let guard = 0; guard < 3660; guard += 1) {
    if (clock.businessDays.includes(isoDow(cursor))) {
      const open = zonedTimeToUtc(cursor.year, cursor.month, cursor.day, clock.startMinute, clock.timezone).getTime();
      const close = zonedTimeToUtc(cursor.year, cursor.month, cursor.day, clock.endMinute, clock.timezone).getTime();
      const sliceStart = Math.max(start.getTime(), open);
      const sliceEnd = Math.min(end.getTime(), close);
      if (sliceEnd > sliceStart) minutes += Math.floor((sliceEnd - sliceStart) / 60000);
    }
    if (cursor.year === last.year && cursor.month === last.month && cursor.day === last.day) break;
    cursor = nextDay(cursor);
  }
  return minutes;
}

export function slaStatus(elapsedMinutes: number, slaMinutes: number, nearBreachPercent: number): SlaStatus {
  if (elapsedMinutes >= slaMinutes) return "overdue";
  if (elapsedMinutes * 100 >= slaMinutes * nearBreachPercent) return "due_soon";
  return "on_time";
}

export function resolveSlaHours(input: { defaultHours: number; amHours: number[]; clientHours: number | null }) {
  if (input.clientHours != null) return input.clientHours;
  if (input.amHours.length > 0) return Math.min(...input.amHours);
  return input.defaultHours;
}

export function formatBusinessWait(minutes: number, dayMinutes: number) {
  if (minutes < 1) return "Under a minute";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  if (dayMinutes > 0 && minutes >= dayMinutes) {
    const days = Math.floor(minutes / dayMinutes);
    const extraHours = Math.floor((minutes % dayMinutes) / 60);
    const dayLabel = `${days} day${days === 1 ? "" : "s"}`;
    return extraHours > 0 ? `${dayLabel} ${extraHours} hr` : dayLabel;
  }
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  const hourLabel = `${hours} hour${hours === 1 ? "" : "s"}`;
  return rem > 0 ? `${hourLabel} ${rem} min` : hourLabel;
}

export function formatHoursFromMinutes(minutes: number | null) {
  if (minutes == null || Number.isNaN(minutes)) return "—";
  return `${(Math.round((minutes / 60) * 10) / 10).toFixed(1)} hrs`;
}

export function formatPercent(part: number, whole: number) {
  if (whole <= 0) return "—";
  return `${Math.round((part / whole) * 100)}%`;
}
