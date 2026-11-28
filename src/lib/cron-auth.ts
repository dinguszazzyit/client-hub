import { bearerMatches } from "@/lib/security";

export function authorizeCron(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: "CRON_SECRET is not set" }, { status: 503 });
  const alt = request.headers.get("x-cron-secret");
  const authorized =
    bearerMatches(request.headers.get("authorization"), secret) ||
    bearerMatches(alt ? `Bearer ${alt}` : null, secret);
  if (!authorized) return Response.json({ error: "Unauthorized" }, { status: 401 });
  return null;
}
