-- An AM can set a thread aside as promotion, notification, or irrelevant.
-- Marked threads stay in the timeline, and drop out of waiting, SLA, and volume counts.

CREATE TABLE "thread_marks" (
    "id" TEXT NOT NULL,
    "thread_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "marked_by" TEXT NOT NULL,
    "marked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "thread_marks_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "thread_marks_thread_id_key" ON "thread_marks"("thread_id");
CREATE INDEX "thread_marks_kind_marked_at_idx" ON "thread_marks"("kind", "marked_at");

ALTER TABLE "thread_marks" ADD CONSTRAINT "thread_marks_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "thread_marks" ADD CONSTRAINT "thread_marks_kind_check" CHECK ("kind" IN ('promotion', 'notification', 'irrelevant'));

ALTER TABLE "thread_marks" ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "thread_marks" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "thread_marks" FROM authenticated';
  END IF;
END $$;
