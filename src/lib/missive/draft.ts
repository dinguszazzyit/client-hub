export type MissiveDraftInput = {
  subject: string;
  bodyHtml: string;
  from: { name: string; address: string };
  to: { name?: string; address: string }[];
  cc?: { name?: string; address: string }[];
  conversationId: string;
  organizationId?: string;
};

/**
 * Build a Missive create-draft body.
 * `send` is hard-coded false. This function cannot schedule or send mail.
 */
export function buildMissiveDraftPayload(input: MissiveDraftInput) {
  const drafts: Record<string, unknown> = {
    subject: input.subject,
    body: input.bodyHtml,
    from_field: { name: input.from.name, address: input.from.address },
    to_fields: input.to.map((recipient) => ({
      address: recipient.address,
      ...(recipient.name ? { name: recipient.name } : {}),
    })),
    conversation: input.conversationId,
    send: false,
    quote_previous_message: false,
    ...(input.cc && input.cc.length > 0
      ? {
          cc_fields: input.cc.map((recipient) => ({
            address: recipient.address,
            ...(recipient.name ? { name: recipient.name } : {}),
          })),
        }
      : {}),
  };
  if (input.organizationId) drafts.organization = input.organizationId;
  assertDraftWillNotSend(drafts);
  return { drafts };
}

export function assertDraftWillNotSend(drafts: Record<string, unknown>) {
  if (drafts.send !== false) {
    throw new Error("Refusing to create a Missive draft that could be sent");
  }
  if ("send_at" in drafts) {
    throw new Error("Refusing to schedule a Missive draft");
  }
  const serialized = JSON.stringify(drafts);
  if (/"send"\s*:\s*true/.test(serialized) || /"send_at"/.test(serialized)) {
    throw new Error("Refusing to send or schedule a Missive message");
  }
}

export function extractDraftResult(json: unknown) {
  if (!json || typeof json !== "object") return {};
  const root = json as Record<string, unknown>;
  const drafts = root.drafts ?? root.draft ?? root;
  const draft = Array.isArray(drafts) ? drafts[0] : drafts;
  if (!draft || typeof draft !== "object") return {};
  const record = draft as Record<string, unknown>;
  return {
    externalId: typeof record.id === "string" ? record.id : undefined,
    conversationId: typeof record.conversation === "string" ? record.conversation : undefined,
    sourceUrl: typeof record.web_url === "string" ? record.web_url : undefined,
  };
}

export function draftRecipients(
  messages: {
    direction: string;
    senderAddress: string | null;
    senderName: string | null;
    recipients: unknown;
    sentAt: Date;
  }[],
) {
  const sorted = [...messages].sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime());
  const inbound = sorted.find((message) => message.direction === "inbound" && message.senderAddress);
  if (inbound?.senderAddress) {
    return [{ address: inbound.senderAddress, name: inbound.senderName || undefined }];
  }
  for (const message of sorted) {
    if (!Array.isArray(message.recipients)) continue;
    const parsed = message.recipients.flatMap((recipient) => {
      if (!recipient || typeof recipient !== "object") return [];
      const address = "address" in recipient && typeof recipient.address === "string" ? recipient.address : "";
      const name = "name" in recipient && typeof recipient.name === "string" ? recipient.name : undefined;
      if (!address.includes("@")) return [];
      return [{ address, name }];
    });
    if (parsed.length) return parsed;
  }
  return [];
}
