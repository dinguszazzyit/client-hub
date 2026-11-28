import { createHmac } from "crypto";
import { afterAll, describe, expect, it } from "vitest";
import { classifyThread } from "../src/lib/classify";
import { shouldAssign } from "../src/lib/missive/writeback";
import { decideMissiveWebhook, ingestMissiveWebhookConversation, verifyMissiveSignature } from "../src/lib/missive/webhook";
import { prisma } from "../src/lib/prisma";
import type { MissiveHttp } from "../src/lib/missive/types";

describe("conversation classification", () => {
  it("marks a known domain or contact as client and bulk mail as not a client", () => {
    expect(
      classifyThread({ emails: ["pat@weekendbudget.com"], clientDomains: ["weekendbudget.com"] }).classification,
    ).toBe("client");
    expect(classifyThread({ clientId: "abc", emails: ["news@mailchimp.com"] }).reason).toMatch(/belongs to a client/);
    expect(classifyThread({ emails: ["ada@gmail.com"], contactEmails: ["ada@gmail.com"] }).reason).toMatch(/known contact/);
    expect(classifyThread({ emails: ["stranger@gmail.com"], clientDomains: ["gmail.com", "icloud.com"] }).classification).toBe("not_client");
    expect(classifyThread({ emails: ["stranger@gmail.com"], clientDomains: ["gmail.com"] }).reason).not.toMatch(/^domain /);
    const bulk = classifyThread({
      emails: ["news@mailchimp.com"],
      subject: "Weekly digest",
      headers: { "List-Unsubscribe": "<mailto:unsubscribe@mailchimp.com>" },
    });
    expect(bulk.classification).toBe("not_client");
    expect(bulk.reason).toMatch(/bulk/);
    expect(classifyThread({ emails: ["noreply@brand.com"], subject: "Your receipt" }).reason).toMatch(/noreply/);
    expect(classifyThread({ emails: ["hello@sendgrid.net"], subject: "Hello" }).reason).toMatch(/marketing/);
    expect(classifyThread({ emails: ["sam@cold.co"], subject: "Quick question about a partnership" }).reason).toMatch(/cold pitch/);
    expect(classifyThread({ emails: ["sam@unknown.example"], subject: "Hello" }).classification).toBe("not_client");
  });

  it("does not reassign a conversation that already has an assignee", () => {
    expect(shouldAssign([])).toBe(true);
    expect(shouldAssign([{ email: "bpaixao@dingusandzazzy.com" }])).toBe(false);
  });
});

describe("missive webhook", () => {
  const secret = "webhook-test-secret";

  afterAll(async () => {
    await prisma.message.deleteMany({ where: { externalId: { startsWith: "hook-" } } });
    await prisma.thread.deleteMany({ where: { externalId: { startsWith: "hook-" } } });
    await prisma.$disconnect();
  });

  it("verifies the HMAC and rejects a missing or wrong secret", () => {
    const body = JSON.stringify({ conversation: { id: "abc" }, latest_message: { id: "m1" } });
    const signature = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
    expect(verifyMissiveSignature(body, signature, secret)).toBe(true);
    expect(verifyMissiveSignature(body, signature, "other")).toBe(false);
    expect(verifyMissiveSignature(body, null, secret)).toBe(false);
    process.env.MISSIVE_WEBHOOK_SECRET = secret;
    expect(decideMissiveWebhook(body, "sha256=dead").status).toBe(401);
    delete process.env.MISSIVE_WEBHOOK_SECRET;
    expect(decideMissiveWebhook(body, signature).status).toBe(401);
    process.env.MISSIVE_WEBHOOK_SECRET = secret;
    expect(decideMissiveWebhook(body, signature).conversationId).toBe("abc");
    expect(decideMissiveWebhook(JSON.stringify({ rule: { type: "incoming_email" } }), sign(JSON.stringify({ rule: { type: "incoming_email" } }))).body.handshake).toBe(true);
  });

  it("imports a conversation once when the webhook fires twice", async () => {
    process.env.MISSIVE_WEBHOOK_SECRET = secret;
    const calls: string[] = [];
    const client: MissiveHttp = {
      async get(path: string) {
        calls.push(path);
        if (path.startsWith("/v1/conversations/hook-1") && !path.includes("/messages")) {
          return {
            conversations: {
              id: "hook-1",
              subject: "Hello",
              last_activity_at: 1_700_000_000,
              web_url: "https://example.com/sample/hook",
              users: [],
              shared_labels: [],
            },
          };
        }
        if (path.includes("/messages?")) {
          return {
            messages: [
              {
                id: "hook-msg-1",
                preview: "Are we on?",
                delivered_at: 1_700_000_000,
                from_field: { address: "pat@unknown.example", name: "Pat" },
                to_fields: [{ address: "hi@dingusandzazzy.com" }],
              },
            ],
          };
        }
        if (path.startsWith("/v1/messages/")) {
          return { messages: { id: "hook-msg-1", body: "<div>Are we on?</div>" } };
        }
        throw new Error(path);
      },
      async post() {
        throw new Error("no post");
      },
      async patch() {
        return {};
      },
    };
    const first = await ingestMissiveWebhookConversation("hook-1", client);
    const second = await ingestMissiveWebhookConversation("hook-1", client);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    const stored = await prisma.message.findMany({ where: { externalId: "hook-msg-1" } });
    expect(stored).toHaveLength(1);
    const thread = await prisma.thread.findUnique({ where: { platform_externalId: { platform: "missive", externalId: "hook-1" } } });
    expect(thread?.classification).toBe("not_client");
    expect(thread?.lastMessageAt).toBeTruthy();
    expect(calls.filter((call) => call.includes("/messages?")).length).toBe(1);
  });
});

function sign(body: string) {
  return `sha256=${createHmac("sha256", "webhook-test-secret").update(body).digest("hex")}`;
}
