-- CreateEnum
CREATE TYPE "CronJobRunStatus" AS ENUM ('RUNNING', 'SUCCESS', 'FAILED', 'SKIPPED');

-- CreateTable
CREATE TABLE "cron_jobs" (
    "name" VARCHAR(64) NOT NULL,
    "expression" VARCHAR(64) NOT NULL,
    "description" VARCHAR(255),
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "timezone" VARCHAR(32) NOT NULL DEFAULT 'Asia/Seoul',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cron_jobs_pkey" PRIMARY KEY ("name")
);

-- CreateTable
CREATE TABLE "cron_job_runs" (
    "id" TEXT NOT NULL,
    "job_name" VARCHAR(64) NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL,
    "ended_at" TIMESTAMP(3),
    "duration_ms" INTEGER,
    "status" "CronJobRunStatus" NOT NULL DEFAULT 'RUNNING',
    "error_message" TEXT,
    "result_json" TEXT,
    "triggered_by" VARCHAR(16) NOT NULL DEFAULT 'CRON',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cron_job_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cron_job_runs_job_name_started_at_idx" ON "cron_job_runs"("job_name", "started_at" DESC);

-- CreateIndex
CREATE INDEX "cron_job_runs_started_at_idx" ON "cron_job_runs"("started_at");

-- AddForeignKey
ALTER TABLE "cron_job_runs" ADD CONSTRAINT "cron_job_runs_job_name_fkey" FOREIGN KEY ("job_name") REFERENCES "cron_jobs"("name") ON DELETE CASCADE ON UPDATE CASCADE;
