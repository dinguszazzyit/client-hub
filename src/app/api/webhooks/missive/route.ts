import { after } from "next/server";
import { decideMissiveWebhook, ingestMissiveWebhookConversation } from "@/lib/missive/webhook";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const rawBody = await request.text();
  const decision = decideMissiveWebhook(rawBody, request.headers.get("x-hook-signature"));
  if (decision.conversationId) {
    const conversationId = decision.conversationId;
    after(() => {
      ingestMissiveWebhookConversation(conversationId).catch((error) => {
        console.error("missive webhook background ingest failed", conversationId, error instanceof Error ? error.message : error);
      });
    });
  }
  return Response.json(decision.body, { status: decision.status });
}
