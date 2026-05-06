-- CreateEnum
CREATE TYPE "RecordingStatus" AS ENUM ('STARTING', 'ACTIVE', 'ENDING', 'COMPLETED', 'FAILED', 'ABORTED');

-- CreateEnum
CREATE TYPE "RecordingTrigger" AS ENUM ('AUTO', 'ADMIN_EMERGENCY');

-- CreateTable
CREATE TABLE "recordings" (
    "id" TEXT NOT NULL,
    "egress_id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "room_name" TEXT NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL,
    "ended_at" TIMESTAMP(3),
    "duration_ms" INTEGER,
    "file_key" TEXT,
    "file_size" BIGINT,
    "status" "RecordingStatus" NOT NULL DEFAULT 'STARTING',
    "error_reason" TEXT,
    "triggered_by" "RecordingTrigger" NOT NULL DEFAULT 'AUTO',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "recordings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "recordings_egress_id_key" ON "recordings"("egress_id");

-- CreateIndex
CREATE INDEX "recordings_class_id_started_at_idx" ON "recordings"("class_id", "started_at" DESC);

-- CreateIndex
CREATE INDEX "recordings_status_idx" ON "recordings"("status");

-- AddForeignKey
ALTER TABLE "recordings" ADD CONSTRAINT "recordings_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
