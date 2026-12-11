CREATE TYPE "ChannelAudience" AS ENUM ('TEAM', 'FAMILY');
CREATE TYPE "NteIncreaseStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'SUPERSEDED');

ALTER TABLE "ChannelMessage" ADD COLUMN "audience" "ChannelAudience" NOT NULL DEFAULT 'TEAM';

CREATE TABLE "NteIncreaseRequest" (
    "id" UUID NOT NULL,
    "episodeId" UUID NOT NULL,
    "weekStart" DATE NOT NULL,
    "previousCapCents" INTEGER NOT NULL,
    "proposedCapCents" INTEGER NOT NULL,
    "status" "NteIncreaseStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "NteIncreaseRequest_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "NteIncreaseRequest_increase_check" CHECK ("previousCapCents" >= 0 AND "proposedCapCents" > "previousCapCents"),
    CONSTRAINT "NteIncreaseRequest_episodeId_fkey" FOREIGN KEY ("episodeId") REFERENCES "Episode"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "NteIncreaseRequest_episodeId_weekStart_idx" ON "NteIncreaseRequest"("episodeId", "weekStart");
CREATE UNIQUE INDEX "NteIncreaseRequest_one_pending" ON "NteIncreaseRequest"("episodeId", "weekStart") WHERE "status" = 'PENDING';
