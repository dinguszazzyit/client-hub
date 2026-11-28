-- CreateTable
CREATE TABLE "task_requests" (
    "id" TEXT NOT NULL,
    "thread_id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "requested_by" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'requested',
    "title" TEXT,
    "description" TEXT,
    "deliverables" JSONB,
    "due_date" TIMESTAMP(3),
    "priority" TEXT,
    "assignee_type" TEXT,
    "assignee_name" TEXT,
    "assignee_email" TEXT,
    "bot_id" TEXT,
    "clickup_list_name" TEXT,
    "clickup_list_id" TEXT,
    "links" JSONB,
    "attachments" JSONB,
    "notes_for_am" TEXT,
    "sources" JSONB,
    "outbound_id" TEXT,
    "clickup_task_id" TEXT,
    "clickup_url" TEXT,
    "error" TEXT,
    "approved_by" TEXT,
    "approved_at" TIMESTAMP(3),
    "drafting_started_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "task_requests_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "task_requests_outbound_id_key" ON "task_requests"("outbound_id");
CREATE INDEX "task_requests_status_updated_at_idx" ON "task_requests"("status", "updated_at");
CREATE INDEX "task_requests_thread_id_idx" ON "task_requests"("thread_id");
CREATE INDEX "task_requests_client_id_idx" ON "task_requests"("client_id");

ALTER TABLE "task_requests" ADD CONSTRAINT "task_requests_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "task_requests" ADD CONSTRAINT "task_requests_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "task_requests" ADD CONSTRAINT "task_requests_outbound_id_fkey" FOREIGN KEY ("outbound_id") REFERENCES "outbound_messages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "task_requests" ADD CONSTRAINT "task_requests_status_check" CHECK ("status" IN ('requested', 'drafting', 'ready', 'approved', 'creating', 'created', 'failed'));
ALTER TABLE "task_requests" ADD CONSTRAINT "task_requests_assignee_type_check" CHECK ("assignee_type" IS NULL OR "assignee_type" IN ('person', 'bot'));
ALTER TABLE "task_requests" ADD CONSTRAINT "task_requests_priority_check" CHECK ("priority" IS NULL OR "priority" IN ('low', 'normal', 'high', 'urgent'));

ALTER TABLE "task_requests" ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "task_requests" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "task_requests" FROM authenticated';
  END IF;
END $$;
