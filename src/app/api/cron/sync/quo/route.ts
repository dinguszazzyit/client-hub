import { authorizeCron } from "@/lib/cron-auth";
import { QUO_CRON_BUDGET_MS } from "@/lib/cron-budget";
import { syncQuo } from "@/lib/quo/sync";
import { revalidateSidebar } from "@/lib/sidebar-cache";

export const runtime = "nodejs";
export const maxDuration = 60;

async function run(request: Request) {
  const denied = authorizeCron(request);
  if (denied) return denied;
  const quo = await syncQuo({ budgetMs: QUO_CRON_BUDGET_MS });
  revalidateSidebar();
  return Response.json({ ok: quo.ok, quo, budgetMs: QUO_CRON_BUDGET_MS });
}

export const GET = run;
export const POST = run;
