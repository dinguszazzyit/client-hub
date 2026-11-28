import { isBlockedClientDomain } from "@/lib/constants";
import { normalizePhone } from "@/lib/quo/phone";

export type QuoContactInfo = {
  emails: string[];
  company: string | null;
};

export type QuoMatchIndex = {
  clientIdByPhone: Map<string, string>;
  clientIdByEmail: Map<string, string>;
  clientIdsByDomain: Map<string, string[]>;
  clientIdByName: Map<string, string>;
};

export type QuoMatch = {
  clientId: string | null;
  reason: string;
};

const RANK = {
  phone: 4,
  email: 3,
  domain: 2,
  company: 1,
} as const;

export function normalizeClientName(value: string | null | undefined) {
  if (!value) return "";
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function matchQuoParticipant(
  participant: string,
  contact: QuoContactInfo | null | undefined,
  index: QuoMatchIndex,
): QuoMatch & { rank: number } {
  const phone = normalizePhone(participant);
  if (phone) {
    const clientId = index.clientIdByPhone.get(phone);
    if (clientId) return { clientId, reason: "matched by phone", rank: RANK.phone };
  }

  const emails = (contact?.emails ?? []).map((email) => email.trim().toLowerCase()).filter((email) => email.includes("@"));
  for (const email of emails) {
    const clientId = index.clientIdByEmail.get(email);
    if (clientId) return { clientId, reason: "matched by contact email", rank: RANK.email };
  }

  const domainIds = new Set<string>();
  for (const email of emails) {
    const domain = email.split("@")[1];
    if (!domain || isBlockedClientDomain(domain)) continue;
    for (const clientId of index.clientIdsByDomain.get(domain) ?? []) domainIds.add(clientId);
  }
  if (domainIds.size === 1) {
    return { clientId: [...domainIds][0], reason: "matched by contact domain", rank: RANK.domain };
  }

  const company = normalizeClientName(contact?.company);
  if (company) {
    const clientId = index.clientIdByName.get(company);
    if (clientId) return { clientId, reason: "matched by company", rank: RANK.company };
  }

  return { clientId: null, reason: "unmatched", rank: 0 };
}

export function matchQuoParticipants(
  participants: string[],
  contactsByPhone: Map<string, QuoContactInfo>,
  index: QuoMatchIndex,
): QuoMatch {
  let best: (QuoMatch & { rank: number }) | null = null;
  const winners = new Set<string>();
  for (const participant of participants) {
    const phone = normalizePhone(participant);
    const contact = phone ? contactsByPhone.get(phone) : undefined;
    const match = matchQuoParticipant(participant, contact, index);
    if (!match.clientId || match.rank === 0) continue;
    if (!best || match.rank > best.rank) {
      best = match;
      winners.clear();
      winners.add(match.clientId);
    } else if (match.rank === best.rank) {
      winners.add(match.clientId);
    }
  }
  if (!best || winners.size !== 1) return { clientId: null, reason: "unmatched" };
  return { clientId: best.clientId, reason: best.reason };
}
