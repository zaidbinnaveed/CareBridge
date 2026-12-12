ALTER TABLE "PortalAccount" ADD COLUMN "googleSubject" TEXT;
CREATE UNIQUE INDEX "PortalAccount_googleSubject_key" ON "PortalAccount"("googleSubject");
