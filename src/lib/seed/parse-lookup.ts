import { parse } from "csv-parse/sync";
import { isBlockedClientDomain } from "@/lib/constants";
import { slugify } from "@/lib/text";

export type LookupPerson = { name: string; email?: string };

export type LookupRow = {
  name: string;
  status: string;
  squad: string;
  domains: string[];
  contacts: string[];
  preferredChannel: string | null;
  preferredChannels: string[];
  missiveLabelName: string | null;
  ams: LookupPerson[];
};

export function parsePersonList(value: string): LookupPerson[] {
  if (!value.trim()) return [];
  return value
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const match = part.match(/^(.*?)\s*<([^>]+)>\s*$/);
      if (!match) return { name: part };
      return { name: match[1].trim(), email: match[2].trim().toLowerCase() };
    });
}

export function parsePreferredChannels(value: string) {
  if (!value.trim() || value.trim() === "-") return [];
  const tokens: string[] = [];
  for (const part of value.split(";")) {
    const planned = part.match(/\(planned:\s*([^)]+)\)/i);
    const plain = part.replace(/\(planned:\s*[^)]+\)/i, "").trim();
    if (plain && plain !== "-") tokens.push(plain);
    if (planned?.[1]) tokens.push(planned[1].trim());
  }
  const seen = new Set<string>();
  return tokens.filter((token) => {
    const key = token.toLowerCase();
    if (!key || key === "tbd" || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function channelPlatform(name: string) {
  const normalized = name.toLowerCase();
  if (normalized === "email") return "email";
  if (normalized.includes("slack")) return "slack";
  if (normalized.includes("team")) return "teams";
  if (normalized.includes("clickup")) return "clickup";
  if (normalized.includes("asana")) return "asana";
  if (normalized.includes("monday")) return "monday";
  if (normalized.includes("fireflies")) return "fireflies";
  if (normalized === "sms") return "sms";
  if (normalized.includes("basecamp")) return "basecamp";
  if (normalized.includes("wrike")) return "wrike";
  if (normalized.includes("quo")) return "quo";
  if (normalized.includes("notion")) return "notion";
  if (normalized.includes("linear")) return "linear";
  if (normalized.includes("airtable")) return "airtable";
  return slugify(normalized) || "other";
}

function normName(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function pairAccountManagers(accountManagers: string, missiveUsers: string): LookupPerson[] {
  const managers = parsePersonList(accountManagers);
  const users = parsePersonList(missiveUsers);
  const withEmail = users.filter((user) => user.email);
  if (withEmail.length === 0) return [];
  const used = new Set<string>();
  const paired: LookupPerson[] = [];
  for (const manager of managers) {
    const match = withEmail.find((user) => user.email && !used.has(user.email) && normName(user.name) === normName(manager.name));
    if (match?.email) {
      used.add(match.email);
      paired.push({ name: manager.name || match.name, email: match.email });
    }
  }
  for (const user of withEmail) {
    if (user.email && !used.has(user.email)) {
      paired.push({ name: user.name, email: user.email });
    }
  }
  return paired;
}

export function parseLookupCsv(csv: string): LookupRow[] {
  const records = parse(csv, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
    bom: true,
    relax_column_count: true,
  }) as Record<string, string>[];

  return records
    .map((record) => {
      const name = (record.client || "").trim();
      const preferredRaw = (record.preferred_channel || "").trim();
      const label = (record.missive_label || "").trim();
      const { domains, contacts } = splitRosterAddresses(
        `${record.domains || ""};${record.contact_emails || ""};${record.contacts || ""}`,
      );
      return {
        name,
        status: (record.status || "active").trim() || "active",
        squad: (record.squad || "").trim() || "Unassigned",
        domains,
        contacts,
        preferredChannel: preferredRaw && preferredRaw !== "-" ? preferredRaw : null,
        preferredChannels: parsePreferredChannels(preferredRaw),
        missiveLabelName: label || null,
        ams: pairAccountManagers(record.account_managers || "", record.missive_users || ""),
      };
    })
    .filter((row) => row.name);
}

export function splitRosterAddresses(value: string) {
  const domains: string[] = [];
  const contacts: string[] = [];
  for (const part of value.split(";")) {
    const token = part.trim().toLowerCase().replace(/^@/, "");
    if (!token) continue;
    if (token.includes("@")) {
      const email = token.replace(/^mailto:/, "");
      if (!email.includes("@")) continue;
      contacts.push(email);
      const host = email.split("@")[1] || "";
      if (host && !isBlockedClientDomain(host)) domains.push(host);
      continue;
    }
    if (!isBlockedClientDomain(token)) domains.push(token);
  }
  return { domains: [...new Set(domains)], contacts: [...new Set(contacts)] };
}
