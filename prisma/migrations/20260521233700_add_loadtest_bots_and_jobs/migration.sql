-- CreateEnum
CREATE TYPE "LoadtestJobKind" AS ENUM ('CLASSROOM', 'VOICE');

-- CreateEnum
CREATE TYPE "LoadtestJobStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'STOPPED');

-- CreateTable
CREATE TABLE "loadtest_bots" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "public_ip" TEXT NOT NULL,
    "private_ip" TEXT,
    "agent_port" INTEGER NOT NULL DEFAULT 8080,
    "capacity_max" INTEGER NOT NULL DEFAULT 350,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loadtest_bots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loadtest_jobs" (
    "id" TEXT NOT NULL,
    "bot_id" TEXT NOT NULL,
    "kind" "LoadtestJobKind" NOT NULL,
    "target_id" TEXT NOT NULL,
    "room_name" TEXT NOT NULL,
    "publisher_count" INTEGER NOT NULL,
    "video_enabled" BOOLEAN NOT NULL DEFAULT true,
    "duration_sec" INTEGER NOT NULL,
    "status" "LoadtestJobStatus" NOT NULL DEFAULT 'PENDING',
    "started_at" TIMESTAMP(3),
    "ended_at" TIMESTAMP(3),
    "agent_pid" INTEGER,
    "error_message" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loadtest_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "loadtest_jobs_bot_id_status_idx" ON "loadtest_jobs"("bot_id", "status");

-- CreateIndex
CREATE INDEX "loadtest_jobs_created_at_idx" ON "loadtest_jobs"("created_at");

-- AddForeignKey
ALTER TABLE "loadtest_jobs" ADD CONSTRAINT "loadtest_jobs_bot_id_fkey" FOREIGN KEY ("bot_id") REFERENCES "loadtest_bots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
