import { readFileSync } from "fs";
import path from "path";
import { prisma } from "../src/lib/prisma";
import { seedFromCsv } from "../src/lib/seed/run";

async function main() {
  const file = process.env.AM_LOOKUP_CSV || path.join(process.cwd(), "data", "am_lookup.csv");
  const csv = readFileSync(file, "utf8");
  const summary = await seedFromCsv(csv);
  console.log(`Seeded ${summary.rows} clients (${summary.domains} domains, ${summary.links} AM links, ${summary.channels} preferred channels).`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
