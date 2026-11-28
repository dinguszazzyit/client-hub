import { createMissiveClient } from "../src/lib/missive/client";

const DEFAULT_URL = "https://dz-client-hub.vercel.app/api/webhooks/missive";

async function main() {
  if (!process.env.MISSIVE_API_TOKEN?.trim()) {
    console.error("MISSIVE_API_TOKEN is not set");
    process.exit(1);
  }
  const url = process.env.MISSIVE_WEBHOOK_URL?.trim() || DEFAULT_URL;
  const organization = process.env.MISSIVE_ORGANIZATION_ID?.trim();
  const client = createMissiveClient();
  const response = await client.post<{ hooks?: { id?: string } }>("/v1/hooks", {
    hooks: {
      type: "incoming_email",
      url,
      ...(organization ? { organization } : {}),
    },
  });
  console.log(JSON.stringify({ ok: true, id: response.hooks?.id ?? null, url }, null, 2));
  console.log(
    [
      "Missive created a rule with a Webhook action.",
      "The hooks API does not set the signature secret or the shared-inbox scope.",
      "Open Settings → Rules, edit the new rule, set it to Incoming email on all shared team inboxes,",
      `and set the Webhook signature secret to the same value as MISSIVE_WEBHOOK_SECRET.`,
      `URL: ${url}`,
    ].join("\n"),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
