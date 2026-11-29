import { adminStatus } from "@/lib/access";
import { getSlaSettings, saveSlaSettings, type SlaSettingsInput } from "@/lib/sla/settings";
import { getViewer } from "@/lib/viewer";
import { z } from "zod";

export const runtime = "nodejs";

const schema = z
  .object({
    hours: z.number().int(),
    nearBreachPercent: z.number().int(),
    businessDays: z.array(z.number().int()).max(7),
    start: z.string().trim().max(8),
    end: z.string().trim().max(8),
    timezone: z.string().trim().min(1).max(80),
    amOverrides: z.array(z.object({ amId: z.string().trim().min(1), hours: z.number().int() })).max(200),
    clientOverrides: z.array(z.object({ clientId: z.string().trim().min(1), hours: z.number().int() })).max(500),
  })
  .strict();

export async function GET() {
  const viewer = await getViewer();
  const status = adminStatus(viewer);
  if (status !== 200) return Response.json({ error: status === 401 ? "Unauthorized" : "Forbidden" }, { status });
  return Response.json(await getSlaSettings());
}

export async function PUT(request: Request) {
  const viewer = await getViewer();
  const status = adminStatus(viewer);
  if (status !== 200) return Response.json({ error: status === 401 ? "Unauthorized" : "Forbidden" }, { status });
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return Response.json({ error: "Check the reply window and try again." }, { status: 400 });
  const saved = await saveSlaSettings(parsed.data satisfies SlaSettingsInput);
  if (!saved.ok) return Response.json({ error: saved.error }, { status: 400 });
  return Response.json({ ok: true });
}
