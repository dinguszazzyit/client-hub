import { describe, expect, it } from "vitest";
import { resolveDraftFrom, selectReplyFromAddress } from "../src/lib/missive/reply-from";

const domain = "dingusandzazzy.com";

describe("selectReplyFromAddress", () => {
  it("picks the first team address in To when there are several recipients", () => {
    const address = selectReplyFromAddress({
      agencyDomain: domain,
      recipients: [
        { address: "jordan@weekendbudget.com", field: "to" },
        { address: "Hi@DingusAndZazzy.com", name: "Studio", field: "to" },
        { address: "media@dingusandzazzy.com", field: "to" },
        { address: "bpaixao@dingusandzazzy.com", field: "cc" },
      ],
    });
    expect(address).toBe("hi@dingusandzazzy.com");
  });

  it("uses Cc when To has no team address", () => {
    const address = selectReplyFromAddress({
      agencyDomain: domain,
      recipients: [
        { address: "jordan@weekendbudget.com", field: "to" },
        { address: "sam@gmail.com", field: "to" },
        { address: "Media Team <ignored>", field: "cc" },
        { address: "media@dingusandzazzy.com", name: "Media", field: "cc" },
      ],
    });
    expect(address).toBe("media@dingusandzazzy.com");
  });

  it("reads the original To from a forwarded message instead of the outer envelope", () => {
    const address = selectReplyFromAddress({
      agencyDomain: domain,
      subject: "Fwd: Winter campaign photos",
      recipients: [{ address: "person@gmail.com", field: "to" }],
      bodyText: [
        "See below.",
        "",
        "---------- Forwarded message ---------",
        "From: Casey Brooks <casey@banfflodgingco.com>",
        "To: Media Team <media@dingusandzazzy.com>",
        "Cc: hi@dingusandzazzy.com",
        "",
        "Are the lake photos still the ones we are using?",
      ].join("\n"),
    });
    expect(address).toBe("media@dingusandzazzy.com");
  });

  it("returns null when nobody on the team was addressed", () => {
    expect(
      selectReplyFromAddress({
        agencyDomain: domain,
        recipients: [
          { address: "jordan@weekendbudget.com", field: "to" },
          { address: "sam@gmail.com", field: "cc" },
          { address: "hi@dingusandzazzy.com", field: "bcc" },
        ],
      }),
    ).toBeNull();
  });

  it("matches an extra Missive alias that is not on the agency domain", () => {
    expect(
      selectReplyFromAddress({
        agencyDomain: domain,
        aliases: ["studio@example-alias.test"],
        recipients: [{ address: "studio@example-alias.test", field: "to" }],
      }),
    ).toBe("studio@example-alias.test");
  });
});

describe("resolveDraftFrom", () => {
  it("uses the thread address and ignores the fallback when the thread has one", () => {
    const resolved = resolveDraftFrom({
      threadReplyFrom: "hi@dingusandzazzy.com",
      fallback: "media@dingusandzazzy.com",
      requestedFrom: "media@dingusandzazzy.com",
      knownAliases: ["hi@dingusandzazzy.com"],
    });
    expect(resolved).toEqual({ ok: false, error: expect.stringMatching(/not a D&Z alias/) });
    expect(
      resolveDraftFrom({
        threadReplyFrom: "hi@dingusandzazzy.com",
        fallback: "media@dingusandzazzy.com",
      }),
    ).toEqual({ ok: true, address: "hi@dingusandzazzy.com" });
  });

  it("allows another alias already seen on the client", () => {
    expect(
      resolveDraftFrom({
        threadReplyFrom: "hi@dingusandzazzy.com",
        requestedFrom: "media@dingusandzazzy.com",
        knownAliases: ["hi@dingusandzazzy.com", "media@dingusandzazzy.com"],
        fallback: "desk@dingusandzazzy.com",
      }),
    ).toEqual({ ok: true, address: "media@dingusandzazzy.com" });
  });

  it("uses MISSIVE_FROM_ADDRESS only when the thread has no team recipient", () => {
    expect(
      resolveDraftFrom({
        threadReplyFrom: null,
        fallback: "hi@dingusandzazzy.com",
      }),
    ).toEqual({ ok: true, address: "hi@dingusandzazzy.com" });
  });

  it("blocks draft creation when neither a team recipient nor a fallback exists", () => {
    const resolved = resolveDraftFrom({ threadReplyFrom: null, fallback: null });
    expect(resolved.ok).toBe(false);
    if (!resolved.ok) expect(resolved.error).toMatch(/Nothing was sent/);
  });
});
