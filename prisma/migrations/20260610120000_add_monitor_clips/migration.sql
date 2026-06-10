-- CreateEnum
CREATE TYPE "MonitorClipStatus" AS ENUM ('PENDING', 'READY', 'CAMERA_OFF', 'FAILED');

-- CreateTable
CREATE TABLE "monitor_clips" (
    "id" TEXT NOT NULL,
    "requested_by_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "MonitorClipStatus" NOT NULL DEFAULT 'PENDING',
    "file_key" TEXT,
    "file_size" BIGINT,
    "mime_type" TEXT,
    "duration_ms" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "monitor_clips_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "monitor_clips_class_id_requested_at_idx" ON "monitor_clips"("class_id", "requested_at" DESC);

-- CreateIndex
CREATE INDEX "monitor_clips_user_id_requested_at_idx" ON "monitor_clips"("user_id", "requested_at" DESC);

-- AddForeignKey
ALTER TABLE "monitor_clips" ADD CONSTRAINT "monitor_clips_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "monitor_clips" ADD CONSTRAINT "monitor_clips_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "monitor_clips" ADD CONSTRAINT "monitor_clips_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

