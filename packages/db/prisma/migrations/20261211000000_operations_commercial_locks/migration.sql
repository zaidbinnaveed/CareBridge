-- Backfill existing Phase 1 databases. A fresh database gets all defaults from its seed.
INSERT INTO "SystemSetting" ("key", "value", "description", "updatedAt")
SELECT 'operations.callbackBusinessMinutes', '120'::jsonb, 'Business minutes allowed for the first callback', now()
WHERE EXISTS (SELECT 1 FROM "SystemSetting" WHERE "key" = 'business.timeZone')
ON CONFLICT ("key") DO NOTHING;

-- Commercial snapshots survive rate changes and unsigned change orders.
CREATE FUNCTION carebridge_lock_commercial_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'QuoteVersion' THEN
    IF OLD."sentAt" IS NOT NULL THEN
      RAISE EXCEPTION 'Sent quote versions are immutable' USING ERRCODE = '23514';
    END IF;
  ELSIF OLD."lockedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'Locked commercial snapshots are immutable' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "QuoteVersion_sent_lock" BEFORE UPDATE OR DELETE ON "QuoteVersion"
FOR EACH ROW EXECUTE FUNCTION carebridge_lock_commercial_snapshot();

CREATE TRIGGER "RateSheet_signed_lock" BEFORE UPDATE OR DELETE ON "RateSheet"
FOR EACH ROW EXECUTE FUNCTION carebridge_lock_commercial_snapshot();

CREATE TRIGGER "RateVersion_locked_lock" BEFORE UPDATE OR DELETE ON "RateVersion"
FOR EACH ROW EXECUTE FUNCTION carebridge_lock_commercial_snapshot();
