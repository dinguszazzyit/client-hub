import { syncMissive } from "../src/lib/missive/sync";

async function main() {
  const result = await syncMissive({ mode: "incremental" });
  console.log(JSON.stringify(result, null, 2));
  if (result.skipped) process.exit(0);
  if (!result.ok) process.exit(1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
