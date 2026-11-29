-- Remember the Missive draft that mirrors a Hub draft, and whether the last sync worked.
-- Nullable so existing rows stay valid. A Missive failure never removes the Hub draft.

ALTER TABLE "outbound_messages" ADD COLUMN "missive_draft_id" TEXT;
ALTER TABLE "outbound_messages" ADD COLUMN "missive_sync_status" TEXT;
ALTER TABLE "outbound_messages" ADD COLUMN "missive_sync_error" TEXT;
ALTER TABLE "outbound_messages" ADD COLUMN "missive_synced_at" TIMESTAMP(3);

ALTER TABLE "outbound_messages" ADD CONSTRAINT "outbound_messages_missive_sync_status_check"
  CHECK ("missive_sync_status" IS NULL OR "missive_sync_status" IN ('pending', 'synced', 'failed', 'removed', 'skipped'));
