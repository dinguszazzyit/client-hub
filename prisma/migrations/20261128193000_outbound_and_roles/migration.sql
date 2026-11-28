-- AlterTable
ALTER TABLE "ams" ADD COLUMN "role" TEXT NOT NULL DEFAULT 'am';

-- AlterTable
ALTER TABLE "threads" ADD COLUMN "quo_phone_number_id" TEXT;

-- CreateTable
CREATE TABLE "client_phones" (
    "id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "label" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_phones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbound_messages" (
    "id" TEXT NOT NULL,
    "thread_id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "from_address" TEXT NOT NULL,
    "to_address" TEXT NOT NULL,
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "approved_by" TEXT,
    "approved_at" TIMESTAMP(3),
    "sent_at" TIMESTAMP(3),
    "external_id" TEXT,
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "outbound_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "client_phones_phone_key" ON "client_phones"("phone");

-- CreateIndex
CREATE INDEX "client_phones_client_id_idx" ON "client_phones"("client_id");

-- CreateIndex
CREATE INDEX "outbound_messages_status_approved_at_idx" ON "outbound_messages"("status", "approved_at");

-- CreateIndex
CREATE INDEX "outbound_messages_client_id_created_at_idx" ON "outbound_messages"("client_id", "created_at");

-- AddForeignKey
ALTER TABLE "client_phones" ADD CONSTRAINT "client_phones_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outbound_messages" ADD CONSTRAINT "outbound_messages_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outbound_messages" ADD CONSTRAINT "outbound_messages_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Checks
ALTER TABLE "ams" ADD CONSTRAINT "ams_role_check" CHECK ("role" IN ('am', 'admin'));
ALTER TABLE "outbound_messages" ADD CONSTRAINT "outbound_messages_channel_check" CHECK ("channel" IN ('missive_email', 'quo_sms', 'slack', 'teams', 'monday'));
ALTER TABLE "outbound_messages" ADD CONSTRAINT "outbound_messages_status_check" CHECK ("status" IN ('draft', 'approved', 'sending', 'sent', 'failed'));

-- Match the other hub tables on Supabase: no anon or authenticated access.
-- Roles exist on Supabase and not on a plain Postgres, so the revoke is conditional.
ALTER TABLE "client_phones" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "outbound_messages" ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "client_phones" FROM anon';
    EXECUTE 'REVOKE ALL ON TABLE "outbound_messages" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "client_phones" FROM authenticated';
    EXECUTE 'REVOKE ALL ON TABLE "outbound_messages" FROM authenticated';
  END IF;
END $$;
