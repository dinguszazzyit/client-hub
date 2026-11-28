import { prisma } from "../src/lib/prisma";
import { upsertNormalizedMessage } from "../src/lib/messages/upsert";

const NOTE = "[SAMPLE DATA — not a real client message] ";

function ago(days: number, hours = 0) {
  return new Date(Date.now() - (days * 24 + hours) * 60 * 60 * 1000);
}

async function main() {
  await prisma.message.deleteMany({ where: { sample: true, externalId: { startsWith: "sample-" } } });
  await prisma.thread.deleteMany({ where: { sample: true, externalId: { startsWith: "sample-" } } });

  const weekend = await must("Weekend Budget");
  const qolo = await must("Qolo");
  const aha = await must("The AHA Group");
  const carmella = await must("Carmella");
  const century = await must("Century Snacks");
  const empire = await must("Empire Partners");
  const banff = await must("Banff Lodging");
  const safecare = await must("Safecare BC");
  const station = await must("StationMD");
  const lincoln = await must("Lincoln Learning Solutions");
  const progeorgia = await must("ProGeorgia");

  const threads: SampleThread[] = [
    {
      client: weekend,
      platform: "missive",
      externalId: "sample-weekend-missive",
      subject: "SAMPLE: Homepage revision",
      sourceUrl: "https://example.com/sample/missive/weekend-homepage",
      messages: [
        out(weekend, 20, 2, "SAMPLE: Homepage revision", "Sharing the first pass of the homepage. The hero is still a placeholder."),
        inn(weekend, "jordan@weekendbudget.com", "Jordan Lee", 18, 1, "SAMPLE: Homepage revision", "Thanks — can the headline mention the Sunday reset?"),
        out(weekend, 12, 3, "SAMPLE: Homepage revision", "Updated the headline and tightened the pricing section."),
        inn(weekend, "jordan@weekendbudget.com", "Jordan Lee", 6, 4, "SAMPLE: Homepage revision", "Pricing looks right. The photo of the kitchen still feels dark."),
        out(weekend, 3, 2, "SAMPLE: Homepage revision", "Swapped the kitchen photo and sent a preview link."),
        inn(weekend, "jordan@weekendbudget.com", "Jordan Lee", 1, 5, "SAMPLE: Homepage revision", "Close. Can we see the revised homepage tomorrow morning?"),
        out(weekend, 0, 26, "SAMPLE: Homepage revision", "Will have the revision over before standup."),
        inn(weekend, "jordan@weekendbudget.com", "Jordan Lee", 0, 2, "SAMPLE: Homepage revision", "Perfect. Please also drop the old testimonial."),
      ],
    },
    {
      client: weekend,
      platform: "slack",
      externalId: "sample-weekend-slack",
      subject: "SAMPLE: #client-weekend-budget",
      sourceUrl: "https://example.com/sample/slack/weekend-budget",
      messages: [
        inn(weekend, "jordan@weekendbudget.com", "Jordan Lee", 2, 3, "SAMPLE: #client-weekend-budget", "Quick one: the footer link 404s."),
        out(weekend, 1, 2, "SAMPLE: #client-weekend-budget", "Found it — the old campaign URL. Fixing now."),
        out(weekend, 0, 6, "SAMPLE: #client-weekend-budget", "Footer link is updated. Nothing else waiting on our side."),
      ],
    },
    {
      client: qolo,
      platform: "clickup",
      externalId: "sample-qolo-clickup",
      subject: "SAMPLE: Landing page tasks",
      sourceUrl: "https://example.com/sample/clickup/qolo-landing",
      messages: [
        out(qolo, 9, 0, "SAMPLE: Landing page tasks", "Opened tasks for the hero, form, and thank-you page."),
        inn(qolo, "priya@qolo.io", "Priya Shah", 4, 2, "SAMPLE: Landing page tasks", "Please hold the form until legal sends the disclaimer."),
        out(qolo, 2, 1, "SAMPLE: Landing page tasks", "Form task is blocked on legal. Hero is in review."),
        inn(qolo, "priya@qolo.io", "Priya Shah", 0, 4, "SAMPLE: Landing page tasks", "Legal just approved the short disclaimer. Can you drop it in?"),
      ],
    },
    {
      client: aha,
      platform: "slack",
      externalId: "sample-aha-slack",
      subject: "SAMPLE: #aha-group",
      sourceUrl: "https://example.com/sample/slack/aha-group",
      messages: [
        out(aha, 8, 0, "SAMPLE: #aha-group", "Posted the March content calendar for a look."),
        inn(aha, "nina@theahagroup.org", "Nina Alvarez", 3, 4, "SAMPLE: #aha-group", "March looks good. Add the fundraiser on the 19th."),
        inn(aha, "nina@theahagroup.org", "Nina Alvarez", 1, 1, "SAMPLE: #aha-group", "Following up on the 19th — did that make the calendar?"),
      ],
    },
    {
      client: carmella,
      platform: "clickup",
      externalId: "sample-carmella-clickup",
      subject: "SAMPLE: Onboarding checklist",
      sourceUrl: "https://example.com/sample/clickup/carmella",
      messages: [
        inn(carmella, "alex@gocarmella.com", "Alex Moreau", 11, 0, "SAMPLE: Onboarding checklist", "We need the welcome email before Friday."),
        out(carmella, 7, 2, "SAMPLE: Onboarding checklist", "Draft welcome email is in the task."),
        inn(carmella, "alex@gocarmella.com", "Alex Moreau", 5, 0, "SAMPLE: Onboarding checklist", "Copy is approved."),
        out(carmella, 1, 3, "SAMPLE: Onboarding checklist", "Welcome email is scheduled inside ClickUp for your review. We did not send it."),
      ],
    },
    {
      client: century,
      platform: "missive",
      externalId: "sample-century-missive",
      subject: "SAMPLE: Trade show booth",
      sourceUrl: "https://example.com/sample/missive/century-snacks",
      messages: [
        inn(century, "sam@centurysnacks.com", "Sam Ortiz", 14, 0, "SAMPLE: Trade show booth", "Can you send the booth layout before we print?"),
        out(century, 10, 2, "SAMPLE: Trade show booth", "Layout attached in the real thread. This sample has no file."),
        out(century, 2, 5, "SAMPLE: Trade show booth", "Sent the print-ready layout for your files. Tell us if the bleed is off."),
      ],
    },
    {
      client: empire,
      platform: "slack",
      externalId: "sample-empire-slack",
      subject: "SAMPLE: #empire-partners",
      sourceUrl: "https://example.com/sample/slack/empire",
      messages: [
        out(empire, 6, 0, "SAMPLE: #empire-partners", "The proposal deck is in the channel."),
        inn(empire, "renee@empirepartners.io", "Renee Cole", 2, 2, "SAMPLE: #empire-partners", "Slide 4 should say retainers, not projects."),
        inn(empire, "renee@empirepartners.io", "Renee Cole", 0, 8, "SAMPLE: #empire-partners", "Any update on slide 4? We present tomorrow."),
      ],
    },
    {
      client: banff,
      platform: "missive",
      externalId: "sample-banff-missive",
      subject: "SAMPLE: Winter campaign photos",
      sourceUrl: "https://example.com/sample/missive/banff",
      messages: [
        inn(banff, "casey@banfflodgingco.com", "Casey Brooks", 45, 3, "SAMPLE: Winter campaign photos", "Are the lake photos still the ones we are using?"),
      ],
    },
    {
      client: safecare,
      platform: "fireflies",
      externalId: "sample-safecare-fireflies",
      subject: "SAMPLE: Quarterly check-in recording",
      sourceUrl: "https://example.com/sample/fireflies/safecare",
      messages: [
        inn(safecare, "harper@safecarebc.ca", "Harper Nguyen", 4, 1, "SAMPLE: Quarterly check-in recording", "Recording summary: Harper asked for a shorter homepage and a staff-resources link."),
        out(safecare, 3, 2, "SAMPLE: Quarterly check-in recording", "Logged the two requests from the recording. Next step is a wireframe, not a send."),
      ],
    },
    {
      client: station,
      platform: "missive",
      externalId: "sample-station-missive",
      subject: "SAMPLE: Provider directory",
      sourceUrl: "https://example.com/sample/missive/stationmd",
      messages: [
        out(station, 9, 0, "SAMPLE: Provider directory", "First pass of the directory filters is on staging."),
        inn(station, "morgan@stationmd.com", "Morgan Ellis", 5, 4, "SAMPLE: Provider directory", "Filters work. Search by city does not."),
        inn(station, "morgan@stationmd.com", "Morgan Ellis", 1, 6, "SAMPLE: Provider directory", "Checking in on city search."),
      ],
    },
    {
      client: lincoln,
      platform: "teams",
      externalId: "sample-lincoln-teams",
      subject: "SAMPLE: Course catalog",
      sourceUrl: "https://example.com/sample/teams/lincoln",
      messages: [
        out(lincoln, 15, 0, "SAMPLE: Course catalog", "Catalog import finished. 40 courses are drafts."),
        inn(lincoln, "quinn@lincolnlearningsolutions.org", "Quinn Park", 7, 2, "SAMPLE: Course catalog", "Please unpublish the two archived workshops."),
        inn(lincoln, "quinn@lincolnlearningsolutions.org", "Quinn Park", 0, 12, "SAMPLE: Course catalog", "Were those workshops removed?"),
      ],
    },
    {
      client: progeorgia,
      platform: "asana",
      externalId: "sample-progeorgia-asana",
      subject: "SAMPLE: Volunteer form",
      sourceUrl: "https://example.com/sample/asana/progeorgia",
      messages: [
        inn(progeorgia, "riley@progeorgia.org", "Riley Adams", 6, 0, "SAMPLE: Volunteer form", "The form should ask for county."),
        out(progeorgia, 2, 4, "SAMPLE: Volunteer form", "County is on the form. Marking the task done on our side."),
      ],
    },
  ];

  let count = 0;
  for (const thread of threads) {
    for (const [index, message] of thread.messages.entries()) {
      await upsertNormalizedMessage({
        platform: thread.platform,
        externalId: `${thread.externalId}-${index + 1}`,
        direction: message.direction,
        sentAt: message.sentAt,
        subject: message.subject,
        bodyText: NOTE + message.body,
        bodyHtml: `<div>${NOTE}${message.body}</div>`,
        senderName: message.direction === "outbound" ? thread.client.am.name : message.senderName,
        senderAddress: message.direction === "outbound" ? thread.client.am.email : message.senderAddress,
        recipients:
          message.direction === "outbound"
            ? [{ name: "Client", address: `hello@${thread.client.client.domains[0]?.domain || "example.com"}`, field: "to" as const }]
            : inboundRecipients(thread),
        sourceUrl: thread.sourceUrl,
        clientId: thread.client.client.id,
        sample: true,
        thread: {
          externalId: thread.externalId,
          subject: thread.subject,
          status: "open",
          sourceUrl: thread.sourceUrl,
          assigneeAmId: thread.client.am.id,
          sample: true,
        },
      });
      count += 1;
    }
  }
  console.log(`Seeded ${count} sample messages across ${threads.length} threads. They are labeled SAMPLE and are not real client communications.`);
}

type Person = { client: { id: string; domains: { domain: string }[] }; am: { id: string; name: string; email: string } };
type SampleThread = {
  client: Person;
  platform: string;
  externalId: string;
  subject: string;
  sourceUrl: string;
  messages: {
    direction: "inbound" | "outbound";
    sentAt: Date;
    subject: string;
    body: string;
    senderName?: string;
    senderAddress?: string;
  }[];
};

function inboundRecipients(thread: SampleThread) {
  const alias = missiveAlias(thread.externalId);
  if (!alias) {
    return [{ name: thread.client.am.name, address: thread.client.am.email, field: "to" as const }];
  }
  return [
    { name: "Dingus & Zazzy", address: alias, field: "to" as const },
    { name: thread.client.am.name, address: thread.client.am.email, field: "cc" as const },
  ];
}

function missiveAlias(externalId: string) {
  if (!externalId.includes("missive")) return null;
  if (externalId.includes("century") || externalId.includes("station")) return "media@dingusandzazzy.com";
  return "hi@dingusandzazzy.com";
}

function out(client: Person, days: number, hours: number, subject: string, body: string) {
  return { direction: "outbound" as const, sentAt: ago(days, hours), subject, body, senderName: client.am.name, senderAddress: client.am.email };
}

function inn(client: Person, address: string, name: string, days: number, hours: number, subject: string, body: string) {
  return { direction: "inbound" as const, sentAt: ago(days, hours), subject, body, senderName: name, senderAddress: address };
}

async function must(name: string): Promise<Person> {
  const client = await prisma.client.findUnique({
    where: { name },
    include: { ams: { include: { am: true } }, domains: true },
  });
  const am = client?.ams[0]?.am;
  if (!client || !am) throw new Error(`Seed clients before sample data. Missing ${name}.`);
  return { client, am };
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
