import { agencyDomain } from "@/lib/env";
import { htmlToText } from "@/lib/text";
import type { MissiveConversation, MissiveMessage, MissiveParty } from "@/lib/missive/types";

export function fieldAddress(field?: MissiveParty | null) {
  const address = field?.address?.trim().toLowerCase();
  if (address && address.includes("@")) return address;
  return null;
}

export function fieldName(field?: MissiveParty | null) {
  return field?.name?.trim() || field?.username?.trim() || null;
}

export function conversationStatus(conversation: MissiveConversation): "open" | "closed" {
  const users = conversation.users ?? [];
  if (users.length > 0 && users.every((user) => user.closed)) return "closed";
  return "open";
}

export function missiveDirection(
  message: MissiveMessage,
  amEmails: Set<string>,
  domain = agencyDomain(),
): "inbound" | "outbound" {
  const authorEmail = message.author?.email?.trim().toLowerCase();
  if (authorEmail) return "outbound";
  const from = fieldAddress(message.from_field);
  if (from && (from.endsWith(`@${domain}`) || amEmails.has(from))) return "outbound";
  return "inbound";
}

export function messageTimestamp(message: MissiveMessage) {
  const unix = message.delivered_at || message.created_at || 0;
  return unix > 0 ? new Date(unix * 1000) : new Date();
}

export function collectEmails(conversation: MissiveConversation, messages: MissiveMessage[]) {
  const emails = new Set<string>();
  const add = (address?: string | null) => {
    const value = address?.trim().toLowerCase();
    if (value && value.includes("@")) emails.add(value);
  };
  for (const author of [...(conversation.authors ?? []), ...(conversation.external_authors ?? [])]) {
    add(author.address);
  }
  for (const message of messages) {
    add(fieldAddress(message.from_field));
    for (const field of [...(message.to_fields ?? []), ...(message.cc_fields ?? [])]) add(fieldAddress(field));
  }
  return [...emails];
}

export function messageRecipients(message: MissiveMessage) {
  const seen = new Set<string>();
  const recipients: { name?: string; address?: string }[] = [];
  for (const field of [...(message.to_fields ?? []), ...(message.cc_fields ?? [])]) {
    const address = fieldAddress(field) ?? undefined;
    const name = fieldName(field) ?? undefined;
    const key = address || name || "";
    if (!key || seen.has(key)) continue;
    seen.add(key);
    recipients.push({ ...(name ? { name } : {}), ...(address ? { address } : {}) });
  }
  return recipients;
}

export function messageBody(message: MissiveMessage) {
  const bodyHtml = message.body?.trim() || null;
  const bodyText = bodyHtml ? htmlToText(bodyHtml) : message.preview?.trim() || null;
  return { bodyHtml, bodyText };
}

export function assigneeEmails(conversation: MissiveConversation) {
  const fromList = (conversation.assignee_emails || "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter((email) => email.includes("@"));
  const fromUsers = (conversation.assignees ?? [])
    .map((user) => user.email?.trim().toLowerCase())
    .filter((email): email is string => Boolean(email));
  return [...new Set([...fromList, ...fromUsers])];
}
