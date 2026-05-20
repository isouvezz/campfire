-- AlterTable
ALTER TABLE "recordings" ADD COLUMN     "parent_recording_id" TEXT,
ADD COLUMN     "retry_count" INTEGER NOT NULL DEFAULT 0;

-- AddForeignKey
ALTER TABLE "recordings" ADD CONSTRAINT "recordings_parent_recording_id_fkey" FOREIGN KEY ("parent_recording_id") REFERENCES "recordings"("id") ON DELETE SET NULL ON UPDATE CASCADE;
