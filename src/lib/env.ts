export function devBypassEnabled() {
  return process.env.NODE_ENV !== "production" && process.env.DEV_AUTH_BYPASS === "true";
}

export function allowedEmailDomain() {
  return (process.env.ALLOWED_EMAIL_DOMAIN || "").trim().toLowerCase().replace(/^@/, "");
}

export function emailAllowed(email: string) {
  const domain = allowedEmailDomain();
  if (!domain) return false;
  return email.trim().toLowerCase().endsWith(`@${domain}`);
}

export function agencyDomain() {
  return allowedEmailDomain() || "dingusandzazzy.com";
}

export function appTimeZone() {
  return process.env.APP_TIME_ZONE || "America/Toronto";
}

export function missiveConfigured() {
  return Boolean(process.env.MISSIVE_API_TOKEN?.trim());
}
