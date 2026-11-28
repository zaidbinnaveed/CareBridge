-- Integrity guards that Prisma's schema language cannot express.
-- Domain rules live in packages/domain; these constraints are defence in depth
-- so that a bug or a manual SQL session cannot break the core invariants.

-- ---------------------------------------------------------------------------
-- Append-only tables: LedgerEntry, PointsLedger, AuditLog
-- ---------------------------------------------------------------------------
CREATE FUNCTION cb_reject_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Table "%" is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER "LedgerEntry_append_only"
  BEFORE UPDATE OR DELETE ON "LedgerEntry"
  FOR EACH ROW EXECUTE FUNCTION cb_reject_mutation();
CREATE TRIGGER "LedgerEntry_no_truncate"
  BEFORE TRUNCATE ON "LedgerEntry"
  FOR EACH STATEMENT EXECUTE FUNCTION cb_reject_mutation();

CREATE TRIGGER "PointsLedger_append_only"
  BEFORE UPDATE OR DELETE ON "PointsLedger"
  FOR EACH ROW EXECUTE FUNCTION cb_reject_mutation();
CREATE TRIGGER "PointsLedger_no_truncate"
  BEFORE TRUNCATE ON "PointsLedger"
  FOR EACH STATEMENT EXECUTE FUNCTION cb_reject_mutation();

CREATE TRIGGER "AuditLog_append_only"
  BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION cb_reject_mutation();
CREATE TRIGGER "AuditLog_no_truncate"
  BEFORE TRUNCATE ON "AuditLog"
  FOR EACH STATEMENT EXECUTE FUNCTION cb_reject_mutation();

-- ---------------------------------------------------------------------------
-- Legal hold: an episode under hold can never be hard-deleted
-- ---------------------------------------------------------------------------
CREATE FUNCTION cb_reject_held_episode_delete() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."legalHold" THEN
    RAISE EXCEPTION 'Episode % is under legal hold and cannot be deleted', OLD."episodeCode"
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER "Episode_legal_hold"
  BEFORE DELETE ON "Episode"
  FOR EACH ROW EXECUTE FUNCTION cb_reject_held_episode_delete();

-- ---------------------------------------------------------------------------
-- Formats and ranges (codes are padded to at least 4 digits; no upper cap)
-- ---------------------------------------------------------------------------
ALTER TABLE "Episode"
  ADD CONSTRAINT "Episode_code_format" CHECK ("episodeCode" ~ '^EOC-[0-9]{4}-[0-9]{4,}$');
ALTER TABLE "Referral"
  ADD CONSTRAINT "Referral_code_format" CHECK ("referralCode" ~ '^REF-[0-9]{4}-[0-9]{4,}$');
ALTER TABLE "IdSequence"
  ADD CONSTRAINT "IdSequence_range" CHECK ("lastValue" >= 0);

-- BR-6: shift length 8 h to 16 h.
ALTER TABLE "Shift"
  ADD CONSTRAINT "Shift_length_8_to_16h"
  CHECK ("endsAt" - "startsAt" BETWEEN interval '8 hours' AND interval '16 hours');

-- At most one current assignment per shift.
CREATE UNIQUE INDEX "ShiftAssignment_one_current_per_shift"
  ON "ShiftAssignment" ("shiftId") WHERE "status" = 'ASSIGNED';

-- Credential alerts fire at 60, 30 and 14 days only (BR-14).
ALTER TABLE "CredentialAlert"
  ADD CONSTRAINT "CredentialAlert_threshold" CHECK ("threshold" IN (60, 30, 14));

-- Credential documents: max 10 MB, PDF / JPG / PNG (N-2.2).
ALTER TABLE "CredentialDocument"
  ADD CONSTRAINT "CredentialDocument_size" CHECK ("sizeBytes" > 0 AND "sizeBytes" <= 10485760),
  ADD CONSTRAINT "CredentialDocument_mime"
    CHECK ("mimeType" IN ('application/pdf', 'image/jpeg', 'image/png'));

-- Channel messages have exactly one author (staff or portal account).
ALTER TABLE "ChannelMessage"
  ADD CONSTRAINT "ChannelMessage_one_author"
  CHECK (num_nonnulls("authorStaffId", "authorPortalAccountId") = 1);

-- Reconciliation periods run Monday to Sunday.
ALTER TABLE "ReconciliationDraft"
  ADD CONSTRAINT "ReconciliationDraft_mon_to_sun"
  CHECK (EXTRACT(ISODOW FROM "periodStart") = 1 AND "periodEnd" = "periodStart" + 6);

ALTER TABLE "NteCap"
  ADD CONSTRAINT "NteCap_week_starts_monday" CHECK (EXTRACT(ISODOW FROM "weekStart") = 1),
  ADD CONSTRAINT "NteCap_cap_positive" CHECK ("capCents" > 0),
  ADD CONSTRAINT "NteCap_threshold_pct" CHECK ("notifyThresholdPct" BETWEEN 1 AND 100);

ALTER TABLE "BusinessHoursCalendar"
  ADD CONSTRAINT "BusinessHours_day" CHECK ("dayOfWeek" BETWEEN 1 AND 7),
  ADD CONSTRAINT "BusinessHours_times" CHECK (
    ("isOpen" AND "opensAtMin" BETWEEN 0 AND 1440 AND "closesAtMin" BETWEEN 0 AND 1440
       AND "opensAtMin" < "closesAtMin")
    OR (NOT "isOpen" AND "opensAtMin" IS NULL AND "closesAtMin" IS NULL)
  );

-- Money and minutes are never negative where a sign makes no sense.
-- (LedgerEntry.amountCents is signed on purpose: drawdowns are negative.)
ALTER TABLE "Payment"    ADD CONSTRAINT "Payment_amount_positive" CHECK ("amountCents" > 0);
ALTER TABLE "Invoice"    ADD CONSTRAINT "Invoice_total_nonneg" CHECK ("totalCents" >= 0);
ALTER TABLE "PayoutItem" ADD CONSTRAINT "PayoutItem_amount_nonneg" CHECK ("amountCents" >= 0);
ALTER TABLE "Payout"     ADD CONSTRAINT "Payout_total_nonneg" CHECK ("totalCents" >= 0);
ALTER TABLE "QuoteVersion"
  ADD CONSTRAINT "QuoteVersion_nte_positive" CHECK ("weeklyNteCents" > 0);
ALTER TABLE "RetainerWallet"
  ADD CONSTRAINT "RetainerWallet_target_nonneg" CHECK ("targetBalanceCents" >= 0);
ALTER TABLE "NurseProfile"
  ADD CONSTRAINT "NurseProfile_rate_nonneg" CHECK ("hourlyRateCents" IS NULL OR "hourlyRateCents" >= 0);
ALTER TABLE "Timesheet"
  ADD CONSTRAINT "Timesheet_minutes_nonneg"
  CHECK ("clinicalMinutes" >= 0 AND "nonClinicalMinutes" >= 0);
ALTER TABLE "ClockEvent"
  ADD CONSTRAINT "ClockEvent_measurements_nonneg" CHECK ("accuracyM" >= 0 AND "distanceM" >= 0);

-- Dual approval: nobody approves their own config change.
ALTER TABLE "ConfigChangeRequest"
  ADD CONSTRAINT "ConfigChangeRequest_reviewer_differs"
  CHECK ("reviewedById" IS NULL OR "reviewedById" <> "proposedById");

-- Tax-form uploads: same limits as credential documents (N-2.2, N-2.5).
ALTER TABLE "TaxFormDocument"
  ADD CONSTRAINT "TaxFormDocument_size" CHECK ("sizeBytes" > 0 AND "sizeBytes" <= 10485760),
  ADD CONSTRAINT "TaxFormDocument_mime"
    CHECK ("mimeType" IN ('application/pdf', 'image/jpeg', 'image/png'));

-- A credential document's expiry follows its issue date (N-2.2).
ALTER TABLE "CredentialDocument"
  ADD CONSTRAINT "CredentialDocument_dates" CHECK ("expiresOn" > "issuedOn");
