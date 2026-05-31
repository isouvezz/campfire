ALTER TABLE "classes" ADD COLUMN "recording_schedule" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "recordings" ADD COLUMN "end_reason" TEXT;
