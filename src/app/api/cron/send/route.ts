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
  const [outbound, quo] = await Promise.all([sendApprovedOutbound(), syncQuo()]);
  return Response.json({ ok: true, outbound, quo });
}

export const GET = run;
export const POST = run;
