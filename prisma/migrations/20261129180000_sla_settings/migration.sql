-- Reply window: one studio default, plus optional per-AM and per-client hours.
-- Client override wins over the AM override, which wins over the studio default.

CREATE TABLE "sla_settings" (
    "id" TEXT NOT NULL,
    "hours" INTEGER NOT NULL,
    "near_breach_percent" INTEGER NOT NULL,
    "business_days" INTEGER[] NOT NULL,
    "start_minute" INTEGER NOT NULL,
    "end_minute" INTEGER NOT NULL,
    "timezone" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sla_settings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "sla_overrides" (
    "id" TEXT NOT NULL,
    "am_id" TEXT,
    "client_id" TEXT,
    "hours" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sla_overrides_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "sla_overrides_am_id_key" ON "sla_overrides"("am_id");
CREATE UNIQUE INDEX "sla_overrides_client_id_key" ON "sla_overrides"("client_id");

ALTER TABLE "sla_overrides" ADD CONSTRAINT "sla_overrides_am_id_fkey" FOREIGN KEY ("am_id") REFERENCES "ams"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sla_overrides" ADD CONSTRAINT "sla_overrides_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sla_settings" ADD CONSTRAINT "sla_settings_hours_check" CHECK ("hours" BETWEEN 1 AND 80);
ALTER TABLE "sla_settings" ADD CONSTRAINT "sla_settings_near_breach_check" CHECK ("near_breach_percent" BETWEEN 1 AND 99);
ALTER TABLE "sla_settings" ADD CONSTRAINT "sla_settings_clock_check" CHECK ("start_minute" >= 0 AND "end_minute" <= 1440 AND "end_minute" > "start_minute");
ALTER TABLE "sla_settings" ADD CONSTRAINT "sla_settings_days_check" CHECK (cardinality("business_days") > 0);
ALTER TABLE "sla_overrides" ADD CONSTRAINT "sla_overrides_hours_check" CHECK ("hours" BETWEEN 1 AND 80);
ALTER TABLE "sla_overrides" ADD CONSTRAINT "sla_overrides_target_check" CHECK (("am_id" IS NOT NULL) <> ("client_id" IS NOT NULL));

INSERT INTO "sla_settings" ("id", "hours", "near_breach_percent", "business_days", "start_minute", "end_minute", "timezone", "updated_at")
VALUES ('studio', 4, 75, ARRAY[1, 2, 3, 4, 5]::INTEGER[], 540, 1080, 'America/Cancun', CURRENT_TIMESTAMP);

-- Remember the bot's original wording so a later edit can be told apart from an approval.
ALTER TABLE "outbound_messages" ADD COLUMN "original_body" TEXT;

ALTER TABLE "outbound_messages" DROP CONSTRAINT IF EXISTS "outbound_messages_status_check";
ALTER TABLE "outbound_messages" ADD CONSTRAINT "outbound_messages_status_check" CHECK ("status" IN ('draft', 'approved', 'sending', 'sent', 'failed', 'discarded'));

-- Minutes inside the business clock. Naive timestamps are UTC.
CREATE OR REPLACE FUNCTION business_minutes(
  start_at timestamptz,
  end_at timestamptz,
  tz text,
  business_days integer[],
  start_minute integer,
  end_minute integer
) RETURNS integer
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  local_start timestamp;
  local_end timestamp;
  day date;
  last_day date;
  minutes integer := 0;
  day_open timestamp;
  day_close timestamp;
  slice_start timestamp;
  slice_end timestamp;
  dow integer;
BEGIN
  IF end_at IS NULL OR start_at IS NULL OR end_at <= start_at THEN
    RETURN 0;
  END IF;
  IF end_minute <= start_minute OR business_days IS NULL OR cardinality(business_days) = 0 THEN
    RETURN 0;
  END IF;
  local_start := start_at AT TIME ZONE tz;
  local_end := end_at AT TIME ZONE tz;
  day := local_start::date;
  last_day := local_end::date;
  WHILE day <= last_day LOOP
    dow := EXTRACT(ISODOW FROM day)::integer;
    IF business_days @> ARRAY[dow] THEN
      day_open := day + make_interval(mins => start_minute);
      day_close := day + make_interval(mins => end_minute);
      slice_start := GREATEST(local_start, day_open);
      slice_end := LEAST(local_end, day_close);
      IF slice_end > slice_start THEN
        minutes := minutes + FLOOR(EXTRACT(EPOCH FROM (slice_end - slice_start)) / 60)::integer;
      END IF;
    END IF;
    day := day + 1;
  END LOOP;
  RETURN minutes;
END;
$$;

ALTER TABLE "sla_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sla_overrides" ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "sla_settings" FROM anon';
    EXECUTE 'REVOKE ALL ON TABLE "sla_overrides" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "sla_settings" FROM authenticated';
    EXECUTE 'REVOKE ALL ON TABLE "sla_overrides" FROM authenticated';
  END IF;
END $$;
