-- AlterTable
ALTER TABLE "classes" ADD COLUMN "lecture_open" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "lecture_ai_enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "lecture_opened_at" TIMESTAMP(3),
ADD COLUMN "lecture_opened_by_id" TEXT;

-- AlterTable
ALTER TABLE "recordings" ADD COLUMN "ai_summary_enabled" BOOLEAN NOT NULL DEFAULT true;
