import { stubConnectors } from "@/lib/connectors";
import { authorizeCron } from "@/lib/cron-auth";
import { CRON_TOTAL_BUDGET_MS, MISSIVE_CRON_BUDGET_MS, QUO_CRON_BUDGET_MS, remainingSlice } from "@/lib/cron-budget";
import { syncMissive } from "@/lib/missive/sync";
import { sendApprovedOutbound } from "@/lib/outbound/send";
import { syncQuo } from "@/lib/quo/sync";
import { revalidateSidebar } from "@/lib/sidebar-cache";

export const runtime = "nodejs";
export const maxDuration = 60;

async function run(request: Request) {
  const denied = authorizeCron(request);
  if (denied) return denied;

  const started = Date.now();
  const outbound = await sendApprovedOutbound();
  const quoMs = remainingSlice(Date.now() - started, QUO_CRON_BUDGET_MS);
  const quo = quoMs >= 1_000 ? await syncQuo({ budgetMs: quoMs }) : skippedQuo();
  const missiveMs = remainingSlice(Date.now() - started, MISSIVE_CRON_BUDGET_MS);
  const missive = missiveMs >= 1_000 ? await syncMissive({ mode: "incremental", budgetMs: missiveMs }) : skippedMissive();
  const stubs = [];
  if (Date.now() - started < CRON_TOTAL_BUDGET_MS) {
    for (const connector of stubConnectors) {
      stubs.push(await connector.sync());
    }
  }
  revalidateSidebar();
  return Response.json({
    ok: missive.ok,
    imported_threads: missive.conversations,
    imported_messages: missive.messages,
    backfill_complete: missive.backfillComplete,
    next_checkpoint: missive.nextCheckpoint,
    budgets: { totalMs: CRON_TOTAL_BUDGET_MS, quoMs, missiveMs },
    outbound,
    quo,
    missive,
    stubs,
  });
}

function skippedQuo() {
  return {
    ok: true,
    skipped: true,
    reason: "No time left in this cron run",
    mode: "backfill" as const,
    messages: 0,
    conversations: 0,
    matched: 0,
    unmatched: 0,
    finished: false,
    backfillComplete: false,
    nextCheckpoint: null,
    stoppedForBudget: true,
  };
}

function skippedMissive() {
  return {
    ok: true,
    skipped: true,
    reason: "No time left in this cron run",
    mode: "incremental" as const,
    conversations: 0,
    messages: 0,
    matchedClients: 0,
    unmatched: 0,
    errors: [],
    since: new Date().toISOString(),
    until: new Date().toISOString(),
    backfillComplete: false,
    nextCheckpoint: null,
    stoppedForBudget: true,
  };
}

export const GET = run;
export const POST = run;
