import { appTimeZone } from "@/lib/env";

export function formatAbsolute(date: Date | string | null | undefined, timeZone = appTimeZone()) {
  if (!date) return "—";
  const value = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(value.getTime())) return "—";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(value);
}

export function formatRelative(date: Date | string | null | undefined) {
  if (!date) return "—";
  const value = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(value.getTime())) return "—";
  const minutes = Math.round((value.getTime() - Date.now()) / 60000);
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const abs = Math.abs(minutes);
  if (abs < 60) return rtf.format(minutes, "minute");
  if (abs < 60 * 24) return rtf.format(Math.round(minutes / 60), "hour");
  if (abs < 60 * 24 * 45) return rtf.format(Math.round(minutes / (60 * 24)), "day");
  return formatAbsolute(value);
}

export function formatPair(date: Date | string | null | undefined) {
  return { relative: formatRelative(date), absolute: formatAbsolute(date) };
}
