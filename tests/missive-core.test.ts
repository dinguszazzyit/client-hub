import { describe, expect, it } from "vitest";
import { buildMatcher } from "../src/lib/matching/clients";
import { GENERIC_DOMAINS } from "../src/lib/constants";
import { assertDraftWillNotSend, buildMissiveDraftPayload } from "../src/lib/missive/draft";
import { listConversationsSince } from "../src/lib/missive/paginate";
import { clampConversationLimit, computeWaitMs, MISSIVE_MAX_IN_WINDOW, MISSIVE_WINDOW_MS } from "../src/lib/missive/rate-limit";
import { syncMissive } from "../src/lib/missive/sync";
import type { MissiveHttp } from "../src/lib/missive/types";

const clients = [
  { client: { id: "c1", name: "Weekend Budget", missiveLabelName: "Weekend Budget", missiveLabelId: null }, domains: ["weekendbudget.com"] },
  { client: { id: "c2", name: "Qolo", missiveLabelName: "Qolo", missiveLabelId: "label-qolo" }, domains: ["qolo.io", "csiweb.com"] },
  { client: { id: "c3", name: "CSI Web", missiveLabelName: "CSI", missiveLabelId: null }, domains: ["csiweb.com"] },
  { client: { id: "c4", name: "City Towings", missiveLabelName: "City Towing", missiveLabelId: null }, domains: ["gmail.com"] },
];

const matcher = buildMatcher({ clients, genericDomains: GENERIC_DOMAINS, agency: "dingusandzazzy.com" });

describe("client matching", () => {
  it("prefers a shared label over a domain", () => {
    const match = matcher.match({
      labels: [{ id: "label-qolo", name: "Qolo" }],
      emails: ["person@weekendbudget.com"],
    });
    expect(match?.client.id).toBe("c2");
    expect(match?.via).toBe("label");
  });

  it("matches a unique client domain and ignores generic or shared domains", () => {
    expect(matcher.match({ emails: ["a@weekendbudget.com"] })?.client.id).toBe("c1");
    expect(matcher.match({ emails: ["a@gmail.com"] })).toBeNull();
    expect(matcher.match({ emails: ["a@csiweb.com"] })).toBeNull();
    expect(matcher.match({ emails: ["am@dingusandzazzy.com"] })).toBeNull();
    expect(matcher.match({ labels: [{ name: "CSI" }] })?.client.id).toBe("c3");
  });
});

describe("missive draft safety", () => {
  it("always sets send to false and rejects anything that could send", () => {
    const payload = buildMissiveDraftPayload({
      subject: "Re: Hello",
      bodyHtml: "<div>Hi</div>",
      from: { name: "Ada", address: "ada@dingusandzazzy.com" },
      to: [{ address: "client@example.com", name: "Client" }],
      conversationId: "conv-1",
    });
    expect(payload.drafts.send).toBe(false);
    expect(JSON.stringify(payload)).not.toMatch(/"send"\s*:\s*true/);
    expect("send_at" in payload.drafts).toBe(false);
    expect(() => assertDraftWillNotSend({ send: true })).toThrow(/Refusing/);
    expect(() => assertDraftWillNotSend({ send: false, send_at: 123 })).toThrow(/schedule/);
  });
});

describe("rate limit", () => {
  it("spaces requests to about 5 per second and caps the 15 minute window", () => {
    const now = 10_000;
    const recent = computeWaitMs(now, [now - 50], { minIntervalMs: 200, windowMs: MISSIVE_WINDOW_MS, maxInWindow: 900 });
    expect(recent.waitMs).toBe(150);
    expect(clampConversationLimit(1)).toBe(2);
    expect(clampConversationLimit(80)).toBe(50);
    expect(clampConversationLimit(Number.NaN)).toBe(25);
    const stamps = Array.from({ length: MISSIVE_MAX_IN_WINDOW }, (_, index) => now - MISSIVE_WINDOW_MS + index + 1);
    const full = computeWaitMs(now, stamps);
    expect(full.waitMs).toBeGreaterThan(0);
  });
});

describe("conversation pagination", () => {
  it("stops at the cutoff and passes until from the oldest activity", async () => {
    const calls: string[] = [];
    const http: MissiveHttp = {
      async get(path: string) {
        calls.push(path);
        if (calls.length === 1) {
          return {
            conversations: [
              { id: "new", last_activity_at: 3_000 },
              { id: "mid", last_activity_at: 2_000 },
            ],
          };
        }
        return {
          conversations: [
            { id: "old", last_activity_at: 500 },
            { id: "older", last_activity_at: 100 },
          ],
        };
      },
      async post() {
        throw new Error("drafts are not listed");
      },
      async patch() {
        return {};
      },
    };
    const conversations = await listConversationsSince(http, {
      mailbox: { team_all: "team-1" },
      sinceUnix: 1_000,
      limit: 2,
      maxPages: 5,
    });
    expect(conversations.map((conversation) => conversation.id)).toEqual(["new", "mid"]);
    expect(calls[0]).toContain("team_all=team-1");
    expect(calls[0]).toContain("limit=2");
    expect(calls[1]).toContain("until=2000");
  });
});

describe("sync without a token", () => {
  it("skips cleanly when MISSIVE_API_TOKEN is unset", async () => {
    const previous = process.env.MISSIVE_API_TOKEN;
    delete process.env.MISSIVE_API_TOKEN;
    try {
      const result = await syncMissive({ mode: "incremental" });
      expect(result.skipped).toBe(true);
      expect(result.ok).toBe(true);
      expect(result.reason).toMatch(/MISSIVE_API_TOKEN/);
    } finally {
      if (previous === undefined) delete process.env.MISSIVE_API_TOKEN;
      else process.env.MISSIVE_API_TOKEN = previous;
    }
  });
});
