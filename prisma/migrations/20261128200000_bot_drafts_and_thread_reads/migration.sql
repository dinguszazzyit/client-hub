-- AlterTable
ALTER TABLE "threads" ADD COLUMN "draft_status" TEXT,
ADD COLUMN "drafting_started_at" TIMESTAMP(3),
ADD COLUMN "classification" TEXT,
ADD COLUMN "classification_reason" TEXT,
ADD COLUMN "classification_locked" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "outbound_messages" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'am',
ADD COLUMN "cc" JSONB,
ADD COLUMN "notes_for_am" TEXT,
ADD COLUMN "sources" JSONB;

-- CreateTable
CREATE TABLE "client_contacts" (
    "id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "client_contacts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "client_contacts_email_key" ON "client_contacts"("email");
CREATE INDEX "client_contacts_client_id_idx" ON "client_contacts"("client_id");
ALTER TABLE "client_contacts" ADD CONSTRAINT "client_contacts_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "thread_reads" (
    "id" TEXT NOT NULL,
    "user_email" TEXT NOT NULL,
    "am_id" TEXT,
    "thread_id" TEXT NOT NULL,
    "last_read_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "thread_reads_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "thread_reads_user_email_thread_id_key" ON "thread_reads"("user_email", "thread_id");

-- CreateIndex
CREATE INDEX "thread_reads_thread_id_idx" ON "thread_reads"("thread_id");

-- AddForeignKey
ALTER TABLE "thread_reads" ADD CONSTRAINT "thread_reads_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Checks
ALTER TABLE "threads" ADD CONSTRAINT "threads_draft_status_check" CHECK ("draft_status" IS NULL OR "draft_status" IN ('drafting', 'ready'));
ALTER TABLE "threads" ADD CONSTRAINT "threads_classification_check" CHECK ("classification" IS NULL OR "classification" IN ('client', 'not_client'));
ALTER TABLE "outbound_messages" ADD CONSTRAINT "outbound_messages_source_check" CHECK ("source" IN ('am', 'bot'));

-- Match the other hub tables on Supabase.
ALTER TABLE "client_contacts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "thread_reads" ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "client_contacts" FROM anon';
    EXECUTE 'REVOKE ALL ON TABLE "thread_reads" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "client_contacts" FROM authenticated';
    EXECUTE 'REVOKE ALL ON TABLE "thread_reads" FROM authenticated';
  END IF;
END $$;
