export const MISSING_REPLY_FROM_ERROR =
  "No D&Z From address on this thread. The latest inbound was not sent to a team alias, and MISSIVE_FROM_ADDRESS is not set. Nothing was sent.";

export type ReplyRecipient = {
  address?: string | null;
  name?: string | null;
  field?: "to" | "cc" | "bcc" | null;
};

export function configuredAliases() {
  return (process.env.MISSIVE_ALIASES || "")
    .split(",")
    .map((alias) => alias.trim().toLowerCase())
    .filter((alias) => alias.includes("@"));
}

export function configuredFallbackAddress() {
  const address = process.env.MISSIVE_FROM_ADDRESS?.trim().toLowerCase() || "";
  return address.includes("@") ? address : null;
}

export function readRecipients(value: unknown): ReplyRecipient[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const record = item as Record<string, unknown>;
    const address = typeof record.address === "string" ? record.address : null;
    const name = typeof record.name === "string" ? record.name : null;
    const field = record.field === "to" || record.field === "cc" || record.field === "bcc" ? record.field : "to";
    if (!address && !name) return [];
    return [{ address, name, field }];
  });
}

/**
 * Address a reply draft should be sent from: the D&Z alias the latest inbound was sent to.
 * Team addresses are the agency domain plus any extra Missive aliases.
 * To wins over Cc. Bcc is ignored. A forwarded message prefers the original To/Cc
 * inside the forwarded header over the outer envelope.
 */
export function selectReplyFromAddress(input: {
  recipients?: ReplyRecipient[] | null;
  bodyText?: string | null;
  subject?: string | null;
  agencyDomain: string;
  aliases?: string[];
}): string | null {
  const domain = input.agencyDomain.trim().toLowerCase().replace(/^@/, "");
  const aliases = new Set((input.aliases ?? []).map((alias) => alias.trim().toLowerCase()).filter((alias) => alias.includes("@")));
  const isTeam = (address: string) => {
    const email = address.trim().toLowerCase();
    if (!email.includes("@")) return false;
    if (aliases.has(email)) return true;
    return Boolean(domain) && email.endsWith(`@${domain}`);
  };

  if (looksForwarded(input.subject, input.bodyText) && input.bodyText) {
    const forwarded = aliasFromForwardedBody(input.bodyText, isTeam);
    if (forwarded) return forwarded;
  }

  const recipients = input.recipients ?? [];
  const ordered = [
    ...recipients.filter((recipient) => (recipient.field ?? "to") === "to"),
    ...recipients.filter((recipient) => recipient.field === "cc"),
  ];
  for (const recipient of ordered) {
    if (recipient.address && isTeam(recipient.address)) return recipient.address.trim().toLowerCase();
  }
  return null;
}

export function resolveDraftFrom(input: {
  threadReplyFrom?: string | null;
  requestedFrom?: string | null;
  knownAliases?: string[];
  fallback?: string | null;
}): { ok: true; address: string } | { ok: false; error: string } {
  const threadReplyFrom = normalizeEmail(input.threadReplyFrom);
  const requested = normalizeEmail(input.requestedFrom);
  const fallback = normalizeEmail(input.fallback);
  const known = new Set(
    (input.knownAliases ?? []).map((alias) => normalizeEmail(alias)).filter((alias): alias is string => Boolean(alias)),
  );
  if (threadReplyFrom) known.add(threadReplyFrom);

  if (requested) {
    if (known.has(requested)) return { ok: true, address: requested };
    if (!threadReplyFrom && fallback && requested === fallback) return { ok: true, address: requested };
    return {
      ok: false,
      error: "That From address is not a D&Z alias on this client's threads. Nothing was sent.",
    };
  }
  if (threadReplyFrom) return { ok: true, address: threadReplyFrom };
  if (fallback) return { ok: true, address: fallback };
  return { ok: false, error: MISSING_REPLY_FROM_ERROR };
}

export function replyFromName(
  address: string,
  opts: { fallbackAddress?: string | null; fallbackName?: string | null; amName?: string | null },
) {
  const fallbackAddress = normalizeEmail(opts.fallbackAddress);
  if (fallbackAddress && address === fallbackAddress && opts.fallbackName?.trim()) return opts.fallbackName.trim();
  if (opts.amName?.trim()) return opts.amName.trim();
  const local = address.split("@")[0]?.toLowerCase();
  if (local && ["hi", "hello", "media", "info", "team", "studio", "support"].includes(local)) return "Dingus & Zazzy";
  return local || address;
}

function normalizeEmail(value?: string | null) {
  const email = value?.trim().toLowerCase() || "";
  return email.includes("@") ? email : null;
}

function looksForwarded(subject?: string | null, body?: string | null) {
  if (subject && /^(fwd?|fw)\s*:/i.test(subject.trim())) return true;
  if (body && /forwarded message/i.test(body)) return true;
  return false;
}

function aliasFromForwardedBody(body: string, isTeam: (address: string) => boolean) {
  const parts = body.split(/forwarded message/i);
  const region = parts.length > 1 ? parts.slice(1).join("\n") : body;
  const lines = region.split(/\n/).slice(0, 40);
  let toHit: string | null = null;
  let ccHit: string | null = null;
  for (const line of lines) {
    const header = line.match(/^\s*(to|cc)\s*:\s*(.*)$/i);
    if (!header) continue;
    const kind = header[1].toLowerCase();
    const emails = header[2].match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) ?? [];
    for (const email of emails) {
      const address = email.toLowerCase();
      if (!isTeam(address)) continue;
      if (kind === "to" && !toHit) toHit = address;
      if (kind === "cc" && !ccHit) ccHit = address;
    }
  }
  return toHit || ccHit;
}
