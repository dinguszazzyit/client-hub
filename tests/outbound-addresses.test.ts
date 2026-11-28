import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma";
import { saveBotDraft } from "../src/lib/bot/drafts";
import { joinAddresses, splitAddresses, unescapeNewlines } from "../src/lib/outbound/addresses";

const prefix = `draft-${Date.now()}`;

describe("outbound addresses", () => {
  it("splits a comma-separated To into separate addresses", () => {
    expect(splitAddresses("michael@swirlfilms.com, eric@swirlfilms.com")).toEqual([
      "michael@swirlfilms.com",
      "eric@swirlfilms.com",
    ]);
    expect(splitAddresses(["michael@swirlfilms.com, eric@swirlfilms.com", "david@swirlfilms.com"])).toEqual([
      "michael@swirlfilms.com",
      "eric@swirlfilms.com",
      "david@swirlfilms.com",
    ]);
    expect(joinAddresses(["eric@swirlfilms.com", "michael@swirlfilms.com"])).toBe(
      "eric@swirlfilms.com, michael@swirlfilms.com",
    );
  });

  it("turns a literal backslash-n into a line break", () => {
    expect(unescapeNewlines("Chat soon,\\nErina")).toBe("Chat soon,\nErina");
    expect(unescapeNewlines("Already\nbroken")).toBe("Already\nbroken");
  });
});

describe("bot draft save", () => {
  afterAll(async () => {
    await prisma.outboundMessage.deleteMany({ where: { client: { name: { startsWith: prefix } } } });
    await prisma.thread.deleteMany({ where: { externalId: { startsWith: prefix } } });
    await prisma.client.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  it("writes the body on the draft row and updates that same row", async () => {
    const client = await prisma.client.create({ data: { name: `${prefix} Bloomkin`, squad: "Test" } });
    const thread = await prisma.thread.create({
      data: {
        platform: "missive",
        externalId: `${prefix}-conv`,
        clientId: client.id,
        subject: "Re: Looking forward to connecting with you!",
        replyFromAddress: "hi@dingusandzazzy.com",
      },
    });
    const first = await saveBotDraft({
      thread_id: thread.id,
      channel: "missive_email",
      from_address: "hi@dingusandzazzy.com",
      to: "anitaandrews@mac.com",
      body: "Hey Anita,\n\nThanks for letting me know!",
      notes_for_am: "Chat soon,\\nErina",
    });
    expect(first.ok).toBe(true);
    const second = await saveBotDraft({
      thread_id: thread.id,
      channel: "missive_email",
      from_address: "hi@dingusandzazzy.com",
      to: ["michael@swirlfilms.com", "eric@swirlfilms.com"],
      cc: "smxlventures@gmail.com, david@swirlfilms.com",
      body: "Hi Michael and Eric,",
      notes_for_am: "Best,\\nMax",
    });
    expect(second.ok && first.ok && second.id).toBe(first.ok ? first.id : "");
    const rows = await prisma.outboundMessage.findMany({ where: { threadId: thread.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.body).toBe("Hi Michael and Eric,");
    expect(rows[0]?.toAddress).toBe("michael@swirlfilms.com, eric@swirlfilms.com");
    expect(rows[0]?.cc).toEqual(["smxlventures@gmail.com", "david@swirlfilms.com"]);
  });
});
