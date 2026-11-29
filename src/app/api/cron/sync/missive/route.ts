import { authorizeCron } from "@/lib/cron-auth";
import { MISSIVE_CRON_BUDGET_MS } from "@/lib/cron-budget";
import { syncMissive } from "@/lib/missive/sync";
import { revalidateSidebar } from "@/lib/sidebar-cache";

export const runtime = "nodejs";
export const maxDuration = 60;

async function run(request: Request) {
  const denied = authorizeCron(request);
  if (denied) return denied;
  const missive = await syncMissive({ mode: "incremental", budgetMs: MISSIVE_CRON_BUDGET_MS });
  revalidateSidebar();
  return Response.json({
    ok: missive.ok,
    imported_threads: missive.conversations,
    imported_messages: missive.messages,
    backfill_complete: missive.backfillComplete,
    next_checkpoint: missive.nextCheckpoint,
    budgetMs: MISSIVE_CRON_BUDGET_MS,
    missive,
  });
}

export const GET = run;
export const POST = run;
