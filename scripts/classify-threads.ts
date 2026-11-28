import { prisma } from "../src/lib/prisma";
import { classifyThread } from "../src/lib/classify";

async function main() {
  const domains = (await prisma.clientDomain.findMany({ select: { domain: true } })).map((row) => row.domain);
  const contacts = (await prisma.clientContact.findMany({ select: { email: true } })).map((row) => row.email);
  const threads = await prisma.thread.findMany({
    where: { classificationLocked: false },
    include: { messages: { select: { senderAddress: true, subject: true, bodyText: true, recipients: true } } },
  });
  let client = 0;
  let notClient = 0;
  for (const thread of threads) {
    const emails = thread.messages.flatMap((message) => {
      const found = [message.senderAddress || ""];
      if (Array.isArray(message.recipients)) {
        for (const recipient of message.recipients) {
          if (recipient && typeof recipient === "object" && "address" in recipient && typeof recipient.address === "string") {
            found.push(recipient.address);
          }
        }
      }
      return found;
    });
    const decision = classifyThread({
      clientId: thread.clientId,
      emails,
      clientDomains: domains,
      contactEmails: contacts,
      subject: thread.subject,
      preview: thread.messages.map((message) => message.bodyText || "").join("\n"),
    });
    await prisma.thread.update({
      where: { id: thread.id },
      data: { classification: decision.classification, classificationReason: decision.reason },
    });
    if (decision.classification === "client") client += 1;
    else notClient += 1;
  }
  console.log(JSON.stringify({ threads: threads.length, client, notClient }));
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
