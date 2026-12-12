-- Existing staff-created referrals keep their original records and have no submission ID.
ALTER TABLE "Referral" ADD COLUMN "submissionId" UUID;
CREATE UNIQUE INDEX "Referral_partnerContactId_submissionId_key"
  ON "Referral"("partnerContactId", "submissionId");

INSERT INTO "SystemSetting" ("key", "value", "description", "updatedAt")
SELECT 'partner.careStartedPoints', '50'::jsonb,
       'Non-monetary partner points earned once when a referral starts care', CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "SystemSetting" WHERE "key" = 'business.timeZone')
ON CONFLICT ("key") DO NOTHING;
