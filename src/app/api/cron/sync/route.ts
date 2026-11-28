import { stubConnectors } from "@/lib/connectors";
import { syncMissive } from "@/lib/missive/sync";
import { sendApprovedOutbound } from "@/lib/outbound/send";
import { syncQuo } from "@/lib/quo/sync";
import { bearerMatches } from "@/lib/security";

export const runtime = "nodejs";
export const maxDuration = 300;

async function run(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: "CRON_SECRET is not set" }, { status: 503 });
  const alt = request.headers.get("x-cron-secret");
  const authorized =
    bearerMatches(request.headers.get("authorization"), secret) ||
    bearerMatches(alt ? `Bearer ${alt}` : null, secret);
  if (!authorized) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const outbound = await sendApprovedOutbound();
  const quo = await syncQuo();
  const missive = await syncMissive({ mode: "incremental" });
  const stubs = [];
  for (const connector of stubConnectors) {
    stubs.push(await connector.sync());
  }
  return Response.json({
    ok: missive.ok,
    imported_threads: missive.conversations,
    imported_messages: missive.messages,
    backfill_complete: missive.backfillComplete,
    next_checkpoint: missive.nextCheckpoint,
    outbound,
    quo,
    missive,
    stubs,
  });
}

export const GET = run;
export const POST = run;
