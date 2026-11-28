import { isBlockedClientDomain } from "@/lib/constants";

const MARKETING_HOSTS = [
  "mailchimp.com",
  "hubspot.com",
  "hubspotemail.net",
  "sendgrid.net",
  "sendgrid.com",
  "constantcontact.com",
  "marketo.com",
  "klaviyo.com",
  "mailgun.org",
  "mailgun.com",
  "amazonses.com",
  "mandrillapp.com",
  "createsend.com",
  "cmail19.com",
  "cmail20.com",
  "campaign-archive.com",
  "list-manage.com",
  "exacttarget.com",
  "salesforce.com",
  "rsgsv.net",
];

const COLD_SUBJECT = /(quick question|partnership opportunity|grow your|book a (call|demo)|limited time|unsubscribe|special offer|you're invited|webinar)/i;

export type ClassificationInput = {
  clientId?: string | null;
  emails?: string[];
  clientDomains?: string[];
  contactEmails?: string[];
  subject?: string | null;
  preview?: string | null;
  headers?: Record<string, string | undefined> | null;
};

export function classifyThread(input: ClassificationInput): { classification: "client" | "not_client"; reason: string } {
  const emails = (input.emails ?? []).map((email) => email.trim().toLowerCase()).filter((email) => email.includes("@"));
  const domains = new Set((input.clientDomains ?? []).map((domain) => domain.trim().toLowerCase().replace(/^@/, "")));
  const contacts = new Set((input.contactEmails ?? []).map((email) => email.trim().toLowerCase()));
  if (input.clientId) return { classification: "client", reason: "thread belongs to a client" };
  for (const email of emails) {
    if (contacts.has(email)) return { classification: "client", reason: `known contact ${email}` };
    const domain = email.split("@")[1];
    if (domain && !isBlockedClientDomain(domain) && domains.has(domain)) return { classification: "client", reason: `domain ${domain}` };
  }
  const heuristic = notClientReason(emails, input.subject, input.preview, input.headers);
  return { classification: "not_client", reason: heuristic ?? "no client match" };
}

function notClientReason(
  emails: string[],
  subject?: string | null,
  preview?: string | null,
  headers?: Record<string, string | undefined> | null,
) {
  const headerBlob = Object.entries(headers ?? {})
    .map(([key, value]) => `${key}: ${value ?? ""}`)
    .join("\n")
    .toLowerCase();
  if (headerBlob.includes("list-unsubscribe") || headerBlob.includes("precedence: bulk") || headerBlob.includes("precedence: list")) {
    return "bulk headers";
  }
  const from = emails[0] ?? "";
  const local = from.split("@")[0] ?? "";
  const host = from.split("@")[1] ?? "";
  if (/^(no[-_.]?reply|notifications?|newsletter|news|marketing|promo)/.test(local)) return `noreply sender ${from}`;
  if (MARKETING_HOSTS.some((platform) => host === platform || host.endsWith(`.${platform}`))) return `marketing platform ${host}`;
  const text = `${subject ?? ""}\n${preview ?? ""}`;
  if (COLD_SUBJECT.test(text)) return "cold pitch";
  return null;
}
