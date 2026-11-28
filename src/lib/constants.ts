/** Free inboxes. A domain match would assign every sender on that host to one client. */
export const PUBLIC_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.ca",
  "yahoo.co.uk",
  "yahoo.com.au",
  "yahoo.fr",
  "yahoo.de",
  "ymail.com",
  "rocketmail.com",
  "hotmail.com",
  "hotmail.co.uk",
  "hotmail.fr",
  "outlook.com",
  "outlook.co.uk",
  "live.com",
  "live.co.uk",
  "live.ca",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "pm.me",
  "tutanota.com",
  "tuta.com",
  "gmx.com",
  "gmx.net",
  "gmx.de",
  "hey.com",
  "fastmail.com",
  "zoho.com",
  "zohomail.com",
  "mail.com",
  "email.com",
  "comcast.net",
  "sbcglobal.net",
  "verizon.net",
  "att.net",
  "cox.net",
]);

/** Tool and marketing hosts that also must not assign a client by domain. */
const TOOL_DOMAINS = [
  "mailchimp.com",
  "linear.app",
  "unbounce.com",
  "squarespace.com",
  "stripe.com",
  "paypal.com",
  "intl.paypal.com",
  "instantly.ai",
  "otter.ai",
  "sharepointonline.com",
  "slack-mail.com",
  "virtru.com",
  "onmicrosoft.com",
  "beaconsoftware.com",
  "service.usepylon.com",
  "mail.anthropic.com",
  "addy.co",
  "stackadapt.com",
];

/** Consumer and tool domains that must not assign a conversation to a client on their own. */
export const GENERIC_DOMAINS = new Set<string>([...PUBLIC_EMAIL_DOMAINS, ...TOOL_DOMAINS]);

export function normalizeDomain(value: string) {
  return value.trim().toLowerCase().replace(/^@/, "").replace(/\.$/, "");
}

export function isPublicEmailDomain(domain: string) {
  const host = normalizeDomain(domain);
  if (!host || host.includes("@")) return false;
  if (PUBLIC_EMAIL_DOMAINS.has(host)) return true;
  const labels = host.split(".");
  const first = labels[0];
  if (labels.length >= 2 && labels.length <= 3 && ["yahoo", "hotmail", "outlook", "live", "gmx"].includes(first)) return true;
  return false;
}

export function isBlockedClientDomain(domain: string) {
  const host = normalizeDomain(domain);
  return Boolean(host) && (isPublicEmailDomain(host) || GENERIC_DOMAINS.has(host));
}

export const PLATFORM_LABEL: Record<string, string> = {
  missive: "Missive",
  slack: "Slack",
  teams: "Teams",
  clickup: "ClickUp",
  asana: "Asana",
  fireflies: "Fireflies",
  email: "Email",
  sms: "SMS",
  monday: "Monday.com",
  basecamp: "Basecamp",
  wrike: "Wrike",
  quo: "Quo",
  notion: "Notion",
  linear: "Linear",
  airtable: "Airtable",
};

export function platformLabel(platform: string) {
  return PLATFORM_LABEL[platform] || platform.slice(0, 1).toUpperCase() + platform.slice(1);
}
