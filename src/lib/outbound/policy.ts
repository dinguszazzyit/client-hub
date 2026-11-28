import { agencyDomain } from "@/lib/env";
import { configuredAliases } from "@/lib/missive/reply-from";

export const OUTBOUND_CHANNELS = ["missive_email", "quo_sms", "slack", "teams", "monday"] as const;
export type OutboundChannel = (typeof OUTBOUND_CHANNELS)[number];

export const NOT_CONNECTED = "not connected";

export function channelForPlatform(platform: string): OutboundChannel | null {
  if (platform === "missive" || platform === "email") return "missive_email";
  if (platform === "quo") return "quo_sms";
  if (platform === "slack") return "slack";
  if (platform === "teams") return "teams";
  if (platform === "monday") return "monday";
  return null;
}

export function isDzEmail(address: string, opts?: { domain?: string; aliases?: string[] }) {
  const email = address.trim().toLowerCase();
  if (!email.includes("@")) return false;
  const domain = (opts?.domain ?? agencyDomain()).replace(/^@/, "").toLowerCase();
  if (domain && email.endsWith(`@${domain}`)) return true;
  const aliases = (opts?.aliases ?? configuredAliases()).map((alias) => alias.toLowerCase());
  return aliases.includes(email);
}

export function assertMissiveSendFrom(input: { fromAddress: string; replyFromAddress: string | null }) {
  const from = input.fromAddress.trim().toLowerCase();
  const replyFrom = input.replyFromAddress?.trim().toLowerCase() || "";
  if (!replyFrom || from !== replyFrom) {
    throw new Error("Refusing to send from an address other than the thread's D&Z reply-from address");
  }
  if (!isDzEmail(from)) {
    throw new Error("Refusing to send from a non-D&Z address");
  }
  return from;
}
