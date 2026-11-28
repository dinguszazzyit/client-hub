import { prisma } from "@/lib/prisma";
import { channelPlatform, parseLookupCsv, type LookupRow } from "@/lib/seed/parse-lookup";
import { slugify } from "@/lib/text";

export async function seedFromCsv(csv: string) {
  const rows = parseLookupCsv(csv);
  const summary = { clients: 0, domains: 0, ams: 0, links: 0, channels: 0, contacts: 0 };
  for (const row of rows) {
    await seedRow(row, summary);
  }
  return { ...summary, rows: rows.length };
}

async function seedRow(row: LookupRow, summary: { clients: number; domains: number; ams: number; links: number; channels: number; contacts: number }) {
  const client = await prisma.client.upsert({
    where: { name: row.name },
    create: {
      name: row.name,
      status: row.status,
      squad: row.squad,
      preferredChannel: row.preferredChannel,
      missiveLabelName: row.missiveLabelName,
    },
    update: {
      status: row.status,
      squad: row.squad,
      preferredChannel: row.preferredChannel,
      missiveLabelName: row.missiveLabelName,
    },
  });
  summary.clients += 1;

  if (row.domains.length === 0) {
    await prisma.clientDomain.deleteMany({ where: { clientId: client.id } });
  } else {
    await prisma.clientDomain.deleteMany({
      where: { clientId: client.id, domain: { notIn: row.domains } },
    });
    for (const domain of row.domains) {
      await prisma.clientDomain.upsert({
        where: { clientId_domain: { clientId: client.id, domain } },
        create: { clientId: client.id, domain },
        update: {},
      });
      summary.domains += 1;
    }
  }

  for (const email of row.contacts) {
    await prisma.clientContact.upsert({
      where: { email },
      create: { clientId: client.id, email },
      update: { clientId: client.id },
    });
    summary.contacts += 1;
  }

  const amIds: string[] = [];
  for (const person of row.ams) {
    if (!person.email) continue;
    const am = await prisma.am.upsert({
      where: { email: person.email },
      create: { email: person.email, name: person.name },
      update: { name: person.name },
    });
    amIds.push(am.id);
    summary.ams += 1;
    await prisma.clientAm.upsert({
      where: { clientId_amId: { clientId: client.id, amId: am.id } },
      create: { clientId: client.id, amId: am.id },
      update: {},
    });
    summary.links += 1;
  }
  if (amIds.length === 0) {
    await prisma.clientAm.deleteMany({ where: { clientId: client.id } });
  } else {
    await prisma.clientAm.deleteMany({
      where: { clientId: client.id, amId: { notIn: amIds } },
    });
  }

  const channelIds: string[] = [];
  for (const name of row.preferredChannels) {
    const platform = channelPlatform(name);
    const externalId = `preferred:${slugify(row.name)}:${platform}:${slugify(name)}`;
    const channel = await prisma.channel.upsert({
      where: { platform_externalId: { platform, externalId } },
      create: {
        platform,
        externalId,
        name,
        preferred: true,
        clientId: client.id,
      },
      update: {
        name,
        preferred: true,
        clientId: client.id,
      },
    });
    channelIds.push(channel.id);
    summary.channels += 1;
  }
  await prisma.channel.deleteMany({
    where: {
      clientId: client.id,
      preferred: true,
      ...(channelIds.length ? { id: { notIn: channelIds } } : {}),
    },
  });
}
