import { prisma } from "@/lib/prisma";
import { missiveConfigured } from "@/lib/env";

export const runtime = "nodejs";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return Response.json({ ok: true, missiveConfigured: missiveConfigured() });
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
}
