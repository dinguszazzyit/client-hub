-- AlterTable
ALTER TABLE "threads" ADD COLUMN "last_message_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "sync_state" ADD COLUMN "backfill_until" TIMESTAMP(3),
ADD COLUMN "backfill_complete" BOOLEAN NOT NULL DEFAULT false;
