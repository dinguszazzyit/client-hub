-- Lookups that the sidebar, the draft mirror, and the sample check do on every page.

CREATE INDEX IF NOT EXISTS "outbound_messages_thread_id_idx" ON "outbound_messages" ("thread_id");

CREATE INDEX IF NOT EXISTS "thread_marks_marked_at_idx" ON "thread_marks" ("marked_at");

CREATE INDEX IF NOT EXISTS "messages_sample_idx" ON "messages" ("sample") WHERE "sample";
